'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { mudou, itensSolicitados, ficha, historico } = require('../src/services/cadastro/historico');

test('Correção compara Unicode e espaços sem apagar mudanças de conteúdo ou acentuação', () => {
    const comparar = valor => mudou('experiencia', {perfil:{experiencia:valor}}, {perfil:{experiencia:'Prática de 5 anos'}});
    assert.equal(comparar(' Pra\u0301tica  de\r\n 5 anos '),false);
    assert.equal(comparar('Pratica de 5 anos'),true);
    assert.equal(comparar('Prática de 6 anos'),true);
});
test('Seleções com ordem, separador, grafia de baralho ou repetição diferente são equivalentes', () => {
    const anterior = {perfil:{baralhos:'Tarot de Marselha, Baralho Cigano · Petit Lenormand', especialidade:'Amor, Carreira'}};
    assert.equal(mudou('baralhos',{perfil:{baralhos:['Cigano','Marselha','Marselha']}},anterior),false);
    assert.equal(mudou('baralhos',{perfil:{baralhos:'Cigano; Outro'}},anterior),true);
    assert.equal(mudou('especialidade',{perfil:{especialidade:'carreira\n  Amor'}},anterior),false);
    assert.equal(mudou('especialidade',{perfil:{especialidade:['carreira','Saúde']}},anterior),true);
});
test('Uma solicitação aceita o contrato anterior, remove repetições e rejeita itens inválidos', () => {
    assert.deepEqual(itensSolicitados({item:'selfie'}),['selfie']);
    assert.deepEqual(itensSolicitados({itens:['foto','selfie','foto']}),['foto','selfie']);
    for (const itens of [[],['selfie','senha'],'documento',['__proto__']])
        assert.throws(()=>itensSolicitados({itens}),{status:422});
});
test('Não há reconstrução de dados aprovados nem exposição do rascunho de uma correção legada', () => {
    for (const estado of ['APROVADO','RECUSADO','CORRECAO']) {
        const c = {usuarioId:8,estado,envios:[],eventos:[],nomeProfissional:'Privado',valorMinuto:7};
        const f = ficha(c,{});
        assert.ok(f.legado && f.semFicha);
        assert.ok(!('valorMinuto' in f) && !('nomeProfissional' in f));
        assert.throws(()=>ficha(c,{},12),{status:404});
    }
});
test('Histórico do titular preserva instruções sem revelar revisor ou leituras privadas', () => {
    const c = {estado:'ENVIADO',envios:[{revisao:3},{revisao:9}],eventos:[
        {revisao:3,acao:'CORRECAO',revisorId:42,orientacao:{itens:['foto'],motivo:'Troque a imagem'}}]};
    const [pedido] = historico(c);
    assert.equal(pedido.motivo,'Troque a imagem');
    assert.equal(pedido.revisaoReenvio,9);
    assert.equal(pedido.resultado,'ENVIADO');
    assert.ok(!('revisorId' in pedido));
    assert.equal(historico(c,true)[0].revisorId,42);
});
test('Migração de histórico é aditiva, sem cópias binárias, senhas ou preenchimento retroativo', () => {
    const sql = readFileSync(join(__dirname,'../prisma/migrations/20261221220000_historico_candidatura/migration.sql'),'utf8');
    assert.deepEqual([...sql.matchAll(/CREATE TABLE `(\w+)`/g)].map(m=>m[1]),['EnvioProfissional','OrientacaoProfissional']);
    assert.doesNotMatch(sql,/^\s*(?:INSERT|UPDATE|DELETE|DROP|TRUNCATE)\b|BLOB|senha|desafio/im);
    assert.match(sql,/PRIMARY KEY \(`usuarioId`, `revisao`\)/);
});
