'use strict';
const { apenasCampos, erroHttp, idPositivo } = require('../utils/validacao');
const { transacaoSegura } = require('../db/helpers');
const tamanho = 10;

function pagina(query) {
    apenasCampos(query,['pagina']);
    const n = idPositivo(query.pagina ?? 1);
    if (n > 1000000) throw erroHttp(400,'Página inválida.');
    return {skip:(n-1)*tamanho,take:tamanho};
}
function resumo(grupos) {
    const distribuicao = [1,2,3,4,5].map(n=>grupos.find(g=>g.nota===n)?._count ?? 0);
    const totalAvaliacoes = distribuicao.reduce((a,b)=>a+b,0);
    const soma = distribuicao.reduce((a,b,i)=>a+b*(i+1),0);
    return { distribuicao, totalAvaliacoes, mediaNotas:totalAvaliacoes ? Number((soma/totalAvaliacoes).toFixed(1)) : 0 };
}
function projetar(a,visao) {
    const estado = a.moderacao || 'PUBLICO';
    const autor = visao==='CLIENTE', admin = visao==='ADMIN';
    return {id:a.id, nota:a.nota,
        comentario:estado==='PUBLICO' || estado==='MANTIDO' || autor || admin ? a.comentario : '',
        ...(autor && {idConsulta:a.idConsulta,idTarologo:a.idTarologo}),
        ...(admin && {motivo:a.motivoDenuncia}),
        ...(autor || admin ? {estado} : {denunciavel:estado==='PUBLICO' && !!a.comentario})};
}
async function listar(db,where,query,visao) {
    const janela = pagina(query);
    let lista, grupos;
    if (db) {
        [lista,grupos] = await Promise.all([
            db.avaliacao.findMany({where,...janela,orderBy:{id:'desc'}}),
            db.avaliacao.groupBy({where,by:['nota'],_count:true})
        ]);
    } else {
        const itens = require('../controllers/avaliacoes.controller').avaliacoes.filter(a=>
            Object.entries(where).every(([k,v])=>a[k]===v));
        grupos = [1,2,3,4,5].map(nota=>({nota,_count:itens.filter(a=>a.nota===nota).length}));
        lista = itens.reverse().slice(janela.skip,janela.skip+janela.take);
    }
    const totais = resumo(grupos);
    return {...totais,mais:janela.skip+janela.take<totais.totalAvaliacoes,avaliacoes:lista.map(a=>projetar(a,visao))};
}
async function alterar(db, id, ator, body, decidir) {
    apenasCampos(body,decidir?['decisao']:['motivo']);
    if (decidir ? !['MANTIDO','OCULTO'].includes(body.decisao) : !['OFENSA','PRIVACIDADE','SPAM'].includes(body.motivo))
        throw erroHttp(422,'Escolha uma opção válida.');
    const executar = async tx => {
        const a = tx ? await tx.avaliacao.findUnique({where:{id}}) :
            require('../controllers/avaliacoes.controller').avaliacoes.find(item=>item.id===id);
        if (!a?.comentario) throw erroHttp(404,'Comentário indisponível.');
        const esperado = decidir?'PENDENTE':'PUBLICO';
        if ((a.moderacao || 'PUBLICO')!==esperado) throw erroHttp(409,'Este comentário já foi processado.');
        const data = decidir ? {moderacao:body.decisao} : {moderacao:'PENDENTE',motivoDenuncia:body.motivo};
        if (tx) {
            const r = await tx.avaliacao.updateMany({where:{id,moderacao:esperado},data});
            if (!r.count) throw erroHttp(409,'Este comentário já foi processado.');
        } else Object.assign(a,data);
        if (decidir) await require('./seguranca-conta').evento(tx,a.idCliente,'COMENTARIO_'+body.decisao,
            {perfil:'CLIENTE',administradorId:ator.id,motivo:'AVALIACAO_'+id+'_'+a.motivoDenuncia});
        return {ok:true};
    };
    return db ? transacaoSegura(db,executar) : executar(null);
}
module.exports = {pagina,resumo,projetar,listar,alterar};
