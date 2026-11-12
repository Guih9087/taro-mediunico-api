import { requisitar } from './api.mjs';
import { el, dinheiro, data, selo, carregar, vazio } from './ui.mjs';

export function consultas(signal) {
    const alvo = el('div', { class: 'consultas-list' });
    carregar(alvo, signal, () => requisitar('/consultas/minhas', { auth: true, signal }), dados => {
        if (!Array.isArray(dados)) throw new Error('Não foi possível interpretar suas consultas.');
        if (!dados.length) return vazio('Sua jornada começa aqui', 'Você ainda não tem consultas. Seus próximos encontros aparecerão neste espaço.');
        return el('div', {}, dados.map(c => el('article', { class: 'appointment' },
            el('div', {}, el('span', { class: 'appointment-number' }, 'CONSULTA #' + c.id), el('h3', {}, data(c.dataHora)),
                el('p', { class: 'muted' }, `${c.duracaoMinutos} minutos · ${dinheiro(c.valorTotal)}`)), selo(c.status))));
    });
    return alvo;
}
