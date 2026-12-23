'use strict';
const { calcularLiquidacao } = require('./liquidacao');
const { DATA_MIN, DATA_MAX } = require('../../utils/limites');

// Validação de dados vindos do repositório. Nunca aceitar checkpoints no HTTP/socket.
function validarCheckpoint(s, c, debito, politica) {
    const falha = () => { throw new Error('Checkpoint de atendimento inconsistente.'); };
    const inteiro = (v, min = 0) => Number.isSafeInteger(v) && v >= min;
    const data = v => Number.isSafeInteger(v) && v >= DATA_MIN && v <= s.ultimoProcessadoEm;
    const inicio = new Date(c.dataHora).getTime(), fim = new Date(c.fimPrevisto).getTime();
    if (!s || s.idConsulta !== c.id || JSON.stringify(s.politica) !== JSON.stringify(politica) ||
        !inteiro(s.revisao) || !Number.isSafeInteger(s.ultimoProcessadoEm) || s.ultimoProcessadoEm < DATA_MIN ||
        s.ultimoProcessadoEm > DATA_MAX || !inteiro(s.tempoFaturavelMs) ||
        !['AGUARDANDO', 'EM_ATENDIMENTO', 'PAUSADO', 'ENCERRADO'].includes(s.estado) ||
        !Array.isArray(s.intervalos) || !Array.isArray(s.eventos) || !Array.isArray(s.presencas)) falha();
    let soma = 0, anterior = inicio;
    for (const i of s.intervalos) {
        if (!data(i.inicioEm) || !data(i.fimEm) || i.inicioEm < anterior || i.fimEm <= i.inicioEm || i.fimEm > fim ||
            !['PERDA_PRESENCA', 'RECUPERADO_REINICIO', 'FINALIZACAO_TAROLOGO', 'DURACAO_CONTRATADA',
                'FIM_PREVISTO', 'INTERRUPCAO_PROLONGADA'].includes(i.motivo)) falha();
        soma += i.fimEm - i.inicioEm; anterior = i.fimEm;
    }
    if (s.intervaloAberto) {
        const i = s.intervaloAberto;
        if (s.estado !== 'EM_ATENDIMENTO' || !data(i.inicio) || !data(i.cursor) ||
            i.inicio < anterior || i.cursor < i.inicio || i.cursor > fim) falha();
        soma += i.cursor - i.inicio;
    } else if (s.estado === 'EM_ATENDIMENTO') falha();
    if (soma !== s.tempoFaturavelMs || (s.iniciadoEm === null && (soma || s.intervalos.length || s.intervaloAberto)) ||
        (s.iniciadoEm !== null && (!data(s.iniciadoEm) || s.iniciadoEm < inicio || s.iniciadoEm >= fim ||
            (s.intervalos[0]?.inicioEm ?? s.intervaloAberto?.inicio ?? s.iniciadoEm) < s.iniciadoEm))) falha();
    if ((s.estado === 'AGUARDANDO' && s.iniciadoEm !== null) ||
        (['EM_ATENDIMENTO', 'PAUSADO'].includes(s.estado) && s.iniciadoEm === null) ||
        (s.estado === 'PAUSADO' ? !data(s.pausaDesde) || s.pausaDesde < s.iniciadoEm || s.pausaDesde > fim : s.pausaDesde !== null)) falha();
    const ids = new Set();
    for (const p of s.presencas) {
        if (typeof p.id !== 'string' || !p.id || p.id.length > 191 || ids.has(p.id) ||
            !['CLIENTE', 'TAROLOGO'].includes(p.tipo) || typeof p.pronto !== 'boolean' ||
            !data(p.confirmadoEm) || !inteiro(p.sequencia) || p.confirmadoEm + politica.validadePresencaMs <= s.ultimoProcessadoEm) falha();
        ids.add(p.id);
    }
    for (const tipo of ['CLIENTE', 'TAROLOGO']) {
        const presentes = s.presencas.filter(p => p.tipo === tipo);
        if (presentes.length > politica.maximoSessoesPorParticipante ||
            (s.estado === 'EM_ATENDIMENTO' && !presentes.some(p => p.pronto))) falha();
        // A aba que confirmou o cursor pode ter saído ou retirado sua prontidão.
        // O testemunho já persistido continua válido; a presença atual governa
        // somente o próximo avanço. Nunca aceitar cursor sem prova dos dois papéis.
        const confirmacoes=s.eventos.filter(e=>['PRONTIDAO','PRESENCA_CONFIRMADA'].includes(e.tipo)&&e.papel===tipo&&e.pronto===true);
        if (s.intervaloAberto && s.intervaloAberto.cursor > s.intervaloAberto.inicio &&
            Math.max(...presentes.filter(p => p.pronto).map(p => p.confirmadoEm),...confirmacoes.map(e=>e.em)) < s.intervaloAberto.cursor) falha();
    }
    const tipos = ['ENTRADA', 'PRONTIDAO', 'PRESENCA_CONFIRMADA', 'PRESENCA_EXPIRADA', 'INICIADO', 'PAUSADO', 'RETOMADO',
        'SAIDA', 'ENCERRADO', 'RECUPERADO_REINICIO', 'LIQUIDACAO_CONCLUIDA'];
    if (s.eventos.length !== s.revisao) falha();
    s.eventos.forEach((e, i) => { if (e.sequencia !== i + 1 || !data(e.em) || !tipos.includes(e.tipo)) falha(); });
    const financeiro = calcularLiquidacao({ tarifaMinutoCentavos: c.valorMinutoCentavosAplicado, duracaoMinutos: c.duracaoMinutos,
        debitoOriginalCentavos: debito, tempoFaturavelMs: s.tempoFaturavelMs });
    if (s.estado === 'ENCERRADO') {
        const r = s.encerramento;
        if (!r || s.intervaloAberto || s.presencas.length || !data(r.encerradoEm) || r.encerradoEm > fim ||
            (s.intervalos.length > 0 && r.encerradoEm < anterior) ||
            (s.iniciadoEm !== null && r.encerradoEm < s.iniciadoEm) || r.idConsulta !== c.id ||
            r.politica !== politica.versao || r.estadoLiquidacao !== 'PENDENTE' || r.chaveEstorno !== `consulta:${c.id}:estorno` ||
            !['CANCELAMENTO', 'FINALIZACAO_TAROLOGO', 'DURACAO_CONTRATADA', 'FIM_PREVISTO', 'AUSENCIA_CLIENTE',
                'AUSENCIA_TAROLOGO', 'AUSENCIA_AMBOS', 'NAO_INICIADO', 'INTERRUPCAO_PROLONGADA'].includes(r.motivo) ||
            Object.entries(financeiro).some(([k, v]) => r[k] !== v)) falha();
        const fechamento = s.eventos.filter(e => e.tipo === 'ENCERRADO');
        if (fechamento.length !== 1 || fechamento[0].em !== r.encerradoEm || fechamento[0].motivo !== r.motivo ||
            Object.entries(financeiro).some(([k, v]) => fechamento[0][k] !== v)) falha();
    } else if (s.encerramento !== null || s.eventos.some(e => ['ENCERRADO', 'LIQUIDACAO_CONCLUIDA'].includes(e.tipo))) falha();
    return structuredClone(s);
}
module.exports = { validarCheckpoint };
