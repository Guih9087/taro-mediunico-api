'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {planejar,lote}=require('../scripts/cartas/catalogo.cjs'),{validar}=require('../scripts/cartas/validar.cjs');
const {sha,relativo,dimensoes}=require('../scripts/cartas/arquivos.cjs');
test('116 registros reais; lote de dez preservado e nenhum arquivo planejado exigido',()=>{
    const m=planejar(),r=validar(m);assert.equal(r.ok,true,JSON.stringify(r.erros));assert.equal(r.arquivosVerificados.length,0);
    assert.equal(m.artes.filter(a=>a.sistema==='petit-lenormand').length,37);assert.equal(m.artes.filter(a=>a.sistema==='tarot-marselha').length,79);
    for(const modelo of lote.modelos){const a=m.artes.find(a=>a.assetId===modelo.assetId);assert.equal(a.mestrePlanejado,modelo.mestrePlanejado);assert.equal(a.destinoFuturo,modelo.exportacaoPlanejada);}
    assert.deepEqual(lote.modelos.filter(a=>a.cartaId).map(a=>a.cartaId),['lenormand-1','lenormand-2','lenormand-3','lenormand-24','marselha-maior-01','marselha-maior-03','marselha-maior-19','marselha-copas-01']);
});
for(const [nome,mudar] of [
    ['ID duplicado',m=>{m.artes[1].assetId=m.artes[0].assetId;}],
    ['referência inexistente',m=>{m.artes[0].cartaId='invalido';}],
    ['nome canônico alterado',m=>{m.artes[0].nomeCanonico='Novo nome';}],
    ['tipo errado',m=>{m.artes[0].tipo='verso';}],
    ['edição divergente',m=>{m.artes[0].edicao='vitral-celestial-v2';}],
    ['colisão de caminho por caixa',m=>{m.artes[1].exportacaoPlanejada=m.artes[0].exportacaoPlanejada.toUpperCase();}],
    ['traversal',m=>{m.artes[0].mestrePlanejado='../fora.svg';}],
    ['quantidade errada',m=>{m.artes.pop();}],
    ['formato inválido',m=>{m.artes[0].formatoPrevisto='text/html';}],
    ['aprovação automática',m=>{m.artes[0].aprovacao='approved';}],
    ['exportada sem arquivo',m=>{m.artes[0].estado='exported';}]
])test(`Recusa: ${nome}`,()=>{const m=planejar();mudar(m);assert.equal(validar(m).ok,false);});
test('Caminhos Windows inseguros são recusados',()=>{for(const p of ['C:/fora.svg','a/../b.svg','/absoluto.svg','a\\b.svg','a/con.svg','a/file.svg:stream','a./b.svg'])assert.equal(relativo(p),false,p);});
test('Metadados SVG e PNG em memória; triagem não equivale a aprovação visual',()=>{
    assert.deepEqual(dimensoes(Buffer.from('<svg width="800" height="1240" viewBox="0 0 160 248"></svg>'),'.svg'),[800,1240]);
    assert.throws(()=>dimensoes(Buffer.from('<svg width="800" height="1240"><script/></svg>'),'.svg'));
    assert.throws(()=>dimensoes(Buffer.from('<svg width="800" height="1240" viewBox="0 0 10 10"></svg>'),'.svg'));
    assert.throws(()=>dimensoes(Buffer.from('nao PNG'),'.png'));
    const png=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(png);png.write('IHDR',12);png.writeUInt32BE(800,16);png.writeUInt32BE(1240,20);assert.deepEqual(dimensoes(png,'.png'),[800,1240]);
    const webp=Buffer.alloc(30);webp.write('RIFF');webp.write('WEBP',8);webp.write('VP8X',12);webp.writeUIntLE(799,24,3);webp.writeUIntLE(1239,27,3);assert.deepEqual(dimensoes(webp,'.webp'),[800,1240]);
});
function virtual(t){
    // Buffers em memória: nenhuma imagem fictícia é escrita no workspace/disco.
    const mapa=new Map();for(const metodo of ['existsSync','lstatSync','statSync','readFileSync']){
        const original=fs[metodo].bind(fs);t.mock.method(fs,metodo,(p,...args)=>{
            const b=mapa.get(String(p));if(!b)return original(p,...args);
            if(metodo==='existsSync')return true;if(metodo==='lstatSync')return{isSymbolicLink:()=>false};
            if(metodo==='statSync')return{isFile:()=>true,size:b.length};return b;
        });
    }return mapa;
}
function produzir(m,mapa){const a=m.artes[0],b=Buffer.from('<svg width="800" height="1240"></svg>');
    const v={id:'r001',mestre:path.posix.dirname(a.mestrePlanejado)+'/revisoes/r001/carta.svg',sha256:sha(b),autor:'Ilustrador de teste',criadoEm:'2026-11-19T12:00:00Z'};
    a.revisoes=[v];a.revisaoAtual=v.id;a.estado='review';mapa.set(path.resolve(v.mestre),b);return{a,v,b};
}
test('Arquivo produzido exige hash correto e aprovação explícita vinculada ao mestre',t=>{
    const mapa=virtual(t),m=planejar(),{a,v}=produzir(m,mapa);assert.equal(validar(m).ok,true);
    a.estado='approved';a.aprovacao='approved';assert.equal(validar(m).ok,false);
    v.aprovacao={responsavel:'Responsável',em:'2026-11-19T13:00:00Z',sha256:v.sha256};v.direitos={autor:'Ilustrador',origem:'Própria',licenca:'Autorização registrada'};
    assert.equal(validar(m).ok,true);mapa.set(path.resolve(v.mestre),Buffer.from('alterado'));assert.equal(validar(m).ok,false);
});
test('Exportação ausente, dimensões e histórico imutável são verificados',t=>{
    const mapa=virtual(t),m=planejar(),{a,v,b}=produzir(m,mapa);
    a.estado='exported';a.aprovacao='approved';v.aprovacao={responsavel:'Responsável',em:'2026-11-19T13:00:00Z',sha256:v.sha256};v.direitos={autor:'Ilustrador',origem:'Própria',licenca:'Autorizada'};
    v.exportacao={arquivo:path.posix.dirname(a.exportacaoPlanejada)+'/revisoes/r001/carta.svg',sha256:sha(b),largura:800,altura:1240};
    assert.equal(validar(m).ok,false);mapa.set(path.resolve(v.exportacao.arquivo),b);assert.equal(validar(m).ok,true);
    const base=structuredClone(m);v.exportacao.largura=400;assert.equal(validar(m,{base}).ok,false);v.exportacao.largura=800;
    v.aprovacao.responsavel='Outra pessoa';assert.equal(validar(m,{base}).ok,false);
    a.revisoes=[];a.estado='planned';a.aprovacao='pending';a.revisaoAtual=null;assert.equal(validar(m,{base}).ok,false);
});
test('Nova edição mantém identidades e separa caminhos',()=>{const a=planejar(1),b=planejar(2);assert.equal(validar(b).ok,true);assert.deepEqual(a.artes.map(a=>a.assetId),b.artes.map(a=>a.assetId));assert.ok(b.artes.every(a=>a.mestrePlanejado.includes('/vitral-celestial-v2/')));});
test('JSON inválido identifica o manifesto; planejamento não sobrescreve v1',t=>{
    const {lerManifesto}=require('../scripts/cartas/cli.cjs');const arquivo='docs/cartas/colecao-v1.json',conteudo=fs.readFileSync(arquivo);
    const original=fs.readFileSync.bind(fs);const mock=t.mock.method(fs,'readFileSync',(p,...args)=>String(p)===path.resolve(arquivo)?'{"incompleto":':original(p,...args));
    assert.throws(()=>lerManifesto(arquivo),/Não foi possível ler JSON docs\/cartas\/colecao-v1.json/);mock.mock.restore();
    const r=require('node:child_process').spawnSync(process.execPath,['scripts/cartas/cli.cjs','planejar','v1'],{encoding:'utf8',windowsHide:true});assert.equal(r.status,1);assert.match(r.stderr,/EEXIST/);assert.deepEqual(fs.readFileSync(arquivo),conteudo);
});
