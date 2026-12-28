'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto');
const { montarSchema, executarOffline } = require('../scripts/mesa-astral-offline');
const raiz = path.join(__dirname, '..'), ler = p => fs.readFileSync(path.join(raiz, p), 'utf8').replace(/\r\n/g, '\n');
const caminho = 'prisma/candidatos/mesa-astral-v1/';
const hash = p => createHash('sha256').update(fs.readFileSync(path.join(raiz, p))).digest('hex');
test('Schema promovido: 16 modelos e onze originais sem mudanças em suas colunas', () => {
    const ativo = ler('prisma/atendimento.schema.prisma'), candidato = ler(caminho + 'schema.prisma');
    assert.equal([...ativo.matchAll(/^model /gm)].length, 11);
    assert.equal(ler('prisma/schema.prisma').split('// Cadastro profissional.')[0]
        .replace('  moderacao String @default("PUBLICO") @db.VarChar(16)\n  motivoDenuncia String? @db.VarChar(24)\n', '')
        .replace('  favoritos Favorito[] @relation("Favoritos")\n  favoritado Favorito[] @relation("Favoritado")\n', '')
        .replace('  agenda Json?\n', '')
        .replace('  notificacoes Notificacao[]\n', '')
        .replace('  oferta Json?\n', '')
        .replace('  sessoes SessaoConta[]\n  eventosSeguranca EventoSeguranca[] @relation("Alvo")\n  atosAdmin EventoSeguranca[] @relation("Autor")\n', '')
        .replace('  acessoConta AcessoConta?\n  cadastroProfissional CadastroProfissional?\n  revisoesProfissionais EventoProfissional[]\n', '').trim(), candidato.trim());
    assert.equal([...candidato.matchAll(/^model /gm)].length, 16);
    assert.equal(candidato, montarSchema().replace(/\r\n/g, '\n'));
    assert.equal(candidato.replace('  operacoesMesaAstral OperacaoMesaAstral[]\n', '').replace('  mesaAstral MesaAstral?\n', '').split('// Cinco modelos novos;')[0].trim(), ativo.trim());
    assert.deepEqual(fs.readdirSync(path.join(raiz, 'prisma/migrations')).sort(), ['20261110000000_inicial', '20261113000000_atendimento_tempo_v1', '20261114000000_mesa_astral_v1', '20261216000000_cadastro_profissional', '20261221000000_acesso_conta', '20261221220000_historico_candidatura', '20261223000000_seguranca', '20261228000000_oferta', '20261228010000_moderacao', '20261228020000_favoritos', '20261228030000_agenda', '20261228040000_notificacoes', '20261228050000_patrocinadores', 'migration_lock.toml']);
    assert.equal(ler('prisma/migrations/20261114000000_mesa_astral_v1/migration.sql'), ler(caminho + 'migrations/20261114000000_mesa_astral_v1/migration.sql'));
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
