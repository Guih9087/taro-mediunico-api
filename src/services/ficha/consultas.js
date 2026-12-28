'use strict';
const { Prisma } = require('@prisma/client');
const { idPositivo, erroHttp, apenasCampos } = require('../../utils/validacao');
const { obterSistema } = require('../mesa-astral/biblioteca');
const { identidade } = require('./conta');
const { pagina, periodo, opcao } = require('./filtros');
const sql = Prisma.sql;
const estados = ['AGENDADO','EM_ANDAMENTO','FINALIZADO','CANCELADO'];
const numero = v => v == null ? null : Number(v);

// Uma linha por consulta. O par (idConsulta, tipo) é único no livro de movimentos.
// Sem liquidação, apenas encerramentos com movimento comprovado têm valor final.
function base(id, papel, datas, status, consulta) {
    const filtros = [papel === 'CLIENTE' ? sql`c.idCliente = ${id}` : sql`c.idTarologo = ${id}`];
    if (datas.gte) filtros.push(sql`c.dataHora >= ${datas.gte}`);
    if (datas.lt) filtros.push(sql`c.dataHora < ${datas.lt}`);
    if (status) filtros.push(sql`c.status = ${status}`);
    if (consulta) filtros.push(sql`c.id = ${consulta}`);
    return sql`SELECT c.id, c.status, c.dataHora, c.idCliente, c.idTarologo, c.duracaoMinutos,
        c.valorMinutoCentavosAplicado AS tarifa, c.valorCentavos AS previsto, a.tempoFaturavelMs AS tempo,
        a.estadoLiquidacao AS liquidacao, a.motivoEncerramento AS motivo, a.iniciadoEm, a.encerradoEm,
        d.valorCentavos AS debito,
        CASE WHEN a.estadoLiquidacao = 'CONCLUIDA' THEN a.cobradoCentavos
             WHEN a.idConsulta IS NULL AND (c.status = 'FINALIZADO' OR (c.status = 'CANCELADO' AND r.id IS NOT NULL))
             THEN -d.valorCentavos - COALESCE(r.valorCentavos, 0) END AS cobrado,
        CASE WHEN a.estadoLiquidacao = 'CONCLUIDA' THEN a.estornoCentavos ELSE r.valorCentavos END AS estorno
        FROM Consulta c LEFT JOIN AtendimentoConsulta a ON a.idConsulta = c.id
        LEFT JOIN MovimentoCarteira d ON d.idConsulta = c.id AND d.tipo = 'DEBITO_CONSULTA' AND d.idUsuario = c.idCliente
        LEFT JOIN MovimentoCarteira r ON r.idConsulta = c.id AND r.tipo = 'ESTORNO_CONSULTA' AND r.idUsuario = c.idCliente
        WHERE ${Prisma.join(filtros, ' AND ')}`;
}
function linha(r, papel) {
    return { id: Number(r.id), papel, dataHora: r.dataHora, status: r.status, participanteId: Number(papel === 'CLIENTE' ? r.idTarologo : r.idCliente),
        duracaoMinutos: Number(r.duracaoMinutos), tarifaCentavos: numero(r.tarifa), previstoCentavos: numero(r.previsto),
        tempoMs: numero(r.tempo), cobradoCentavos: numero(r.cobrado), estornoCentavos: numero(r.estorno),
        liquidacao: r.liquidacao, debitoCentavos: numero(r.debito), motivo: r.motivo, iniciadoEm: r.iniciadoEm, encerradoEm: r.encerradoEm };
}
function escolher(query, origem) {
    const papeis = [];
    if (origem.tipo === 'CLIENTE') papeis.push('CLIENTE');
    if (origem.perfilTarologo) papeis.push('TAROLOGO');
    return opcao(query.papel, papeis);
}
async function participantes(tx, dados, papel) {
    if (!dados.length) return;
    const contas = await tx.usuario.findMany({ where: { id: { in: [...new Set(dados.map(c => c.participanteId))] },
        tipo: { in: ['CLIENTE','TAROLOGO'] } }, select: { id: true, nome: true, tipo: true,
        perfilTarologo: { select: { status: true } },
        cadastroProfissional: { select: { estado: true, nomeProfissional: true } } } });
    const nomes = new Map(contas.map(u => [u.id, papel === 'CLIENTE' ? identidade(u).nomeProfissional : u.nome]));
    for (const c of dados) c.participante = nomes.get(c.participanteId) || null;
}
async function consultas({ tx, id, origem, query }) {
    const { skip, take } = pagina(query, ['inicio','fim','status','papel','ordem']);
    const papel = escolher(query, origem);
    const fonte = base(id, papel, periodo(query), opcao(query.status, [null, ...estados]));
    const ordem = opcao(query.ordem, ['desc','asc']) === 'desc' ? sql`DESC` : sql`ASC`;
    const grupos = await tx.$queryRaw`SELECT status, COUNT(*) AS n, SUM(tempo) AS tempo, SUM(cobrado) AS valor,
        SUM(estorno) AS estorno, COUNT(cobrado) AS cobrancas FROM (${fonte}) t GROUP BY status`;
    const soma = campo => grupos.some(g => g[campo] !== null) ? grupos.reduce((s,g) => s + Number(g[campo]), 0) : null;
    const registros = await tx.$queryRaw`${fonte} ORDER BY c.dataHora ${ordem}, c.id ${ordem} LIMIT ${take} OFFSET ${skip}`;
    const total = soma('n') ?? 0, cobrancas = soma('cobrancas'), cobradoCentavos = soma('valor');
    const dados = registros.map(r => linha(r, papel));
    await participantes(tx, dados, papel);
    return { papel, total, mais: skip + take < total, dados,
        porSituacao: Object.fromEntries(estados.map(s => [s, Number(grupos.find(g => g.status === s)?.n ?? 0)])),
        tempoMs: soma('tempo'), cobradoCentavos, estornoCentavos: soma('estorno'),
        mediaCentavos: cobrancas ? Math.round(cobradoCentavos / cobrancas) : null };
}
async function detalhar({ tx, id, origem, query, params, auditoria }) {
    apenasCampos(query, ['papel','pagina','limite']);
    const papel = escolher(query, origem), consulta = auditoria.consulta = idPositivo(params.consulta);
    const [r] = await tx.$queryRaw(base(id, papel, {}, null, consulta));
    if (!r) throw erroHttp(404, 'Consulta indisponível.');
    const { skip, take } = pagina(query, ['papel']);
    const tiragens = await tx.tiragemAstral.findMany({ where: { idConsulta: consulta },
        select: { sistemaId: true, metodoId: true, criadaEm: true }, orderBy: [{ criadaEm: 'desc' }, { id: 'desc' }], skip, take: take + 1 });
    const item = linha(r, papel);
    await participantes(tx, [item], papel);
    return { ...item, mais: tiragens.length > take, tiragens: tiragens.slice(0,take).map(t => {
        const s = obterSistema(t.sistemaId);
        return { data: t.criadaEm, baralho: s?.nome ?? t.sistemaId, metodo: s?.metodos.find(m => m.id === t.metodoId)?.nome ?? t.metodoId };
    }) };
}
async function indicadoresProfissionais(db,id) {
    if (!db) {
        const finalizadas = require('../../controllers/consultas.controller').consultas
            .filter(c=>c.idTarologo===id && c.status==='FINALIZADO').length;
        return {finalizadas,medidas:0,tempoMs:null,faturavelMs:null,cobradoCentavos:null,cobrancas:0};
    }
    const fonte=base(id,'TAROLOGO',{},'FINALIZADO');
    const [r]=await db.$queryRaw`SELECT COUNT(*) AS finalizadas, COUNT(tempo) AS medidas,
        SUM(TIMESTAMPDIFF(MICROSECOND,iniciadoEm,encerradoEm) DIV 1000) AS tempoMs,
        SUM(tempo) AS faturavelMs, SUM(cobrado) AS cobradoCentavos, COUNT(cobrado) AS cobrancas
        FROM (${fonte}) t`;
    return Object.fromEntries(Object.entries(r).map(([k,v])=>[k,numero(v)]));
}
module.exports = { consultas, detalhar, escolher, indicadoresProfissionais };
