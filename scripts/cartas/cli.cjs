'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {planejar}=require('./catalogo.cjs'),{validar}=require('./validar.cjs'),{seguro}=require('./arquivos.cjs');
const raiz=path.resolve(__dirname,'../..');
function lerManifesto(arquivo){
    try{return JSON.parse(fs.readFileSync(seguro(raiz,arquivo),'utf8'));}
    catch(e){throw Error(`Não foi possível ler JSON ${arquivo}: ${e.message}`);}
}
function main(args){
    const [acao,arg,...extras]=args;if(extras.length)throw Error('Argumentos em excesso');
    if(acao==='planejar'){
        if(!/^v[1-9]\d*$/.test(arg||''))throw Error('Uso: node scripts/cartas/cli.cjs planejar v2');
        const m=planejar(Number(arg.slice(1))),p=seguro(raiz,`docs/cartas/colecao-${arg}.json`);
        // wx: não sobrescreve um inventário existente. Não gera imagens.
        fs.writeFileSync(p,JSON.stringify(m,null,2)+'\n',{flag:'wx'});
        for(const s of ['petit-lenormand','tarot-marselha'])for(const pasta of ['mestres','otimizadas']){
            const dir=seguro(raiz,`artes/cartas/${s}/${m.edicao}/${pasta}`);fs.mkdirSync(dir,{recursive:true});
            const nota=path.join(dir,'README.md');if(!fs.existsSync(nota))fs.writeFileSync(nota,`# ${s} / ${m.edicao} / ${pasta}\n\nArea de producao fora de public. Nenhuma imagem produzida. Consulte docs/cartas/pipeline.md.\n`);
        }
        console.log(`Inventário planejado: docs/cartas/colecao-${arg}.json (116 artes; nenhuma imagem criada).`);return;
    }
    if(!['validar','progresso'].includes(acao))throw Error('Comandos: planejar vN | validar [docs/cartas/colecao-vN.json] | progresso [manifesto]');
    const arquivo=arg||'docs/cartas/colecao-v1.json';if(!/^docs\/cartas\/colecao-v[1-9]\d*\.json$/.test(arquivo))throw Error('Manifesto deve usar docs/cartas/colecao-vN.json');
    const m=lerManifesto(arquivo);
    if(m.edicao!==`vitral-celestial-${arquivo.match(/(v\d+)\.json$/)[1]}`)throw Error('Edição não corresponde ao nome do manifesto');
    const op={cwd:raiz,encoding:'utf8',windowsHide:true};
    const arvore=spawnSync('git',['ls-tree','HEAD','--',arquivo],op);
    if(arvore.error||arvore.status!==0)throw Error('Git indisponível para comparação histórica');
    let base=null;
    if(arvore.stdout.trim()){
        const g=spawnSync('git',['show',`HEAD:${arquivo}`],op);
        if(g.error||g.status!==0)throw Error('Não foi possível ler baseline em HEAD');
        base=JSON.parse(g.stdout);
    }
    const r=validar(m,{raiz,base});
    const importacao = arquivo === 'docs/cartas/colecao-v1.json'
        ? require('./importacao.cjs').validarImportacao(lerManifesto('docs/cartas/importacao-vitral-v1.json'), raiz) : undefined;
    console.log(JSON.stringify({...r,importacao,baseline:base?'HEAD':'Manifesto novo: sem baseline em HEAD',totais:{total:m.artes.length,lenormand:m.artes.filter(a=>a.sistema==='petit-lenormand').length,marselha:m.artes.filter(a=>a.sistema==='tarot-marselha').length},progresso:m.artes.reduce((c,a)=>(c[a.estado]=(c[a.estado]||0)+1,c),{})},null,2));
    if(!r.ok)process.exitCode=1;
}
if(require.main===module)try{main(process.argv.slice(2));}catch(e){console.error(`Pipeline de cartas: ${e.message}`);process.exitCode=1;}
module.exports={main,lerManifesto};
