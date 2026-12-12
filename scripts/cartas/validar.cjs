'use strict';
const path=require('node:path'),{isDeepStrictEqual:igual}=require('node:util');
const {referencias,lote,planejar}=require('./catalogo.cjs');
const {relativo,verificarArquivo}=require('./arquivos.cjs');
const estados=['planned','generated','review','revision','approved','exported','integrated'];
const data=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT/.test(s)&&Number.isFinite(Date.parse(s));
const texto=s=>typeof s==='string'&&s.trim().length>0;
function validar(m,{raiz=path.resolve(__dirname,'../..'),base=null}={}) {
    const erros=[],notas=[],exigir=(ok,msg)=>{if(!ok)throw Error(msg);};
    try{
        exigir(m?.versaoManifesto===1&&m.ativarNaInterface===false,'Cabeçalho inválido; publicação automática proibida');
        exigir(/^vitral-celestial-v[1-9]\d*$/.test(m.edicao),'Edição inválida');
        exigir(Array.isArray(m.artes)&&m.artes.length===116,'Coleção deve conter exatamente 116 artes');
        const refs=referencias(),esperado=planejar(Number(m.edicao.split('-v').at(-1))),ids=new Set(),cartas=new Set(),caminhos=new Set();
        exigir(lote.modelos.length===10&&new Set(lote.modelos.map(a=>a.assetId)).size===10,'Lote inicial inconsistente');
        for(const modelo of lote.modelos){const r=refs.find(r=>r.assetId===modelo.assetId);exigir(r&&['sistema','cartaId','nomeCanonico','numero','numeracao','tipo'].every(k=>igual(r[k],modelo[k])),`Lote inicial diverge do catálogo: ${modelo.assetId}`);}
        function caminho(p){exigir(relativo(p),`Caminho inválido: ${p}`);exigir(!caminhos.has(p.toLowerCase()),`Colisão de caminho (Windows): ${p}`);caminhos.add(p.toLowerCase());}
        for(const a of m.artes)try{
            exigir(a&&typeof a.assetId==='string','Registro sem assetId');
            exigir(!ids.has(a.assetId.toLowerCase()),`ID duplicado: ${a.assetId}`);ids.add(a.assetId.toLowerCase());
            const r=refs.find(r=>r.assetId===a.assetId),e=esperado.artes.find(r=>r.assetId===a.assetId);
            exigir(r&&['sistema','cartaId','nomeCanonico','numero','numeracao','tipo'].every(k=>igual(r[k],a[k])),`Referência/nome/número/tipo incompatível: ${a.assetId}`);
            const chave=a.sistema+':'+(a.cartaId||'verso');exigir(!cartas.has(chave),`Carta/verso repetido: ${chave}`);cartas.add(chave);
            exigir(a.edicao===m.edicao,`Edição divergente: ${a.assetId}`);
            for(const k of ['mestrePlanejado','exportacaoPlanejada','destinoFuturo']){caminho(a[k]);exigir(a[k]===e[k],`Caminho planejado fora da convenção: ${a[k]}`);}
            exigir(a.formatoPrevisto==='image/svg+xml','Formato planejado divergente; formatos finais ficam nas revisões');
            exigir(estados.includes(a.estado)&&['pending','approved','rejected'].includes(a.aprovacao),`Estado inválido: ${a.assetId}`);
            exigir(Array.isArray(a.revisoes),'Revisões devem ser uma lista');
            const revIds=new Set();
            for(const v of a.revisoes){
                exigir(/^r\d{3,}$/.test(v.id)&&!revIds.has(v.id),`Revisão inválida/duplicada: ${a.assetId}`);revIds.add(v.id);
                exigir(v.id===`r${String(revIds.size).padStart(3,'0')}`,'Revisões devem ser sequenciais e imutáveis');
                exigir(data(v.criadoEm)&&texto(v.autor),'Revisão sem autor/data');caminho(v.mestre);
                exigir(v.mestre.startsWith(path.posix.dirname(a.mestrePlanejado)+`/revisoes/${v.id}/`),'Mestre deve ficar no diretório da revisão');
                notas.push({assetId:a.assetId,revisao:v.id,...verificarArquivo(raiz,v.mestre,v.sha256,{perfil:v.perfil})});
                if(v.aprovacao){exigir(texto(v.aprovacao.responsavel)&&data(v.aprovacao.em)&&v.aprovacao.sha256===v.sha256,'Aprovação explícita deve identificar responsável, data e hash do mestre');
                    exigir(v.direitos&&['autor','origem','licenca'].every(k=>texto(v.direitos[k])),'Aprovação sem registro de autoria/origem/licença');}
                if(v.exportacao){const x=v.exportacao;caminho(x.arquivo);exigir(v.aprovacao,'Exportação sem aprovação visual');
                    exigir(x.arquivo.startsWith(path.posix.dirname(a.exportacaoPlanejada)+`/revisoes/${v.id}/`),'Exportação fora da revisão');
                    const ver=verificarArquivo(raiz,x.arquivo,x.sha256,{exportacao:true,perfil:v.perfil});exigir(igual(ver.dimensoes,[x.largura,x.altura]),'Dimensões declaradas não conferem');notas.push({assetId:a.assetId,...ver});}
            }
            if(a.estado==='planned')exigir(a.revisoes.length===0&&a.revisaoAtual===null&&a.aprovacao==='pending','Arte planejada não pode ter produção/aprovação registrada');
            else{
                const atual=a.revisoes.at(-1);exigir(atual&&atual.id===a.revisaoAtual,'Estado produzido exige arquivo mestre e última revisão atual');
                exigir((a.aprovacao==='approved')===!!atual.aprovacao,'Estado de aprovação não corresponde à revisão atual');
                exigir(!['approved','exported','integrated'].includes(a.estado)||a.aprovacao==='approved','Estado exige aprovação visual explícita');
                exigir(!['exported','integrated'].includes(a.estado)||atual.exportacao,'Exportada exige arquivo e metadados de exportação');
                if(a.estado==='integrated')exigir(a.integracao&&texto(a.integracao.commit)&&data(a.integracao.em),'Integração exige registro manual do commit/data');
            }
            if(base){const anterior=base.artes?.find(r=>r.assetId===a.assetId);
                exigir(base.edicao===m.edicao,'Baseline pertence a outra edição');
                for(const v of anterior?.revisoes||[]) {const nova=a.revisoes.find(r=>r.id===v.id);exigir(nova,'Revisão histórica removida');
                    for(const k of ['id','mestre','sha256','perfil','autor','criadoEm'])exigir(igual(v[k],nova[k]),`Revisão histórica sobrescrita: ${a.assetId}/${v.id}/${k}`);
                    if(v.aprovacao)exigir(igual(v.aprovacao,nova.aprovacao)&&igual(v.direitos,nova.direitos),'Aprovação histórica modificada');
                    if(v.exportacao)exigir(igual(v.exportacao,nova.exportacao),'Exportação histórica modificada');}
                if(anterior?.estado==='integrated')exigir(igual(anterior,a),'Edição integrada é imutável; crie v2');
            }
        }catch(e){erros.push(`${a?.assetId||'registro'}: ${e.message}`);}
        for(const [s,total] of [['petit-lenormand',37],['tarot-marselha',79]])exigir(m.artes.filter(a=>a.sistema===s).length===total,`Quantidade de ${s} deve ser ${total}`);
    }catch(e){erros.push(e.message);}
    return {ok:erros.length===0,erros,arquivosVerificados:notas,limites:'Metadados dimensionais e triagem SVG; sem decodificação completa, aprovação visual, auditoria XML/CSP ou comprovação jurídica de licenças.'};
}
module.exports={validar,estados};
