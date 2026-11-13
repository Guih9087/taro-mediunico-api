'use strict';
process.env.NODE_ENV='test';process.env.DATABASE_MODE='memory';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {criarUrl}=require('../src/db/destinos');
const {DESTINO,CONFIRMACAO,aplicar,executarEntrada}=require('../scripts/deploy-atendimento-dev');
const {criarPreflightFake}=require('./fixtures/preflight-atendimento-fake.cjs');
const env=()=>({DATABASE_URL:criarUrl('taro_migrate','taromediunico_dev','FICTICIA_E1'),SHADOW_DATABASE_URL:criarUrl('taro_migrate','taromediunico_shadow','FICTICIA_E1')});
function ambiente(){
    let f=criarPreflightFake({completo:false}),criados=0,fechados=0,deploys=0,conferencias=0,liberacoes=0;
    f.controle.identidade.conta='taro_migrate@127.0.0.1';
    const db={$queryRaw:(...args)=>f.db.$queryRaw(...args),$disconnect:async()=>{fechados++;}};
    const portas={conferir:()=>{conferencias++;},criarCliente:()=>{criados++;return db;},
        adquirir:async()=>({validar:async()=>{},encerrar:async()=>{liberacoes++;await db.$disconnect();}}),permissoes:async()=>{},
        deploy:async()=>{deploys++;f=criarPreflightFake();f.controle.identidade.conta='taro_migrate@127.0.0.1';return true;}};
    return {portas,get f(){return f;},stats:()=>({criados,fechados,deploys,conferencias,liberacoes})};
}
test('Deploy preparado: confirma destino/credencial próprios, aplica uma vez no executor simulado e valida histórico/estrutura',async()=>{
    const a=ambiente(),entrada={destino:DESTINO,confirmacao:CONFIRMACAO,senha:'FICTICIA_E1'};
    const r=await executarEntrada(entrada,a.portas);assert.equal(r.resultado,'APLICADA_E_VALIDADA');assert.equal(r.tentativasDeploy,1);
    assert.equal(entrada.senha,null);assert.equal(r.inventario.tabelas,12);assert.deepEqual(a.stats(),{criados:2,fechados:2,deploys:1,conferencias:2,liberacoes:1});
});
test('Deploy preparado: banco, conta, parâmetros, confirmação e campos arbitrários recusados antes de conectar',async()=>{
    const a=ambiente();
    for(const dados of [{destino:'127.0.0.1:3307/taromediunico_shadow'},{confirmacao:'x'},{sql:'SELECT 1'}]){
        await assert.rejects(executarEntrada({destino:DESTINO,confirmacao:CONFIRMACAO,senha:'FICTICIA',...dados},a.portas));
    }
    for(const url of [criarUrl('root','taromediunico_dev','FICTICIA'),env().DATABASE_URL.replace(':3307',':3306'),env().DATABASE_URL+'?socket=x']){
        const r=await aplicar({...env(),DATABASE_URL:url},a.portas);assert.equal(r.tentativasDeploy,0);
    }
    assert.equal(a.stats().criados,0);
});
test('Deploy preparado: artefato divergente recusa antes de instanciar driver',async()=>{
    const a=ambiente();a.portas.conferir=()=>{throw Error('ARQUIVOS_DIVERGENTES');};
    assert.equal((await aplicar(env(),a.portas)).tentativasDeploy,0);assert.equal(a.stats().criados,0);
});
for(const [nome,alterar]of [
    ['histórico já aplicado',a=>{a.f.estrutura.historico.push({...a.f.estrutura.historico[0],nome:'20261113000000_atendimento_tempo_v1'});}],
    ['legado ativo',a=>{a.f.controle.legados=1;}],['tabela parcial',a=>{a.f.estrutura.tabelas.push({nome:'AtendimentoConsulta'});}],
    ['outra instância',a=>{a.portas.adquirir=async()=>{throw Error('INSTANCIA_ATIVA');};}],
    ['perda de exclusividade',a=>{a.portas.adquirir=async()=>({validar:async()=>{throw Error('PERDIDA');},encerrar:async()=>{}});}]
])test('Deploy preparado recusa '+nome+' sem tentar npm',async()=>{
    const a=ambiente();alterar(a);const r=await aplicar(env(),a.portas);assert.equal(r.resultado,'INTERROMPIDO_ANTES_DO_DEPLOY');assert.equal(r.tentativasDeploy,0);assert.equal(a.stats().deploys,0);
});
for(const modo of ['false','excecao','parcial','inventario'])test('Deploy preparado: falha '+modo+' não repete aplicação nem executa correção',async()=>{
    const a=ambiente();let tentativas=0;
    if(modo==='inventario')a.portas.inventariar=async()=>{throw Error('DB_PRIVADO');};
    const original=a.portas.deploy;
    a.portas.deploy=async(...args)=>{tentativas++;if(modo==='false')return false;if(modo==='excecao')throw Error('FALHA_PRIVADA');
        const r=await original(...args);if(modo==='parcial')a.f.estrutura.historico[1].fim=null;return r;};
    const r=await aplicar(env(),a.portas);assert.equal(r.tentativasDeploy,1);assert.equal(tentativas,1);assert.equal(r.repetirAutomaticamente,false);assert.notEqual(r.resultado,'APLICADA_E_VALIDADA');
    assert.equal(JSON.stringify(r).includes('PRIVAD'),false);
});
test('Entrada CLI inválida suprime segredos e não importa driver para conectar',()=>{
    const {spawnSync}=require('node:child_process');const segredo='SENHA_PRIVADA_SINTETICA_E1';
    const r=spawnSync(process.execPath,['scripts/deploy-atendimento-dev.js'],{cwd:require('node:path').join(__dirname,'..'),input:JSON.stringify({senha:segredo}),encoding:'utf8',windowsHide:true});
    assert.equal(r.status,1);assert.doesNotMatch(r.stdout+r.stderr,new RegExp(segredo));assert.match(r.stderr,/recusado/);
});
test('Deploy preparado: diagnóstico distingue falha de autenticação sem expor mensagem privada',async()=>{
    const a=ambiente();a.portas.adquirir=async()=>{throw Object.assign(Error('SEGREDO_SINTETICO_NAO_EXIBIR'),{code:'P1000'});};
    const r=await aplicar(env(),a.portas);assert.equal(r.fase,'CONEXAO_E_EXCLUSIVIDADE');assert.equal(r.codigo,'P1000');
    assert.equal(r.tentativasDeploy,0);assert.equal(JSON.stringify(r).includes('SEGREDO_'),false);
});
