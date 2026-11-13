'use strict';
const { createHash } = require('node:crypto');
const { POLITICA } = require('./motor');
const { validarCheckpoint } = require('./checkpoint');
const hash = s => createHash('sha256').update(s).digest('hex');
const ms = d => d === null ? null : new Date(d).getTime();
const data = t => t === null ? null : new Date(t);
function seguro(n) {
    const v = Number(n);
    if (!Number.isSafeInteger(v) || v < 0) throw new Error('Sequência persistida inválida.');
    return v;
}
function validarContrato(c, debito, r = null) {
    if (!c || !debito || debito.idConsulta !== c.id || debito.idUsuario !== c.idCliente ||
        debito.tipo !== 'DEBITO_CONSULTA' || debito.valorCentavos !== -c.valorCentavos ||
        debito.chaveIdempotencia !== `consulta:${c.id}:debito`) throw new Error('Débito original inconsistente.');
    if (r && (r.idConsulta !== c.id || r.politicaVersao !== POLITICA.versao ||
        ms(r.inicioPrevisto) !== ms(c.dataHora) || ms(r.fimPrevisto) !== ms(c.fimPrevisto) ||
        r.duracaoContratadaMs !== c.duracaoMinutos * 60000 || r.tarifaMinutoCentavos !== c.valorMinutoCentavosAplicado ||
        r.debitoOriginalCentavos !== c.valorCentavos)) throw new Error('Contrato persistido inconsistente.');
}
function paraCheckpoint(r, c, debito) {
    validarContrato(c, debito, r);
    const terminal = r.estado === 'ENCERRADO';
    if ((r.intervaloInicioEm === null) !== (r.confirmadoAteEm === null) ||
        (!terminal && (r.estadoLiquidacao !== 'AGUARDANDO' || r.encerradoEm !== null || r.motivoEncerramento !== null ||
            r.cobradoCentavos !== null || r.estornoCentavos !== null || r.liquidadoEm !== null || r.idMovimentoEstorno !== null)) ||
        (terminal && (!['PENDENTE', 'CONCLUIDA'].includes(r.estadoLiquidacao) ||
            (r.estadoLiquidacao === 'PENDENTE' ? r.liquidadoEm !== null || r.idMovimentoEstorno !== null :
                !r.liquidadoEm || ms(r.liquidadoEm) < ms(r.encerradoEm))))) throw new Error('Estado de liquidação inconsistente.');
    const presencas = r.presencas.filter(p => p.revogadaEm === null);
    if (presencas.some(p => p.geracaoProcesso !== r.geracaoProcesso ||
        p.idUsuario !== (p.papel === 'CLIENTE' ? c.idCliente : c.idTarologo) ||
        ms(p.expiraEm) !== ms(p.confirmadoEm) + POLITICA.validadePresencaMs)) throw new Error('Presença persistida inconsistente.');
    const s = { idConsulta: c.id, politica: POLITICA, estado: r.estado, revisao: seguro(r.revisao),
        iniciadoEm: ms(r.iniciadoEm), pausaDesde: ms(r.pausaDesde), ultimoProcessadoEm: ms(r.ultimoProcessadoEm),
        tempoFaturavelMs: r.tempoFaturavelMs,
        intervaloAberto: r.intervaloInicioEm === null ? null : { inicio: ms(r.intervaloInicioEm), cursor: ms(r.confirmadoAteEm) },
        intervalos: r.intervalos.map((i, n) => {
            if (i.ordem !== n + 1) throw new Error('Intervalos sem ordem contínua.');
            return { inicioEm: ms(i.inicioEm), fimEm: ms(i.fimEm), motivo: i.motivo };
        }),
        presencas: presencas.map(p => ({ id: p.id, tipo: p.papel, pronto: p.pronto, confirmadoEm: ms(p.confirmadoEm), sequencia: seguro(p.sequencia) })),
        eventos: r.eventos.map(e => {
            if (e.chaveEvento !== hash(`${c.id}:${e.sequencia}:${POLITICA.versao}`)) throw new Error('Chave de evento inconsistente.');
            return { ...e.dados, tipo: e.tipo, em: ms(e.ocorridoEm), sequencia: seguro(e.sequencia) };
        }),
        encerramento: r.estado === 'ENCERRADO' ? { idConsulta: c.id, politica: r.politicaVersao,
            motivo: r.motivoEncerramento, encerradoEm: ms(r.encerradoEm), chaveEstorno: `consulta:${c.id}:estorno`,
            estadoLiquidacao: 'PENDENTE', tempoFaturavelMs: r.tempoFaturavelMs, debitoOriginalCentavos: r.debitoOriginalCentavos,
            cobradoCentavos: r.cobradoCentavos, estornoCentavos: r.estornoCentavos } : null };
    const confirmado = s.eventos.filter(e => e.tipo === 'LIQUIDACAO_CONCLUIDA');
    if (r.estadoLiquidacao === 'CONCLUIDA' ? confirmado.length !== 1 || confirmado[0].sequencia !== s.revisao ||
        confirmado[0].em !== ms(r.liquidadoEm) || confirmado[0].cobradoCentavos !== r.cobradoCentavos ||
        confirmado[0].estornoCentavos !== r.estornoCentavos : confirmado.length !== 0) throw new Error('Evento de liquidação inconsistente.');
    return validarCheckpoint(s, c, -debito.valorCentavos, POLITICA);
}
function cabecalho(c, s, geracaoProcesso) {
    const r = s.encerramento;
    return { politicaVersao: POLITICA.versao, geracaoProcesso, estado: s.estado, revisao: BigInt(s.revisao),
        inicioPrevisto: new Date(c.dataHora), fimPrevisto: new Date(c.fimPrevisto),
        duracaoContratadaMs: c.duracaoMinutos * 60000, tarifaMinutoCentavos: c.valorMinutoCentavosAplicado,
        debitoOriginalCentavos: c.valorCentavos, iniciadoEm: data(s.iniciadoEm), pausaDesde: data(s.pausaDesde),
        intervaloInicioEm: data(s.intervaloAberto?.inicio ?? null), confirmadoAteEm: data(s.intervaloAberto?.cursor ?? null),
        ultimoProcessadoEm: data(s.ultimoProcessadoEm), tempoFaturavelMs: s.tempoFaturavelMs,
        encerradoEm: data(r?.encerradoEm ?? null), motivoEncerramento: r?.motivo ?? null,
        estadoLiquidacao: r ? 'PENDENTE' : 'AGUARDANDO', cobradoCentavos: r?.cobradoCentavos ?? null,
        estornoCentavos: r?.estornoCentavos ?? null };
}
async function salvar(tx, c, anterior, s, geracaoProcesso, ator = null) {
    const corpo = cabecalho(c, s, geracaoProcesso);
    if (anterior) {
        if (anterior.estadoLiquidacao === 'CONCLUIDA') throw new Error('Liquidação já concluída.');
        const alterado = await tx.atendimentoConsulta.updateMany({ where: { idConsulta: c.id, revisao: anterior.revisao,
            estadoLiquidacao: anterior.estadoLiquidacao }, data: corpo });
        if (alterado.count !== 1) throw new Error('Conflito de revisão do atendimento.');
    } else await tx.atendimentoConsulta.create({ data: { idConsulta: c.id, ...corpo } });
    const antigas = anterior?.presencas || [], vivas = new Set(s.presencas.map(p => p.id));
    for (const p of antigas) if (p.revogadaEm === null && !vivas.has(p.id)) {
        await tx.presencaAtendimento.update({ where: { id: p.id }, data: { pronto: false, revogadaEm: new Date(s.ultimoProcessadoEm) } });
    }
    for (const p of s.presencas) {
        const dados = { idConsulta: c.id, idUsuario: p.tipo === 'CLIENTE' ? c.idCliente : c.idTarologo, papel: p.tipo,
            geracaoProcesso, pronto: p.pronto, sequencia: BigInt(p.sequencia), confirmadoEm: new Date(p.confirmadoEm),
            expiraEm: new Date(p.confirmadoEm + POLITICA.validadePresencaMs), revogadaEm: null };
        const antiga = antigas.find(a => a.id === p.id);
        if (antiga && antiga.revogadaEm !== null) throw new Error('Sessão revogada não pode ser reutilizada.');
        if (antiga) await tx.presencaAtendimento.update({ where: { id: p.id }, data: dados });
        else await tx.presencaAtendimento.create({ data: { id: p.id, ...dados } });
    }
    for (let i = anterior?.intervalos.length || 0; i < s.intervalos.length; i++) {
        const intervalo = s.intervalos[i];
        await tx.intervaloAtendimento.create({ data: { idConsulta: c.id, ordem: i + 1,
            inicioEm: new Date(intervalo.inicioEm), fimEm: new Date(intervalo.fimEm), motivo: intervalo.motivo } });
    }
    for (const e of s.eventos.slice(anterior?.eventos.length || 0)) await gravarEvento(tx, c.id, e,
        e.papel ? (e.papel === 'CLIENTE' ? c.idCliente : c.idTarologo) : ator?.id ?? null);
}
async function gravarEvento(tx, idConsulta, e, idAtor = null) {
    const { tipo, em, sequencia, ...dados } = e;
    await tx.eventoAtendimento.create({ data: { idConsulta, sequencia: BigInt(sequencia),
        chaveEvento: hash(`${idConsulta}:${sequencia}:${POLITICA.versao}`), tipo, ocorridoEm: new Date(em), idAtor, dados } });
}
function publico(r) {
    return { idConsulta: r.idConsulta, politica: r.politicaVersao, estado: r.estado, revisao: seguro(r.revisao),
        iniciadoEm: r.iniciadoEm, tempoFaturavelMs: r.tempoFaturavelMs, motivo: r.motivoEncerramento,
        encerradoEm: r.encerradoEm, estadoLiquidacao: r.estadoLiquidacao,
        cobradoCentavos: r.cobradoCentavos, estornoCentavos: r.estornoCentavos, liquidadoEm: r.liquidadoEm };
}
module.exports = { hash, validarContrato, paraCheckpoint, salvar, cabecalho, gravarEvento, publico };
