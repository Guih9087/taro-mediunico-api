'use strict';
process.env.DATABASE_MODE='memory';process.env.NODE_ENV='test';
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {sistemas}=require('../src/services/mesa-astral/biblioteca');
const {selecionarCatalogo,validarCatalogo}=require('../src/services/mesa-astral/catalogos');
const {criarServicoPersistente}=require('../src/services/mesa-astral/servico-persistente');
const {criarOutbox,sanearSnapshot}=require('../src/services/mesa-astral/outbox');
const json=v=>JSON.stringify(v,(_,x)=>typeof x==='bigint'?String(x):x);
function catalogoLegado(){return structuredClone(require('./fixtures/lenormand-catalogo-v1.json'));}
function ambiente(catalogoAtual=selecionarCatalogo){
    const f=require('./fixtures/mesa-astral-prisma-fake.cjs').criarPrismaMesaFake();
    const autenticar=async token=>({id:token==='prof'?2:1,tipo:token==='prof'?'TAROLOGO':'CLIENTE'});
    const criar=op=>criarServicoPersistente({prisma:f.prisma,autenticar,catalogoAtual,...op});
    const ctx={token:'prof',salaAutorizada:id=>id===7};let s=criar(),mesa;
    const obter=async()=>{mesa=(await s.obter(ctx,7)).mesa;return mesa;};
    const cmd=(acao,extra={})=>({idConsulta:7,instancia:mesa.instancia,revisao:mesa.revisao,operacaoId:randomUUID(),acao,...extra});
    const agir=async(acao,extra)=>{const r=await s.comandar(ctx,cmd(acao,extra));mesa=r.mesa;return r;};
    return {f,ctx,criar,obter,cmd,agir,get s(){return s;},get mesa(){return mesa;},reiniciar(op){s=criar(op);}};
}
test('Catálogo 2 declara quatro métodos versionados; linha de três conserva posições, nome e descrição',()=>{
    const c=selecionarCatalogo('petit-lenormand','svg-inicial');assert.equal(c.versao,2);assert.equal(c.edicao,'svg-inicial');assert.equal(c.versaoArtes,'1');
    assert.deepEqual(c.metodos.map(m=>[m.id,m.quantidade,m.versao]),[['linha-tres',3,1],['carta-unica',1,1],['linha-cinco',5,1],['quadro-nove',9,1]]);
    const anterior=catalogoLegado();for(const [k,v]of Object.entries(anterior.metodos[0]))assert.deepEqual(c.metodos[0][k],v);
    assert.deepEqual(c.cartas,anterior.cartas);assert.equal(c.verso,anterior.verso);
    for(const m of c.metodos){assert.equal(m.posicoes.length,m.quantidade);assert.equal(new Set(m.posicoes).size,m.quantidade);assert.equal(m.regras.repeticaoNaTiragem,false);}
    assert.equal(sistemas.length,2);assert.equal(sistemas[0].id,'petit-lenormand');validarCatalogo(anterior);validarCatalogo(c);
});
for(const [id,n]of [['carta-unica',1],['linha-tres',3],['linha-cinco',5],['quadro-nove',9],['mesa-real',36]])test(`${id}: distribuição, privacidade, recuperação, idempotência, concorrência e encerramento`,async()=>{
    const a=ambiente();await a.obter();await a.agir('selecionar',{sistema:'petit-lenormand',metodo:id});await a.agir('embaralhar');await a.agir('distribuir');
    assert.equal(a.mesa.cartas.length,n);assert.ok(a.mesa.cartas.every(c=>c.carta===undefined));assert.equal(a.mesa.metodoDetalhes.quantidade,n);
    const db=a.f.ler(),ordem=db.cartaTiragemAstral.map(c=>c.cartaId);assert.equal(new Set(ordem).size,36);assert.equal(new Set(db.posicaoMesaAstral.map(p=>p.cartaId)).size,n);
    if (id === 'mesa-real') {
        const cliente = await a.s.obter({ ...a.ctx, token:'cliente' },7);
        assert.deepEqual(cliente.mesa.cartas, selecionarCatalogo('petit-lenormand').cartas.map((c,posicao) =>
            ({posicao, rotulo:`Casa ${c.numero} · ${c.nome}`, revelada:false})));
        assert.ok(cliente.sistemas.every(s => !Object.hasOwn(s,'cartas')));
    }
    const financeiro=structuredClone({u:db.usuario,a:db.atendimentoConsulta,m:db.movimentoCarteira,c:db.consulta});
    const repetir=a.cmd('revelar',{posicao:0});let r=await a.s.comandar(a.ctx,repetir);assert.equal(r.mesa.cartas.filter(c=>c.carta).length,1);
    assert.equal((await a.s.comandar(a.ctx,repetir)).alterou,false);
    await a.obter();const antes=a.mesa;a.reiniciar();assert.deepEqual(await a.obter(),antes);
    if(n>1){const outro=a.criar(),x=a.cmd('revelar',{posicao:1}),y=a.cmd('revelar',{posicao:n-1});
        const disputas=await Promise.allSettled([a.s.comandar(a.ctx,x),outro.comandar(a.ctx,y)]);assert.equal(disputas.filter(r=>r.status==='fulfilled').length,1);await a.obter();}
    const eventos=[];await criarOutbox({prisma:a.f.prisma,publicar:async(_s,_e,d)=>eventos.push(d)}).processar();
    assert.ok(eventos.every(e=>e.metodoDetalhes.quantidade===n&&e.cartas.every(c=>c.revelada||!c.carta)));
    await assert.rejects(a.s.comandar({token:'cliente',salaAutorizada:()=>true},a.cmd('encerrar')));
    await a.agir('encerrar');const h=await a.s.historico({token:'cliente'},7);assert.equal(h.tiragens[0].cartas.length,n);assert.equal(h.tiragens[0].metodoDetalhes.id,id);
    const fim=a.f.ler();assert.deepEqual({u:fim.usuario,a:fim.atendimentoConsulta,m:fim.movimentoCarteira,c:fim.consulta},financeiro);
    a.f.adulterar(d=>{d.consulta[0].status='FINALIZADO';d.atendimentoConsulta[0].estado='ENCERRADO';});
    await assert.rejects(a.agir('selecionar',{sistema:'petit-lenormand',metodo:id}),{codigo:'CONSULTA_INATIVA'});
});
test('Histórico de catálogo 1 permanece byte a byte; opções atuais permitem nova tiragem sem reescrever a antiga',async()=>{
    const a=ambiente(catalogoLegado);await a.obter();await a.agir('selecionar',{sistema:'petit-lenormand',metodo:'linha-tres'});await a.agir('embaralhar');await a.agir('distribuir');await a.agir('revelar',{posicao:1});await a.agir('encerrar');
    const original=json(a.f.ler().tiragemAstral[0]);const cartas=json(a.f.ler().cartaTiragemAstral);const op=json(a.f.ler().operacaoMesaAstral);
    a.reiniciar({catalogoAtual:selecionarCatalogo});const rec=await a.s.obter(a.ctx,7);
    assert.equal(rec.sistemas[0].versao,1);assert.equal(rec.sistemas[0].metodos.length,1);assert.equal(rec.sistemasDisponiveis[0].metodos.length,5);
    assert.equal(rec.mesa.metodoDetalhes.versao,undefined);
    const salva = (await a.s.historico({token:'cliente'},7)).tiragens[0];
    assert.equal(salva.edicao,'svg-inicial');
    assert.match(salva.cartas[1].carta.imagem,/^\/img\/mesa-astral\/lenormand-\d+\.svg$/);
    assert.equal(salva.cartas[0].carta,undefined);
    assert.equal(rec.sistemasDisponiveis[0].edicao,'vitral-celestial-v1');
    await a.agir('selecionar',{sistema:'petit-lenormand',metodo:'quadro-nove'});await a.agir('embaralhar');
    assert.equal(json(a.f.ler().tiragemAstral[0]),original);
    assert.equal(json(a.f.ler().cartaTiragemAstral.slice(0,36)),cartas);
    assert.equal(json(a.f.ler().operacaoMesaAstral.slice(0,5)),op);
});
test('Versões, quantidades e regras incompatíveis são recusadas; snapshots antigos sem detalhes seguem válidos',async()=>{
    for(const mudar of [c=>{c.metodos[1].versao=0;},c=>{c.metodos[3].quantidade=8;},c=>{c.metodos[3].regras.ordem='esquerda-para-direita';},c=>{c.metodos[1].regras.invertidas=true;},c=>{c.metodos[1].id=c.metodos[0].id;}]){
        const c=selecionarCatalogo('petit-lenormand');mudar(c);assert.throws(()=>validarCatalogo(c));}
    const a=ambiente();await a.obter();await a.agir('selecionar',{sistema:'petit-lenormand',metodo:'quadro-nove'});const d=structuredClone(a.mesa);delete d.metodoDetalhes;
    assert.equal(sanearSnapshot(d).metodoDetalhes,undefined);
});
