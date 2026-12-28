'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const ler = arquivo => fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8');
const sql = ler('prisma/migrations/20261113000000_atendimento_tempo_v1/migration.sql');
const candidato = ler('prisma/atendimento.schema.prisma'), ativo = ler('prisma/schema.prisma');
const novas = ['AtendimentoConsulta', 'PresencaAtendimento', 'IntervaloAtendimento', 'EventoAtendimento'];
const modelos = texto => [...texto.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)];

test('Migration preparada: quatro tabelas aditivas, sete FKs RESTRICT, dezesseis CHECKs e nomes sem colisão', () => {
    assert.deepEqual([...sql.matchAll(/CREATE TABLE `(\w+)`/g)].map(m => m[1]), novas);
    assert.equal((sql.match(/FOREIGN KEY/g) || []).length, 7);
    assert.equal((sql.match(/ON DELETE RESTRICT ON UPDATE RESTRICT/g) || []).length, 7);
    assert.equal((sql.match(/CHECK \(/g) || []).length, 16);
    assert.equal((sql.match(/ENFORCED/g) || []).length, 16);
    assert.equal((sql.match(/ENGINE=InnoDB/g) || []).length, 4);
    const inicial = ler('prisma/migrations/20261110000000_inicial/migration.sql');
    const nomes = [...(inicial + sql).matchAll(/ADD CONSTRAINT `([^`]+)`/g)].map(m => m[1]);
    assert.equal(new Set(nomes).size, nomes.length); nomes.forEach(n => assert.ok(n.length <= 64));
    assert.doesNotMatch(sql, /\b(?:DROP|TRUNCATE|DELETE FROM|INSERT INTO|UPDATE\s+`|GRANT|REVOKE|USE\s|CREATE USER)\b/i);
    for (const [, tabela] of sql.matchAll(/ALTER TABLE `(\w+)`/g)) assert.ok(novas.includes(tabela));
    assert.equal(ler('prisma/migrations/migration_lock.toml').trim(), 'provider = "mysql"');
});

test('Schema promovido: 26 modelos preservam as colunas financeiras e das sete tabelas iniciais', () => {
    assert.equal(modelos(ativo).length, 26); assert.equal(modelos(candidato).length, 11);
    assert.ok(ativo.includes('  moderacao String @default("PUBLICO") @db.VarChar(16)\n  motivoDenuncia String? @db.VarChar(24)\n'));
    assert.ok(ativo.includes('  agenda Json?\n'));
    const origem = ativo.replace('  agenda Json?\n', '').replace('  moderacao String @default("PUBLICO") @db.VarChar(16)\n  motivoDenuncia String? @db.VarChar(24)\n', '').replace('model PerfilTarologo {\n  oferta Json?\n', 'model PerfilTarologo {\n');
    assert.notEqual(origem,ativo);
    assert.equal(ler('prisma/migrations/20261228000000_oferta/migration.sql').trim(),
        'ALTER TABLE `PerfilTarologo` ADD COLUMN `oferta` JSON NULL;');
    for (const m of modelos(candidato).filter(m => !['Usuario','Consulta'].includes(m[1])))
        assert.equal(modelos(origem).find(a => a[1] === m[1])[2].replace(/\r/g,''), m[2].replace(/\r/g,''));
    const inicial=ler('prisma/migrations/20261110000000_inicial/migration.sql');
    const tabelas=[...inicial.matchAll(/CREATE TABLE `(\w+)` \(([\s\S]*?)\n\)/g)];
    assert.equal(tabelas.length,7);
    for(const [,nome,ddl] of tabelas){
        const corpo=modelos(origem).find(m=>m[1]===nome)[2];
        const campos=corpo.split('\n').map(l=>/^\s*(\w+)\s+(Int|String|Boolean|DateTime|Json|TipoUsuario|StatusTarologo|StatusConsulta|TipoMovimento|EstadoOperacaoIdempotente)\b(\?)?\s*(.*)$/.exec(l)).filter(Boolean);
        const colunas=[...ddl.matchAll(/^\s*`(\w+)` (\w+)(?:\(([^\n]*?)\))?([^\n]*)/gm)];
        assert.deepEqual(campos.map(f=>f[1]).sort(),colunas.map(c=>c[1]).sort(),nome);
        for(const [,campo,tipo,opcional,attrs] of campos){
            const c=colunas.find(c=>c[1]===campo);
            assert.equal(c[2],{Int:'INTEGER',Boolean:'BOOLEAN',DateTime:'DATETIME',Json:'JSON',String:attrs.includes('@db.Text')?'TEXT':attrs.includes('@db.Char(')?'CHAR':'VARCHAR'}[tipo]||'ENUM',`${nome}.${campo}`);
            assert.equal(c[4].includes('NOT NULL'),!opcional,`${nome}.${campo}`);
        }
    }
    assert.match(candidato, /geracaoProcesso\s+String @db.Char\(36\)/);
});

test('Schema/DDL: todas as colunas dos quatro modelos têm tipos e nulabilidade correspondentes', () => {
    for (const [, nome, corpo] of modelos(candidato).filter(m => novas.includes(m[1]))) {
        const ddl = [...sql.matchAll(/CREATE TABLE `(\w+)` \(([\s\S]*?)\n\)/g)].find(m => m[1] === nome)[2];
        const colunas = [...ddl.matchAll(/^\s*`(\w+)` (\w+)(?:\(([^\n]*?)\))?([^\n]*)/gm)];
        const campos = corpo.split('\n').map(l => /^\s*(\w+)\s+(Int|BigInt|String|Boolean|DateTime|Json|FaseAtendimento|EstadoLiquidacaoAtendimento|TipoUsuario)\b(\?)?\s*(.*)$/.exec(l)).filter(Boolean);
        assert.equal(campos.length, colunas.length, nome);
        for (const [, campo, tipo, opcional, attrs] of campos) {
            const coluna = colunas.find(c => c[1] === campo); assert.ok(coluna, `${nome}.${campo}`);
            const esperado = { Int:'INTEGER',BigInt:'BIGINT',Boolean:'BOOLEAN',DateTime:'DATETIME',Json:'JSON',
                FaseAtendimento:'ENUM',EstadoLiquidacaoAtendimento:'ENUM',TipoUsuario:'ENUM' }[tipo] || (attrs.includes('@db.Char(') ? 'CHAR' : 'VARCHAR');
            assert.equal(coluna[2], esperado, `${nome}.${campo}`);
            assert.equal(coluna[4].includes('NOT NULL'), !opcional, `${nome}.${campo}`);
            if (tipo === 'DateTime') assert.equal(coluna[3], '3');
        }
    }
});

test('Integração preparada permanece fora dos módulos ativos e SQL exemplo acompanha a migration', () => {
    for (const arquivo of ['server.js','src/controllers/mysql/consultas.controller.js','src/services/agendamento.service.js',
        'src/services/carteira.service.js']) assert.doesNotMatch(ler(arquivo), /servico-persistente|atendimento\.schema/);
    const limpar = s => s.replace(/^--[^\n]*\n/gm,'').replace(/\s/g,'');
    assert.equal(limpar(sql), limpar(ler('docs/propostas/atendimento-tempo-v1/migration.sql.example')));
    assert.doesNotMatch(sql, /jwt|senha|password|token/i);
});
