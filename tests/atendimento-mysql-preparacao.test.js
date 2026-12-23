'use strict';
process.env.DATABASE_MODE='memory';process.env.NODE_ENV='test';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {BANCO,CONTA,CONFIRMACAO,validarEntrada,verificarIdentidade,executar}=require('../scripts/atendimento-mysql-isolado');
test('Preparação MySQL: recusa dev, shadow, produção e confirmação ausente antes de instanciar client',async()=>{
    for(const banco of ['taromediunico_dev','taromediunico_shadow','producao',BANCO]){
        const entrada={banco,senhaTeste:'ficticia',cliente:'C:/ausente',confirmacao:banco===BANCO?'errada':CONFIRMACAO};
        assert.throws(()=>validarEntrada(entrada),/RECUSADA/);await assert.rejects(executar(entrada));
    }
});
test('Preparação MySQL: identidade e grants simulados aceitam somente conta DML no descartável',async()=>{
    const conta='`'+CONTA+'`@`127.0.0.1`';let chamada=0;
    const db={$queryRaw:async()=>++chamada===1?[{banco:BANCO,conta:CONTA+'@127.0.0.1',versao:'8.4.13',porta:3307,host:'127.0.0.1',papeis:'',revogacoes:0}]:
        [{g:'GRANT USAGE ON *.* TO '+conta},{g:'GRANT SELECT, INSERT, UPDATE, DELETE ON `'+BANCO.replaceAll('_','\\_')+'`.* TO '+conta}]};
    await verificarIdentidade(db);assert.equal(chamada,2);
});
test('Preparação MySQL: divergência de identidade e privilégio global bloqueiam sem executar DML',async()=>{
    let chamadas=0;await assert.rejects(verificarIdentidade({$queryRaw:async()=>{chamadas++;return[{banco:'taromediunico_dev'}];}}),/IDENTIDADE/);assert.equal(chamadas,1);
    let n=0;await assert.rejects(verificarIdentidade({$queryRaw:async()=>++n===1?[{banco:BANCO,conta:CONTA+'@127.0.0.1',versao:'8.4.13',porta:3307,host:'127.0.0.1',papeis:'',revogacoes:0}]:[{g:'GRANT ALL PRIVILEGES ON *.* TO `root`@`localhost`'}]}),/PRIVILEGIOS/);
});
test('Preparação MySQL: suíte real é importável sem executar casos ou abrir conexão',()=>{
    assert.equal(typeof require('./mysql-real/atendimento.cjs').executarCenarios,'function');
    assert.equal(require('../src/db/client').usandoMySQL,false);
});
test('Preparação MySQL: client em TEMP é aceito e destino resultante continua fixo, sem credencial em arquivo',()=>{
    const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
    const pasta=fs.mkdtempSync(path.join(os.tmpdir(),'taro-atendimento-real-'));
    try{
        const client=path.join(pasta,'client');fs.mkdirSync(client);fs.writeFileSync(path.join(client,'index.js'),'// mock sem driver');
        const r=validarEntrada({banco:BANCO,confirmacao:CONFIRMACAO,cliente:client,senhaTeste:'FICTICIA_SOMENTE_UNITARIO'});
        const u=new URL(r.url);assert.equal(u.hostname,'127.0.0.1');assert.equal(u.port,'3307');assert.equal(u.pathname,'/'+BANCO);assert.equal(u.username,CONTA);
    }finally{
        assert.equal(path.dirname(pasta),path.resolve(os.tmpdir()));assert.ok(path.basename(pasta).startsWith('taro-atendimento-real-'));
        fs.rmSync(pasta,{recursive:true,force:true});
    }
});
