import { el, dinheiro } from './ui.mjs';

export function aceitarEstado(anterior, d, id) {
    if (!d || d.idConsulta !== id || !Number.isSafeInteger(d.revisao) || d.revisao < 0 ||
        !['AGUARDANDO', 'EM_ATENDIMENTO', 'PAUSADO', 'ENCERRADO'].includes(d.estado) ||
        !Number.isSafeInteger(d.tempoFaturavelMs) || d.tempoFaturavelMs < 0 ||
        !Number.isSafeInteger(d.tempoRestanteMs) || d.tempoRestanteMs < 0 ||
        !Number.isFinite(Date.parse(d.servidorEm)) || !Array.isArray(d.presencas) || d.presencas.length !== 2 ||
        !['CLIENTE', 'TAROLOGO'].every(tipo => d.presencas.some(p => p.tipo === tipo && typeof p.presente === 'boolean' && typeof p.pronto === 'boolean'))) return false;
    if (anterior && (d.revisao < anterior.revisao || Date.parse(d.servidorEm) < Date.parse(anterior.servidorEm) ||
        anterior.estado === 'ENCERRADO' && d.estado !== 'ENCERRADO' || anterior.estadoLiquidacao === 'CONCLUIDA' && d.estadoLiquidacao !== 'CONCLUIDA')) return false;
    return true;
}
export function tempoConfirmado(ms) {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
export function criarPainelTempo({ id, tipo, aoPronto }) {
    const raiz = el('section', { class: 'sala-tempo', hidden: true, 'aria-label': 'Tempo e proteção do atendimento' });
    let atual = null, conectado = false, ocupado = false, minhaProntidao = false;
    function renderizar() {
        if (!atual) return;
        const restaurarFoco = raiz.contains(document.activeElement) && document.activeElement.tagName === 'BUTTON';
        const d = atual, encerrado = d.estado === 'ENCERRADO';
        const pronto = el('button', { type: 'button', class: 'button button-small button-outline',
            disabled: !conectado || ocupado || encerrado, onClick: async () => {
                if (ocupado || !conectado) return;
                ocupado = true; renderizar();
                try { await aoPronto(!minhaProntidao); } finally { ocupado = false; renderizar(); }
            } }, minhaProntidao ? 'Pausar minha prontidão' : 'Estou pronto para a consulta');
        const nomes = { AGUARDANDO: 'Aguardando presença e início autorizado', EM_ATENDIMENTO: 'Atendimento ativo', PAUSADO: 'Atendimento pausado · intervalo sem cobrança', ENCERRADO: 'Contagem encerrada' };
        const financeiro = d.estadoLiquidacao === 'CONCLUIDA' && Number.isSafeInteger(d.cobradoCentavos) && Number.isSafeInteger(d.estornoCentavos)
            ? el('p', { class: 'sala-financeiro', role: 'status' }, `Liquidação confirmada · Cobrado: ${dinheiro(d.cobradoCentavos / 100)} · Estorno: ${dinheiro(d.estornoCentavos / 100)}`)
            : el('p', { class: 'field-hint', role: 'status' }, encerrado ? 'Liquidação pendente. Nenhum estorno foi confirmado ainda.' : 'Somente períodos confirmados pelo servidor são contabilizados. Reconexão: até 60 segundos, sem cobrança da pausa.');
        raiz.replaceChildren(el('p', { class: 'eyebrow' }, 'PROTEÇÃO DO ATENDIMENTO'),
            el('p', { role: 'status' }, nomes[d.estado]),
            el('div', { class: 'sala-presencas' }, d.presencas.map(p => el('span', {},
                `${p.tipo === 'CLIENTE' ? 'Cliente' : 'Tarólogo'}: ${!conectado && p.tipo === tipo ? 'conexão interrompida' : p.pronto ? 'pronto' : p.presente ? 'presente, aguardando prontidão' : 'ausente'}`))),
            el('div', { class: 'sala-relogios', 'aria-label': 'Tempo confirmado pelo servidor' },
                el('p', {}, el('strong', { 'data-tempo-confirmado': true }, tempoConfirmado(d.tempoFaturavelMs)), el('span', {}, 'confirmado')),
                el('p', {}, el('strong', { 'data-tempo-restante': true }, tempoConfirmado(d.tempoRestanteMs)), el('span', {}, 'restante até o limite'))),
            ...(encerrado ? [] : [pronto]), financeiro,
            ...(d.motivo ? [el('p', { class: 'field-hint' }, 'Motivo: ' + d.motivo.replaceAll('_', ' ').toLowerCase())] : []));
        if (restaurarFoco && !pronto.disabled) pronto.focus({ preventScroll: true });
    }
    return { raiz, atualizar(d) {
        if (!aceitarEstado(atual, d, id)) return false;
        atual = d; raiz.hidden = false; renderizar(); return true;
    }, conectar(valor, pronto = false) { conectado = valor; minhaProntidao = valor && pronto; renderizar(); }, ler: () => atual };
}
