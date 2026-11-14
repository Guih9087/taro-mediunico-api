'use strict';
process.env.DATABASE_MODE='memory';process.env.NODE_ENV='test';
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {selecionarCatalogo,validarCatalogo}=require('../src/services/mesa-astral/catalogos');
const {criarServicoPersistente}=require('../src/services/mesa-astral/servico-persistente');
const {criarOutbox,sanearSnapshot}=require('../src/services/mesa-astral/outbox');
const sistema='tarot-marselha',cat=()=>selecionarCatalogo(sistema);
function ambiente(){
    const f=require('./fixtures/mesa-astral-prisma-fake.cjs').criarPrismaMesaFake();
    const autenticar=async token=>({id:({prof:2,cliente:1,terceiro:3,outroProf:4,admin:5})[token],tipo:({prof:'TAROLOGO',cliente:'CLIENTE',terceiro:'CLIENTE',outroProf:'TAROLOGO',admin:'ADMIN'})[token]});
    const criar=op=>criarServicoPersistente({prisma:f.prisma,autenticar,...op}),ctx={token:'prof',salaAutorizada:id=>id===7};let s=criar(),mesa;
    const obter=async()=>{mesa=(await s.obter(ctx,7)).mesa;return mesa;};
    const cmd=(acao,extra={})=>({idConsulta:7,instancia:mesa.instancia,revisao:mesa.revisao,operacaoId:randomUUID(),acao,...extra});
    const agir=async(acao,extra)=>{const r=await s.comandar(ctx,cmd(acao,extra));mesa=r.mesa;return r;};
    return{f,ctx,criar,obter,cmd,agir,get s(){return s;},get mesa(){return mesa;},reiniciar(op){s=criar(op);}};
}
const seguro=d=>{assert.equal('ordem'in d,false);assert.ok(d.cartas.every(p=>p.revelada?!!p.carta:!Object.hasOwn(p,'carta')));};
test('Marselha: 78 identidades imutáveis, 22 maiores e 14 cartas por naipe; regras e métodos próprios',()=>{
    const c=validarCatalogo(cat());assert.equal(c.cartas.length,78);assert.equal(new Set(c.cartas.map(c=>c.id)).size,78);
    assert.equal(c.cartas.filter(c=>c.categoria==='arcano-maior').length,22);
    for(const naipe of['paus','copas','espadas','ouros']){
        const cartas=c.cartas.filter(c=>c.naipe===naipe);assert.equal(cartas.length,14);
        assert.deepEqual(cartas.filter(c=>!c.figura).map(c=>c.numero),[1,2,3,4,5,6,7,8,9,10]);
        assert.deepEqual(cartas.filter(c=>c.figura).map(c=>c.figura),['valete','cavaleiro','rainha','rei']);
    }
    assert.equal(c.cartas.find(c=>c.id==='marselha-maior-08').nome,'A Justiça');assert.equal(c.cartas.find(c=>c.id==='marselha-maior-11').nome,'A Força');
    assert.equal(c.cartas.find(c=>c.id==='marselha-maior-mat').numero,null);assert.equal(c.cartas.find(c=>c.id==='marselha-maior-13').nomeTradicional,null);
    assert.equal(c.cartas.find(c=>c.id==='marselha-maior-04').numeracao,'IIII');assert.equal(c.cartas.find(c=>c.id==='marselha-maior-19').numeracao,'XVIIII');
    assert.deepEqual(c.metodos.map(m=>[m.id,m.quantidade,m.versao]),[['marselha-carta-unica',1,1],['marselha-linha-tres',3,1],['marselha-linha-cinco',5,1]]);
    for(const m of c.metodos){assert.equal(m.posicoes.length,m.quantidade);assert.equal(new Set(m.posicoes).size,m.quantidade);assert.equal(m.regras.interpretacao,'contextual-marselha');}
    const len=selecionarCatalogo('petit-lenormand');assert.ok(c.cartas.every(c=>!len.cartas.some(l=>l.id===c.id)));
    assert.ok(c.metodos.every(m=>!len.metodos.some(l=>l.id===m.id)));assert.equal(c.metodos.some(m=>m.id.includes('celta')),false);
    assert.ok(Object.isFrozen(require('../src/services/mesa-astral/biblioteca').obterSistema(sistema).cartas[0]));
});
test('Marselha: 79 SVGs locais próprios, versionados, temporários e sem conteúdo ativo ou recursos externos',()=>{
    const c=cat();for(const carta of c.cartas){
        assert.equal(carta.referenciaVisual.edicao,c.edicao);assert.equal(carta.referenciaVisual.versao,c.versaoArtes);
        assert.ok(carta.imagem.startsWith('/img/mesa-astral/tarot-marselha/temporaria-v1/'));
        const svg=fs.readFileSync(path.join(__dirname,'../public',carta.imagem),'utf8');
        assert.match(svg,/REPRESENTAÇÃO TEMPORÁRIA/);assert.match(svg,/viewBox="0 0 160 248"/);assert.doesNotMatch(svg,/<script|foreignObject|onload|href=|url\(/i);
    }assert.ok(fs.existsSync(path.join(__dirname,'../public',c.verso)));
});
for(const [metodo,n]of[['marselha-carta-unica',1],['marselha-linha-tres',3],['marselha-linha-cinco',5]])test(`${metodo}: persistência simulada, privacidade, idempotência, concorrência, recuperação e permissões`,async()=>{
    const a=ambiente(),financeiro=a.f.ler();await a.obter();const escolhas=await a.s.obter(a.ctx,7);assert.deepEqual(escolhas.sistemasDisponiveis.map(s=>s.id),['petit-lenormand',sistema]);
    await a.agir('selecionar',{sistema,metodo});await a.agir('embaralhar');
    const ordem=a.f.ler().cartaTiragemAstral;assert.equal(ordem.length,78);assert.equal(new Set(ordem.map(c=>c.cartaId)).size,78);
    await a.agir('distribuir');assert.equal(a.mesa.cartas.length,n);seguro(a.mesa);assert.equal(a.mesa.cartas.filter(p=>p.carta).length,0);
    const cmd=a.cmd('revelar',{posicao:0});await a.s.comandar(a.ctx,cmd);assert.equal((await a.s.comandar(a.ctx,cmd)).alterou,false);await a.obter();
    for(const token of['cliente','terceiro','outroProf','admin'])await assert.rejects(a.s.comandar({...a.ctx,token},a.cmd('encerrar')));
    await assert.rejects(a.s.comandar({...a.ctx,salaAutorizada:()=>false},a.cmd('encerrar')));
    const outra=a.criar(),comando1=a.cmd(n===1?'encerrar':'revelar',n===1?{}:{posicao:1}),comando2=a.cmd(n===1?'encerrar':'revelar',n===1?{}:{posicao:n-1});
    const resultados=await Promise.allSettled([a.s.comandar(a.ctx,comando1),outra.comandar(a.ctx,comando2)]);assert.equal(resultados.filter(r=>r.status==='fulfilled').length,1);await a.obter();
    const antes=a.mesa;a.reiniciar({catalogoAtual(){throw Error('Edição retirada');}});assert.deepEqual(await a.obter(),antes);
    const eventos=[];await criarOutbox({prisma:a.f.prisma,publicar:async(_s,_e,d)=>eventos.push(d)}).processar();eventos.forEach(seguro);assert.deepEqual(eventos.at(-1),antes);
    if(a.mesa.fase!=='ENCERRADA')await a.agir('encerrar');const h=await a.s.historico({token:'cliente'},7);assert.equal(h.tiragens[0].cartas.length,n);seguro(h.tiragens[0]);
    const depois=a.f.ler();for(const k of['consulta','usuario','atendimentoConsulta','movimentoCarteira'])assert.deepEqual(depois[k],financeiro[k]);
    a.f.adulterar(d=>{d.consulta[0].status='FINALIZADO';d.atendimentoConsulta[0].estado='ENCERRADO';});
    await assert.rejects(a.agir('revelar',{posicao:0}),{codigo:'CONSULTA_INATIVA'});
});
test('Marselha: Mat sem número e corte sobrevivem ao saneamento; identidades ocultas são recusadas',()=>{
    const c=cat(),{cartaPublica}=require('../src/services/mesa-astral/persistencia');
    const base={idConsulta:7,instancia:randomUUID(),eventoId:randomUUID(),revisao:1,cartas:[],fase:'DISTRIBUIDA',acao:'revelar',sistema,metodo:'marselha-carta-unica',tiragemId:randomUUID(),edicao:c.edicao,versaoCatalogo:1,versaoArtes:'1',statusConsulta:'EM_ANDAMENTO',somenteLeitura:false,metodoDetalhes:c.metodos[0]};
    for(const id of['marselha-maior-mat','marselha-copas-rainha','marselha-maior-13']){
        const carta=cartaPublica(c.cartas.find(c=>c.id===id));const d={...base,cartas:[{posicao:0,rotulo:c.metodos[0].posicoes[0],revelada:true,carta}]};assert.deepEqual(sanearSnapshot(d).cartas[0].carta,carta);
        assert.throws(()=>sanearSnapshot({...d,cartas:[{...d.cartas[0],revelada:false}]}));
    }
});
test('Marselha: sistemas, métodos, edições e regras incompatíveis são recusados',async()=>{
    const a=ambiente();await a.obter();for(const extra of[{sistema,metodo:'linha-tres'},{sistema:'petit-lenormand',metodo:'marselha-carta-unica'},{sistema,metodo:'marselha-carta-unica',edicao:'svg-inicial'},{sistema,metodo:'cruz-celta'}])await assert.rejects(a.agir('selecionar',extra));
    for(const mudar of[c=>{c.cartas[0].id='lenormand-1';},c=>{c.cartas.pop();},c=>{c.cartas[0].categoria='arcano-menor';},c=>{c.metodos[0].regras.interpretacao='contextual-pelo-tarologo';},c=>{c.metodos[0].versao=0;},c=>{c.metodos[0].regras.invertidas=true;}]){const c=cat();mudar(c);assert.throws(()=>validarCatalogo(c));}
});
test('Troca entre sistemas e futura edição visual preservam snapshots, sorteios e histórico anterior',async()=>{
    const a=ambiente();await a.obter();await a.agir('selecionar',{sistema:'petit-lenormand',metodo:'linha-tres'});await a.agir('embaralhar');await a.agir('distribuir');await a.agir('revelar',{posicao:0});await a.agir('encerrar');
    const len=structuredClone(a.f.ler());await a.agir('selecionar',{sistema,metodo:'marselha-linha-cinco'});await a.agir('embaralhar');await a.agir('distribuir');await a.agir('revelar',{posicao:0});await a.agir('encerrar');
    const antes=await a.s.historico({token:'cliente'},7),sorteio=structuredClone(a.f.ler());
    a.reiniciar({catalogoAtual(id){const c=selecionarCatalogo(id);if(id===sistema){c.edicao='edicao-autoral-v2';c.versaoArtes='2';c.arteTemporaria=false;c.cartas.forEach(k=>{k.imagem=k.imagem.replace('temporaria-v1','edicao-autoral-v2');k.referenciaVisual={edicao:c.edicao,versao:'2',temporaria:false};});}return c;}});
    assert.deepEqual(await a.s.historico({token:'cliente'},7),antes);
    await a.agir('selecionar',{sistema,metodo:'marselha-carta-unica',edicao:'edicao-autoral-v2'});await a.agir('embaralhar');
    const fim=a.f.ler();assert.deepEqual(fim.tiragemAstral.slice(0,2),sorteio.tiragemAstral);assert.deepEqual(fim.cartaTiragemAstral.slice(0,114),sorteio.cartaTiragemAstral);assert.deepEqual(fim.operacaoMesaAstral.slice(0,5),len.operacaoMesaAstral);
});
test('Títulos de ampliação preservam a numeração própria e o Lenormand',async()=>{
    const {tituloCarta}=await import('../public/js/celestial/mesa-astral.mjs');assert.equal(tituloCarta(cat().cartas[0]),'O Louco · Le Mat');
    assert.equal(tituloCarta(cat().cartas.find(c=>c.id==='marselha-maior-04')),'IIII · O Imperador');
    assert.equal(tituloCarta(cat().cartas.find(c=>c.id==='marselha-copas-rei')),'Rei de Copas');assert.equal(tituloCarta(selecionarCatalogo('petit-lenormand').cartas[0]),'1 · Cavaleiro');
});
