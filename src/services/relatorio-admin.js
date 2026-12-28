'use strict';
const { pagina, periodo, opcao } = require('./ficha/filtros');

module.exports = async function relatorio(db,query) {
    const pag = pagina(query,['inicio','fim','ordem','status']);
    const dataHora = periodo(query);
    const ordem = opcao(query.ordem,['desc','asc']);
    const status = opcao(query.status,['TODAS','AGENDADO','EM_ANDAMENTO','FINALIZADO','CANCELADO']);
    const where = status==='TODAS' ? {dataHora} : {dataHora,status};
    const profissionais = status => db.perfilTarologo.count({where:{status,usuario:{ativo:true}}});
    const eventos = filtro => db.eventoSeguranca.count({where:{criadoEm:dataHora,...filtro}});
    const [aprovados,pendentes,candidaturas,denuncias,criticos,negados,grupos,acertos,itens] = await db.$transaction([
        profissionais('APROVADO'), profissionais('PENDENTE'),
        db.cadastroProfissional.count({where:{estado:'ENVIADO'}}),
        db.avaliacao.count({where:{moderacao:'PENDENTE'}}),
        eventos({gravidade:'CRITICO'}),eventos({resultado:'NEGADO'}),
        db.consulta.groupBy({by:['status'],where,_count:true}),
        db.atendimentoConsulta.aggregate({where:{consulta:where,estadoLiquidacao:'CONCLUIDA'},
            _sum:{tempoFaturavelMs:true,cobradoCentavos:true},_count:true}),
        db.consulta.findMany({where,...pag,orderBy:[{dataHora:ordem},{id:ordem}],
            select:{dataHora:true,duracaoMinutos:true,status:true}})
    ]);
    return {disponivel:true,aprovados,pendentes,candidaturas,denuncias,criticos,negados,
        situacoes:Object.fromEntries(grupos.map(g=>[g.status,g._count])),
        total:grupos.reduce((n,g)=>n+g._count,0),acertos:acertos._count,...acertos._sum,itens};
};
