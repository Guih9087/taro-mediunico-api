'use strict';
const { consultas, detalhar, escolher } = require('./consultas');
const { pagina, periodo, opcao } = require('./filtros');
const operacoes = ['CREDITO_DEMO', 'CREDITO_PAGAMENTO', 'DEBITO_CONSULTA', 'ESTORNO_CONSULTA'];

async function financeiro({ tx, id, origem, query }) {
    const janela = pagina(query, ['tipo','inicio','fim']);
    const tipo = opcao(query.tipo, [null, ...operacoes]);
    const where = { idUsuario: id, criadoEm: periodo(query), ...(tipo && { tipo }) };
    const conta = await tx.usuario.findUnique({ where: { id }, select: { saldoCentavos: true } });
    const totais = await tx.movimentoCarteira.groupBy({ by: ['tipo'], where, _sum: { valorCentavos: true }, _count: true });
    const total = totais.reduce((s,t) => s + t._count, 0);
    const valores = Object.fromEntries(totais.map(t => [t.tipo, t._sum.valorCentavos]));
    const dados = await tx.movimentoCarteira.findMany({ where, ...janela, orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }],
        select: { id: true, criadoEm: true, tipo: true, idConsulta: true, valorCentavos: true } });
    const pendente = await tx.atendimentoConsulta.aggregate({ where: { consulta: { idCliente: id }, estadoLiquidacao: 'PENDENTE' },
        _sum: { cobradoCentavos: true, estornoCentavos: true }, _count: true });
    const saldoCentavos = origem.tipo === 'CLIENTE' ? conta.saldoCentavos : null;
    return { dados: dados.map(m => ({ id: m.id, tipo: m.tipo, data: m.criadoEm, consulta: m.idConsulta, centavos: m.valorCentavos })),
        total, mais: janela.skip + janela.take < total, valores, saldoCentavos,
        gastoCentavos: !tipo && valores.DEBITO_CONSULTA != null ? -valores.DEBITO_CONSULTA - (valores.ESTORNO_CONSULTA ?? 0) : null,
        pendentes: pendente._count, cobrancaPendenteCentavos: pendente._sum.cobradoCentavos,
        estornoPendenteCentavos: pendente._sum.estornoCentavos };
}
async function avaliacoes({ tx, id, origem, query }) {
    const janela = pagina(query, ['papel']), papel = escolher(query, origem);
    const where = papel === 'CLIENTE' ? { idCliente: id } : { idTarologo: id };
    const grupos = await tx.avaliacao.groupBy({ where, by: ['nota'], _count: true });
    const total = grupos.reduce((s,g) => s + g._count, 0);
    const dados = await tx.avaliacao.findMany({ where, ...janela, orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }],
        select: { criadoEm: true, nota: true, comentario: true, idConsulta: true } });
    return { papel, total, mais: janela.skip + janela.take < total,
        media: total ? grupos.reduce((s,g) => s + g.nota * g._count, 0) / total : null,
        distribuicao: [1,2,3,4,5].map(i => grupos.find(g => g.nota === i)?._count ?? 0),
        dados: dados.map(a => ({ nota: a.nota, comentario: a.comentario, data: a.criadoEm, consulta: a.idConsulta })) };
}
module.exports = { financeiro, avaliacoes, consultas, detalhar };
