'use strict';

// Entrada offline separada: usa o executor/guardião existente, nunca Prisma direto.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { executarCli } = require('./prisma-local');
const { criarUrl, validarMigracao } = require('../src/db/destinos');
const raiz = path.resolve(__dirname, '..');

function executarOffline(comando) {
    if (!['validate', 'diff', 'generate'].includes(comando)) throw new Error('Comando offline nao autorizado.');
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'taro-prisma-offline-'));
    try {
        const destinoSchema = path.join(pasta, 'schema.prisma');
        let texto = fs.readFileSync(path.join(raiz, 'prisma/schema.prisma'), 'utf8');
        if (comando === 'generate') {
            const saida = path.join(raiz, 'node_modules/.prisma/client').replace(/\\/g, '/');
            const gerador = path.join(path.dirname(require.resolve('@prisma/client/package.json')), 'generator-build/index.js').replace(/\\/g, '/');
            // Mesmo gerador instalado, com caminho explícito para não procurar
            // dependências no TEMP ou tentar instalar pacotes automaticamente.
            texto = texto.replace('provider = "prisma-client-js"', `provider = ${JSON.stringify(`node "${gerador}"`)}\n  output = "${saida}"`);
        }
        fs.writeFileSync(destinoSchema, texto);
        const bloqueio = path.join(pasta, 'sem-rede.cjs');
        fs.writeFileSync(bloqueio, [
            "const net = require('node:net');",
            "net.Socket.prototype.connect = function () { throw new Error('offline_network_forbidden'); };",
            "globalThis.fetch = function () { throw new Error('offline_network_forbidden'); };"
        ].join('\n'));
        // Não herdar .env, NODE_OPTIONS, debug ou credenciais do processo chamador.
        const env = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP']
            .filter(k => process.env[k]).map(k => [k, process.env[k]]));
        const ficticia = crypto.randomBytes(32).toString('hex');
        Object.assign(env, {
            DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_dev', ficticia),
            SHADOW_DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_shadow', ficticia),
            PRISMA_GENERATE_SKIP_AUTOINSTALL: '1'
        });
        const args = comando === 'diff'
            ? ['migrate', 'diff', '--from-empty', '--to-schema-datamodel', destinoSchema, '--script']
            : [comando, '--schema', destinoSchema];
        let saida = '';
        executarCli(args, env, (node, argv, opcoes) => {
            validarMigracao(opcoes.env);
            const resultado = spawnSync(node, ['--require', bloqueio, ...argv], { ...opcoes, cwd: pasta });
            if (resultado.status === 0) saida = resultado.stdout;
            return resultado;
        }, mensagem => process.stderr.write(mensagem + '\n'));
        return saida;
    } finally {
        const relativo = path.relative(path.resolve(os.tmpdir()), path.resolve(pasta));
        if (relativo.startsWith('..') || path.isAbsolute(relativo) || !/^taro-prisma-offline-[^\\/]+$/.test(relativo)) {
            throw new Error('Diretorio temporario fora do destino autorizado.');
        }
        fs.rmSync(pasta, { recursive: true, force: true });
    }
}

if (require.main === module) {
    const [comando, ...extras] = process.argv.slice(2);
    try {
        if (extras.length) throw new Error('Argumentos extras nao autorizados.');
        const saida = executarOffline(comando);
        if (comando === 'diff') process.stdout.write(saida);
    } catch {
        console.error('Verificacao Prisma offline recusada ou falhou; detalhes privados suprimidos.');
        process.exitCode = 1;
    }
}
module.exports = { executarOffline };
