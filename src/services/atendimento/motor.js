'use strict';
const { randomUUID } = require('node:crypto');
const { INT_MAX, DATA_MIN, DATA_MAX } = require('../../utils/limites');
const { dadosAgendamento } = require('../../utils/agendamento');
const { calcularLiquidacao } = require('./liquidacao');
const { validarCheckpoint } = require('./checkpoint');

const POLITICA = Object.freeze({ versao: 'TEMPO_V1', reconexaoMs: 60000, ausenciaMs: 300000,
    validadePresencaMs: 15000, maximoSessoesPorParticipante: 4 });
const TERMINAL = 'ENCERRADO';
function exigir(condicao, mensagem) { if (!condicao) throw new Error(mensagem); }
function inteiro(n, min, max) { return Number.isSafeInteger(n) && n >= min && n <= max; }
function campos(objeto, permitidos) {
    exigir(objeto && typeof objeto === 'object' && !Array.isArray(objeto) &&
        Object.keys(objeto).every(k => permitidos.includes(k)), 'Comando inválido.');
}
function congelar(objeto) {
    if (objeto && typeof objeto === 'object') { Object.values(objeto).forEach(congelar); Object.freeze(objeto); }
    return objeto;
}

/** Motor síncrono, sem IO ou timers. O chamador autentica/revalida o ator antes de cada comando.
 * Sessões são handles INTERNOS do adaptador; não substituem JWT. Nenhum tempo/valor do navegador é aceito.
 * Ao integrar persistência, serializar todos os comandos da mesma consulta em transação/versionamento.
 */
function criarMotorAtendimento({ consulta, debitoOriginalCentavos, agora = Date.now, criarSessao = randomUUID,
    checkpoint = null, reinicio = false }) {
    const c = structuredClone(consulta);
    exigir(c && [c.id, c.idCliente, c.idTarologo].every(id => inteiro(id, 1, INT_MAX)), 'Consulta inválida.');
    exigir(checkpoint ? ['AGENDADO', 'EM_ANDAMENTO', 'FINALIZADO', 'CANCELADO'].includes(c.status) : c.status === 'AGENDADO',
        'Motor novo exige consulta agendada; retomada persistente requer recuperação própria.');
    const contrato = dadosAgendamento({ idTarologo: c.idTarologo, duracaoMinutos: c.duracaoMinutos,
        dataHora: c.dataHora instanceof Date ? c.dataHora.toISOString() : c.dataHora }, { exigirFuturo: false });
    const inicio = contrato.inicio.getTime(), fim = contrato.fim.getTime();
    calcularLiquidacao({ tarifaMinutoCentavos: c.valorMinutoCentavosAplicado, duracaoMinutos: c.duracaoMinutos,
        debitoOriginalCentavos, tempoFaturavelMs: 0 });
    exigir(c.valorCentavos === debitoOriginalCentavos && new Date(c.fimPrevisto).getTime() === fim, 'Contrato inconsistente.');
    const sessoes = new Map(), usados = new Set(), eventos = [], intervalos = [];
    let estado = 'AGUARDANDO', revisao = 0, ultimoAgora = null, iniciadoEm = null, pausaDesde = null;
    let aberto = null, tempoFaturavelMs = 0, encerramento = null;

    function lerRelogio() {
        const t = agora();
        exigir(inteiro(t, DATA_MIN, DATA_MAX) && (ultimoAgora === null || t >= ultimoAgora), 'Relógio do servidor inválido ou regressivo.');
        ultimoAgora = t; return t;
    }
    function evento(tipo, em, dados = {}) { eventos.push({ sequencia: ++revisao, tipo, em, ...dados }); }
    function papel(ator) {
        campos(ator, ['id', 'tipo']);
        exigir((ator.tipo === 'CLIENTE' && ator.id === c.idCliente) ||
            (ator.tipo === 'TAROLOGO' && ator.id === c.idTarologo), 'Participante não autorizado.');
        return ator.tipo;
    }
    function confirmacao(tipo) {
        const presentes = [...sessoes.values()].filter(s => s.tipo === tipo && s.pronto);
        return presentes.length ? Math.max(...presentes.map(s => s.confirmadoEm)) : null;
    }
    function ambos() { return confirmacao('CLIENTE') !== null && confirmacao('TAROLOGO') !== null; }
    function acumular(ate) {
        if (!aberto) return;
        const cliente = confirmacao('CLIENTE'), tarologo = confirmacao('TAROLOGO');
        if (cliente === null || tarologo === null) return;
        // Não cobrar o intervalo ainda não confirmado dos dois lados, nem a validade futura da presença.
        const limite = Math.min(ate, cliente, tarologo, fim, aberto.cursor + c.duracaoMinutos * 60000 - tempoFaturavelMs);
        if (limite > aberto.cursor) { tempoFaturavelMs += limite - aberto.cursor; aberto.cursor = limite; }
    }
    function fecharIntervalo(motivo) {
        if (!aberto) return;
        if (aberto.cursor > aberto.inicio) intervalos.push({ inicioEm: aberto.inicio, fimEm: aberto.cursor, motivo });
        aberto = null;
    }
    function encerrar(motivo, em) {
        if (encerramento) return;
        fecharIntervalo(motivo); estado = TERMINAL; pausaDesde = null;
        const financeiro = calcularLiquidacao({ tarifaMinutoCentavos: c.valorMinutoCentavosAplicado,
            duracaoMinutos: c.duracaoMinutos, debitoOriginalCentavos, tempoFaturavelMs });
        encerramento = congelar({ idConsulta: c.id, politica: POLITICA.versao, motivo, encerradoEm: em,
            chaveEstorno: `consulta:${c.id}:estorno`, estadoLiquidacao: 'PENDENTE', ...financeiro });
        sessoes.clear(); evento('ENCERRADO', em, { motivo, ...financeiro });
    }
    function reconciliar(em) {
        if (encerramento || iniciadoEm === null) return;
        if (ambos() && estado === 'PAUSADO') {
            estado = 'EM_ATENDIMENTO'; pausaDesde = null; aberto = { inicio: em, cursor: em }; evento('RETOMADO', em);
        } else if (!ambos() && estado === 'EM_ATENDIMENTO') {
            fecharIntervalo('PERDA_PRESENCA'); estado = 'PAUSADO'; pausaDesde = em; evento('PAUSADO', em);
        }
    }
    function motivoAusencia() {
        const cliente = confirmacao('CLIENTE') !== null, tarologo = confirmacao('TAROLOGO') !== null;
        return !cliente && !tarologo ? 'AUSENCIA_AMBOS' : !tarologo ? 'AUSENCIA_TAROLOGO' : !cliente ? 'AUSENCIA_CLIENTE' : 'NAO_INICIADO';
    }
    function processar(ate, adiarFim = false) {
        while (!encerramento) {
            const expiracao = sessoes.size ? Math.min(...[...sessoes.values()].map(s => s.confirmadoEm + POLITICA.validadePresencaMs)) : Infinity;
            const ausencia = iniciadoEm === null ? inicio + POLITICA.ausenciaMs : Infinity;
            const interrupcao = pausaDesde === null ? Infinity : pausaDesde + POLITICA.reconexaoMs;
            const proximo = Math.min(expiracao, ausencia, interrupcao, fim);
            if (proximo > ate || adiarFim && proximo === fim && proximo === ate && proximo < Math.min(expiracao, ausencia, interrupcao)) break;
            acumular(proximo);
            if (tempoFaturavelMs === c.duracaoMinutos * 60000) { encerrar('DURACAO_CONTRATADA', aberto.cursor); break; }
            // Empates no limite do contrato nunca estendem o horário reservado.
            if (proximo === fim) { encerrar('FIM_PREVISTO', fim); break; }
            if (proximo === ausencia) { encerrar(motivoAusencia(), ausencia); break; }
            if (proximo === interrupcao) { encerrar('INTERRUPCAO_PROLONGADA', interrupcao); break; }
            for (const [id, s] of sessoes) if (s.confirmadoEm + POLITICA.validadePresencaMs <= proximo) {
                sessoes.delete(id); evento('PRESENCA_EXPIRADA', proximo, { papel: s.tipo });
            }
            reconciliar(proximo);
        }
        if (!encerramento) {
            acumular(ate);
            if (tempoFaturavelMs === c.duracaoMinutos * 60000) encerrar('DURACAO_CONTRATADA', aberto.cursor);
        }
    }
    function snapshot() {
        return congelar(structuredClone({ idConsulta: c.id, politica: POLITICA, estado, revisao, iniciadoEm,
            pausaDesde, ultimoProcessadoEm: ultimoAgora, tempoFaturavelMs, encerramento, intervalos, eventos,
            intervaloAberto: aberto, presencas: [...sessoes.values()].map(({ id, tipo, pronto, confirmadoEm, sequencia }) =>
                ({ id, tipo, pronto, confirmadoEm, sequencia })) }));
    }
    function sessao(ator, comando) {
        const tipo = papel(ator);
        const s = sessoes.get(comando.sessaoId);
        exigir(s && s.tipo === tipo && s.idUsuario === ator.id && inteiro(comando.sequencia, 1, Number.MAX_SAFE_INTEGER) &&
            comando.sequencia > s.sequencia, 'Sessão ausente, expirada ou evento atrasado.');
        return s;
    }
    function versao(comando, terminal = false) {
        campos(comando, ['revisao']);
        exigir(inteiro(comando.revisao, 0, Number.MAX_SAFE_INTEGER) && (terminal || comando.revisao === revisao), 'Revisão desatualizada.');
    }
    function confirmarLote(confirmacoes, prontidao) {
        exigir(Array.isArray(confirmacoes) && confirmacoes.length > 0 && confirmacoes.length <= 8, 'Confirmações inválidas.');
        const ids = new Set();
        for (const { ator, comando } of confirmacoes) {
            campos(comando, ['sessaoId', 'sequencia', ...(prontidao ? ['pronto'] : [])]);
            if (prontidao) exigir(typeof comando.pronto === 'boolean', 'Prontidão inválida.');
            sessao(ator, comando);
            exigir(!ids.has(comando.sessaoId), 'Sessão repetida no lote.'); ids.add(comando.sessaoId);
        }
        const t = lerRelogio(); processar(t, true);
        exigir(!encerramento, 'Atendimento encerrado.');
        const validadas = confirmacoes.map(({ ator, comando }) => ({ s: sessao(ator, comando), comando }));
        acumular(t);
        for (const { s, comando } of validadas) {
            s.sequencia = comando.sequencia; s.confirmadoEm = t;
            if (prontidao) s.pronto = comando.pronto;
            evento(prontidao ? 'PRONTIDAO' : 'PRESENCA_CONFIRMADA', t, { papel: s.tipo, pronto: s.pronto });
        }
        // Confirmação de saída de prontidão não autoriza retroagir a contagem.
        acumular(t); reconciliar(t); processar(t); return snapshot();
    }
    if (checkpoint) {
        const s = validarCheckpoint(checkpoint, c, debitoOriginalCentavos, POLITICA);
        ({ estado, revisao, iniciadoEm, pausaDesde, tempoFaturavelMs, encerramento } = s);
        ultimoAgora = s.ultimoProcessadoEm; aberto = s.intervaloAberto;
        eventos.push(...s.eventos); intervalos.push(...s.intervalos);
        for (const p of s.presencas) {
            usados.add(p.id); sessoes.set(p.id, { ...p, idUsuario: p.tipo === 'CLIENTE' ? c.idCliente : c.idTarologo });
        }
        if (reinicio && !encerramento) {
            // Não acumular até o novo relógio: só conservar o cursor já confirmado e persistido.
            sessoes.clear();
            if (estado === 'EM_ATENDIMENTO') {
                fecharIntervalo('RECUPERADO_REINICIO'); estado = 'PAUSADO'; pausaDesde = ultimoAgora;
            }
            evento('RECUPERADO_REINICIO', ultimoAgora);
        }
        if (encerramento) congelar(encerramento);
    }
    if (checkpoint) {
        // O comando seguinte define a ordem no limite exato (checkpoint bilateral antes do corte).
        // Hidratar não pode consumir um prazo antes desse comando, mas já recusa relógio regressivo.
        const t = agora();
        exigir(inteiro(t, DATA_MIN, DATA_MAX) && t >= ultimoAgora, 'Relógio do servidor inválido ou regressivo.');
    } else processar(lerRelogio());
    return Object.freeze({
        snapshot,
        abrirSessao(ator) {
            const tipo = papel(ator), t = lerRelogio(); processar(t);
            exigir(!encerramento, 'Atendimento encerrado.');
            exigir([...sessoes.values()].filter(s => s.tipo === tipo).length < POLITICA.maximoSessoesPorParticipante, 'Limite de sessões atingido.');
            const id = criarSessao();
            exigir(typeof id === 'string' && id.length > 0 && id.length <= 191 && !usados.has(id), 'Identificador de sessão inválido.');
            usados.add(id); sessoes.set(id, { id, tipo, idUsuario: ator.id, pronto: false, confirmadoEm: t, sequencia: 0 });
            evento('ENTRADA', t, { papel: tipo }); return congelar({ sessaoId: id, revisao });
        },
        confirmarProntidao(ator, comando) { return confirmarLote([{ ator, comando }], true); },
        confirmarPresenca(ator, comando) { return confirmarLote([{ ator, comando }], false); },
        // Apenas para checkpoints bilaterais obtidos pelo adaptador servidor. Não expor um lote de atores no socket/HTTP.
        confirmarPresencas(confirmacoes) { return confirmarLote(confirmacoes, false); },
        sair(ator, comando) {
            campos(comando, ['sessaoId', 'sequencia']); sessao(ator, comando);
            const t = lerRelogio(); processar(t);
            if (encerramento) return snapshot();
            const s = sessao(ator, comando);
            acumular(t); sessoes.delete(s.id); evento('SAIDA', t, { papel: s.tipo }); reconciliar(t); return snapshot();
        },
        iniciar(ator, comando) {
            exigir(papel(ator) === 'TAROLOGO', 'Somente o tarólogo pode iniciar.'); versao(comando);
            const t = lerRelogio(); processar(t);
            exigir(!encerramento && iniciadoEm === null && t >= inicio && ambos(), 'Início exige horário e prontidão dos dois participantes.');
            iniciadoEm = t; estado = 'EM_ATENDIMENTO'; aberto = { inicio: t, cursor: t }; evento('INICIADO', t); return snapshot();
        },
        finalizar(ator, comando) {
            exigir(papel(ator) === 'TAROLOGO', 'Somente o tarólogo pode finalizar.');
            versao(comando, Boolean(encerramento));
            if (encerramento) return snapshot();
            const t = lerRelogio(); processar(t);
            if (!encerramento) {
                exigir(iniciadoEm !== null, 'Atendimento ainda não iniciado.'); encerrar('FINALIZACAO_TAROLOGO', t);
            }
            return snapshot();
        },
        cancelar(ator, comando) {
            papel(ator); versao(comando, Boolean(encerramento));
            if (encerramento) return snapshot();
            const t = lerRelogio(); processar(t);
            if (!encerramento) {
                exigir(iniciadoEm === null, 'Cancelamento disponível somente antes do início.');
                encerrar('CANCELAMENTO', t);
            }
            return snapshot();
        },
        atualizar() { processar(lerRelogio()); return snapshot(); }
    });
}

module.exports = { criarMotorAtendimento, POLITICA };
