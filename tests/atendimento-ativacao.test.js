'use strict';
process.env.NODE_ENV='test';process.env.DATABASE_MODE='memory';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {criarUrl}=require('../src/db/destinos');
const {CONFIRMACAO,validarIntencaoAtivacao}=require('../src/services/atendimento/runtime');
const {verificarClient,verificarModelos,verificarBanco,verificarInativo}=require('../src/services/atendimento/preflight');
const {criarPreflightFake}=require('./fixtures/preflight-atendimento-fake.cjs');
const env=()=>({NODE_ENV:'development',DATABASE_MODE:'mysql',DATABASE_URL:criarUrl('taro_dev','taromediunico_dev','FICTICIA_E1'),
    ATENDIMENTO_PROTEGIDO:'true',ATENDIMENTO_CONFIRMACAO:CONFIRMACAO,ATENDIMENTO_INICIO_POLITICA:'2000-01-01T00:00:00.000Z'});
test('Bootstrap: configuração explícita completa; configuração parcial e destinos errados não permitem fallback',()=>{
    assert.equal(validarIntencaoAtivacao(env()),true);
    for(const extra of [{ATENDIMENTO_PROTEGIDO:'1'},{ATENDIMENTO_CONFIRMACAO:''},{ATENDIMENTO_INICIO_POLITICA:'2000-02-30T00:00:00.000Z'},
        {ATENDIMENTO_INICIO_POLITICA:'2999-01-01T00:00:00.000Z'},{DATABASE_MODE:'memory'},{NODE_ENV:'production'},
        {DATABASE_URL:criarUrl('taro_migrate','taromediunico_dev','FICTICIA')},{ATENDIMENTO_PROTEGIDO:'false'}])assert.throws(()=>validarIntencaoAtivacao({...env(),...extra}));
    assert.equal(validarIntencaoAtivacao({}),false);
});
test('Client: onze modelos e campos conferidos; schema ativo de sete modelos continua impedindo ativação',t=>{
    const f=criarPreflightFake();verificarModelos(f.db,f.Prisma);
    const fs=require('node:fs'),path=require('node:path'),ler=fs.readFileSync;
    const candidato=ler(path.join(__dirname,'../prisma/atendimento.schema.prisma'),'utf8');
    let ativo=candidato.replace(/model (?:AtendimentoConsulta|PresencaAtendimento|IntervaloAtendimento|EventoAtendimento)\s*\{[\s\S]*?\n\}/g,'');
    assert.equal([...ativo.matchAll(/^model /gm)].length,7);
    t.mock.method(fs,'readFileSync',(p,...args)=>String(p)===path.join(__dirname,'../prisma/schema.prisma')?ativo:ler(p,...args));
    assert.throws(()=>verificarClient(f.db,f.Prisma),/NAO_PROMOVIDO/);
    ativo=candidato;
    verificarClient(f.db,f.Prisma); // Promoção apenas simulada na leitura, sem modificar arquivo.
    f.Prisma.dmmf.datamodel.models.at(-1).fields.pop();assert.throws(()=>verificarClient(f.db,f.Prisma),/CAMPOS/);
});
test('Preflight simulado: identidade, histórico/checksums, estrutura e ausência de legados; somente SELECT',async()=>{
    const f=criarPreflightFake();assert.equal((await verificarBanco(f.db,{inicioPolitica:env().ATENDIMENTO_INICIO_POLITICA})).tabelasAplicacao,11);
    assert.ok(f.controle.queries.every(q=>q.startsWith('SELECT ')));
});
for(const [nome,alterar]of [
    ['destino',f=>{f.controle.identidade.banco='taromediunico_shadow';}],['migration ausente',f=>f.estrutura.historico.pop()],
    ['checksum',f=>{f.estrutura.historico[0].checksum='x';}],['histórico falho',f=>{f.estrutura.historico[1].fim=null;}],
    ['CHECK não efetivo',f=>{f.estrutura.checks.at(-1).efetivo='NO';}],['coluna',f=>f.novos.colunas.pop()],
    ['índice',f=>f.novos.indices.pop()],['FK externa',f=>{f.estrutura.fks.at(-1).bancoReferencia='outro';}],
    ['legado ativo',f=>{f.controle.legados=1;}],['reserva pendente',f=>{f.controle.reservas=1;}],['marco divergente',f=>{f.controle.politicas=1;}],
    ['consulta com status incompatível',f=>{f.controle.estados=1;}]
])test('Preflight simulado recusa '+nome,async()=>{const f=criarPreflightFake();alterar(f);await assert.rejects(verificarBanco(f.db,{inicioPolitica:env().ATENDIMENTO_INICIO_POLITICA}));});
test('Modo inativo: sete tabelas conservam fluxo; políticas persistidas impedem voltar ao financeiro antigo',async()=>{
    for(const n of [0,1]){
        let chamada=0;const db={$queryRaw:async s=>s.join('').includes("TABLE_NAME='MesaAstral'")?[{quantidade:0}]:[{quantidade:++chamada===1?1:n}]};
        if(n)await assert.rejects(verificarInativo(db),/DESLIGADA/);else await verificarInativo(db);
    }
});
test('Bootstrap simulado só retorna após recuperação, instala adaptador persistente com fence e libera recursos na falha',async()=>{
    const {prepararBootstrap}=require('../src/services/atendimento/bootstrap');let soltar,starts=0,fechados=0;
    const f=criarPreflightFake();const coord={iniciarWorker:()=>{starts++;return new Promise(r=>{soltar=r;});},dispose(){fechados++;}};
    const portas={verificarClient:verificarModelos,criarClienteLock:()=>({$disconnect:async()=>{fechados++;}}),
        adquirirExclusividade:async()=>({validar:async()=>{},encerrar:async()=>{fechados++;}}),
        criarServico:op=>{assert.equal(op.prisma,f.db);assert.equal(typeof op.validarExecucao,'function');return {};},criarCoordenador:()=>coord};
    let terminou=false;const p=prepararBootstrap({prisma:f.db,Prisma:f.Prisma,env:env(),aoFalhar(){}},portas).then(r=>{terminou=true;return r;});
    await new Promise(r=>setImmediate(r));assert.equal(terminou,false);assert.equal(starts,1);soltar({processados:100,pendentes:0});
    const r=await p;assert.equal(terminou,true);await r.encerrar();assert.equal(fechados,2);
    portas.criarCoordenador=()=>({iniciarWorker:async()=>{throw Error('FALHA_PRIVADA');},dispose(){fechados++;}});
    await assert.rejects(prepararBootstrap({prisma:f.db,Prisma:f.Prisma,env:env(),aoFalhar(){}},portas),/recusado/);
    assert.equal(fechados,4);
});
