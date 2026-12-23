'use strict';

const { destino } = require('../src/db/destinos');
const conjuntos = {
    taro_dev: { taromediunico_dev: ['INSERT', 'SELECT', 'UPDATE'] },
    taro_migrate: {
        taromediunico_dev: ['ALTER', 'CREATE', 'DELETE', 'DROP', 'INDEX', 'INSERT', 'REFERENCES', 'SELECT', 'UPDATE'],
        taromediunico_shadow: ['ALTER', 'CREATE', 'DROP', 'INDEX', 'REFERENCES']
    }
};

async function verificarConexao(url, usuario, banco) {
    const esperado = destino(url, usuario, banco);
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasources: { db: { url } }, log: [] });
    try {
        const teste = await prisma.$queryRaw`SELECT 1 AS ok`;
        const [real] = await prisma.$queryRaw`SELECT VERSION() AS versao, @@port AS porta,
            @@bind_address AS endereco, @@partial_revokes AS revogacoes, @@mandatory_roles AS papeis,
            CURRENT_USER() AS conta, DATABASE() AS banco`;
        if (Number(teste[0].ok) !== 1 || real.versao !== '8.4.13' || Number(real.porta) !== 3307 ||
            real.endereco !== '127.0.0.1' || Number(real.revogacoes) !== 0 || real.papeis !== '' ||
            real.conta !== esperado.account || real.banco !== banco) throw new Error('Identidade MySQL inesperada.');

        const schemas = await prisma.$queryRaw`SELECT SCHEMA_NAME AS banco,
            DEFAULT_CHARACTER_SET_NAME AS charset, DEFAULT_COLLATION_NAME AS collation_name
            FROM information_schema.SCHEMATA
            WHERE SCHEMA_NAME IN ('taromediunico_dev', 'taromediunico_shadow') ORDER BY SCHEMA_NAME`;
        const nomes = Object.keys(conjuntos[usuario]).sort();
        if (JSON.stringify(schemas.map(s => s.banco).sort()) !== JSON.stringify(nomes) ||
            schemas.some(s => s.charset !== 'utf8mb4' || s.collation_name !== 'utf8mb4_unicode_ci')) {
            throw new Error('Bancos ou codificacao inesperados.');
        }
        // SHOW GRANTS da própria conexão não requer privilégios administrativos.
        const grants = (await prisma.$queryRaw`SHOW GRANTS`).map(row => String(Object.values(row)[0]));
        const conta = '`' + usuario + '`@`127.0.0.1`';
        const permitidos = new Set(['GRANT USAGE ON *.* TO ' + conta]);
        for (const [nome, permissoes] of Object.entries(conjuntos[usuario])) {
            const linhas = grants.filter(g => g.includes(' ON `' + nome.replaceAll('_', '\\_') + '`.* TO '));
            if (linhas.length !== 1) throw new Error('Escopo de permissoes inesperado.');
            const linha = linhas[0];
            const fim = ' ON `' + nome.replaceAll('_', '\\_') + '`.* TO ' + conta;
            if (!linha.startsWith('GRANT ') || !linha.endsWith(fim) ||
                JSON.stringify(linha.slice(6, -fim.length).split(', ').sort()) !== JSON.stringify(permissoes)) {
                throw new Error('Concessoes diferentes das autorizadas.');
            }
            permitidos.add(linha);
        }
        if (grants.length !== permitidos.size || grants.some(g => !permitidos.has(g))) {
            throw new Error('Privilegios globais, roles ou concessoes adicionais detectados.');
        }
        const tabelas = await prisma.$queryRaw`SELECT TABLE_SCHEMA AS banco, TABLE_NAME AS tabela,
            TABLE_TYPE AS tipo FROM information_schema.TABLES
            WHERE TABLE_SCHEMA IN ('taromediunico_dev', 'taromediunico_shadow')
            ORDER BY TABLE_SCHEMA, TABLE_NAME`;
        return { ...esperado, version: real.versao, select1: true, permissionsVerified: true, tables: tabelas };
    } finally { await prisma.$disconnect(); }
}

async function verificarApiSemShadow(urlShadowApi, PrismaClient = require('@prisma/client').PrismaClient) {
    const prisma = new PrismaClient({ datasources: { db: { url: urlShadowApi } }, log: [] });
    try {
        await prisma.$queryRaw`SELECT 1`;
        throw new Error('A conta da API possui acesso indevido ao shadow.');
    } catch (erro) {
        const codigo = erro.code || erro.errorCode;
        // Prisma 6.19.3 pode omitir errorCode no erro de inicialização MySQL 1044.
        // Aceitar somente a mensagem final exata para este banco; nunca imprimi-la.
        const negacaoInicial = erro.name === 'PrismaClientInitializationError' &&
            /(?:^|\n)User was denied access on the database `taromediunico_shadow`\s*$/.test(erro.message || '');
        if (codigo !== 'P1010' && !(codigo === 'P2010' && String(erro.meta?.code) === '1044') && !negacaoInicial) {
            throw new Error('Nao foi possivel comprovar bloqueio de acesso ao shadow.');
        }
        return true;
    } finally { await prisma.$disconnect(); }
}

module.exports = { verificarConexao, verificarApiSemShadow };
