'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto');
const { montarSchema, executarOffline } = require('../scripts/mesa-astral-offline');
const raiz = path.join(__dirname, '..'), ler = p => fs.readFileSync(path.join(raiz, p), 'utf8').replace(/\r\n/g, '\n');
const caminho = 'prisma/candidatos/mesa-astral-v1/';
const hash = p => createHash('sha256').update(fs.readFileSync(path.join(raiz, p))).digest('hex');
test('Candidato separado: 16 modelos, onze originais sem mudanças em suas colunas e runtime sem ativação', () => {
    const ativo = ler('prisma/schema.prisma'), candidato = ler(caminho + 'schema.prisma');
    assert.equal([...ativo.matchAll(/^model /gm)].length, 11);
    assert.equal([...candidato.matchAll(/^model /gm)].length, 16);
    assert.equal(candidato, montarSchema().replace(/\r\n/g, '\n'));
    assert.equal(candidato.replace('  operacoesMesaAstral OperacaoMesaAstral[]\n', '').replace('  mesaAstral MesaAstral?\n', '').split('// Cinco modelos novos;')[0].trim(), ativo.trim());
    assert.deepEqual(fs.readdirSync(path.join(raiz, 'prisma/migrations')).sort(), ['20261110000000_inicial', '20261113000000_atendimento_tempo_v1', 'migration_lock.toml']);
    for (const modulo of ['server.js', 'src/services/chat.service.js', 'src/services/mesa-astral/socket.js', 'src/services/atendimento/runtime.js'])
        assert.doesNotMatch(ler(modulo), /mesa-astral\/(?:servico-persistente|socket-persistente|outbox)|mesa-astral-v1/);
});
test('Migration candidata altera somente as cinco entidades novas e preserva histórico com RESTRICT', () => {
    const sql = ler(caminho + 'migrations/20261114000000_mesa_astral_v1/migration.sql');
    const novas = ['MesaAstral', 'TiragemAstral', 'CartaTiragemAstral', 'PosicaoMesaAstral', 'OperacaoMesaAstral'];
    assert.equal([...sql.matchAll(/CREATE TABLE/g)].length, 5);
    for (const [, tabela] of sql.matchAll(/(?:CREATE|ALTER) TABLE `([^`]+)`/g)) assert.ok(novas.includes(tabela));
    assert.doesNotMatch(sql, /(?:^|\n)\s*(?:DROP|DELETE|INSERT|TRUNCATE)\b|\bCASCADE\b/);
    assert.match(sql, /UNIQUE INDEX `TiragemAstral_abertaParaConsulta_key`/);
    assert.match(sql, /UNIQUE INDEX `PosicaoMesaAstral_idTiragem_cartaId_key`/);
    assert.match(sql, /UNIQUE INDEX `CartaTiragemAstral_idTiragem_cartaId_key`/);
    assert.match(sql, /OperacaoMesaAstral_idConsulta_operacaoId_key/);
    assert.match(sql, /OperacaoMesaAstral_idConsulta_revisao_key/);
    assert.match(sql, /FOREIGN KEY \(`idTiragem`, `cartaId`\)/);
    assert.match(sql, /CHECK \(`revisao` > 0\)/);
    assert.match(sql, /`abertaParaConsulta` IS NOT NULL/);
    assert.match(sql, /utf8mb4_bin/);
});
test('Prisma 6 offline: valida, gera diff e client descartável sem modificar o schema/client ativos', () => {
    const arquivos = ['prisma/schema.prisma', 'prisma/atendimento.schema.prisma', 'node_modules/.prisma/client/schema.prisma', 'node_modules/.prisma/client/index.js'];
    const antes = arquivos.map(hash);
    assert.match(executarOffline('validate'), /OK/);
    const sql = executarOffline('diff').replaceAll('utf8mb4_unicode_ci', 'utf8mb4_bin').replaceAll(') DEFAULT CHARACTER SET', ') ENGINE=InnoDB DEFAULT CHARACTER SET').trim();
    assert.equal(ler(caminho + 'migrations/20261114000000_mesa_astral_v1/migration.sql').split('-- Constraints complementares:')[0].trim(), sql);
    assert.match(executarOffline('generate'), /OK/);
    assert.deepEqual(arquivos.map(hash), antes);
    for (const cmd of ['deploy', 'reset', 'push', 'seed', 'migrate']) assert.throws(() => executarOffline(cmd), /não permitido/);
});
