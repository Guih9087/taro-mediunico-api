'use strict';
process.env.NODE_ENV='test';process.env.DATABASE_MODE='memory';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {executar,CONFIRMACAO,validarIsolamentoInicial,validarResultadosAnteriores}=require('./mysql-real/e2-fluxos.cjs');

test('Retomada dos prazos exige dez resultados reais aprovados e limpeza anterior comprovada',()=>{
    const previa={realMySQL:true,limpeza:'CONFIRMADA',dadosPreexistentesPreservados:true,casos:Array.from({length:10},(_,i)=>({nome:(i+1)+'. Caso real',resultado:'APROVADO'}))};
    const copiados=validarResultadosAnteriores(previa);assert.equal(copiados.length,10);assert.notEqual(copiados[0],previa.casos[0]);
    for(const extra of [{realMySQL:false},{limpeza:'PENDENTE'},{dadosPreexistentesPreservados:false},{casos:previa.casos.slice(0,9)}])assert.throws(()=>validarResultadosAnteriores({...previa,...extra}));
});

test('ACK de teste tem prazo limitado; configuracao invalida recusa antes da conexao',async()=>{
    const {conectarSocket}=require('./fixtures/socket-realtime.cjs');
    for(const timeoutAck of [0,999,12001,Infinity,'4000'])await assert.rejects(conectarSocket('http://127.0.0.1:1','FICTICIO',{timeoutAck}),/Prazo de ACK invalido/);
});

test('Runner E2 recusa consultas ou liquidacoes preexistentes que o worker poderia modificar',()=>{
    assert.doesNotThrow(()=>validarIsolamentoInicial({consultasAtivas:0,atendimentosPendentes:0}));
    for(const contagens of [{consultasAtivas:1,atendimentosPendentes:0},{consultasAtivas:0,atendimentosPendentes:1},
        {consultasAtivas:-1,atendimentosPendentes:0},{consultasAtivas:0,atendimentosPendentes:undefined}]){
        assert.throws(()=>validarIsolamentoInicial(contagens),/TRABALHO_PREEXISTENTE_RECUSADO/);
    }
});

test('Runner real E2 nao conecta por importacao nem aceita confirmacao incompleta',async()=>{
    for(const entrada of [undefined,{}, {confirmacao:CONFIRMACAO},
        {confirmacao:'OUTRO',relatorio:'nao-usado',senhaLimpeza:'FICTICIA'},
        {confirmacao:CONFIRMACAO,relatorio:'nao-usado',senhaLimpeza:''},
        {confirmacao:CONFIRMACAO,relatorio:'nao-usado',senhaLimpeza:'FICTICIA',somentePrazos:false},
        {confirmacao:CONFIRMACAO,relatorio:'nao-usado',senhaLimpeza:'FICTICIA',extra:true}]){
        await assert.rejects(executar(entrada),/ENTRADA_E2_RECUSADA/);
    }
    assert.equal(require('../src/db/client').prisma,null);
});

test('Servidor de falha E2 e recusado fora do canal IPC privado',()=>{
    const {spawnSync}=require('node:child_process');
    const r=spawnSync(process.execPath,['tests/mysql-real/e2-servidor-falhas.cjs','--e2-controlado'],{encoding:'utf8',windowsHide:true});
    assert.equal(r.status,1);assert.match(r.stderr,/ENTRADA_PRIVADA_E2_RECUSADA/);
    assert.doesNotMatch(r.stdout+r.stderr,/mysql:\/\//);
});
