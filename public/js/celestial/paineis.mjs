import { requisitar } from './api.mjs';
import { sessao } from './session.mjs';
import { el, dinheiro, cabecalho, carregar, link, aviso } from './ui.mjs';
import { consultas } from './consultas.mjs';
import { profissional } from './profissional.mjs';
import { indicadores, gestao } from './admin.mjs';
import { operacoesAgendamento } from './agendamento-operacao.mjs';

export function painel(tipo, signal) {
    const usuario = sessao.ler().usuario;
    const cliente = tipo === 'CLIENTE', admin = tipo === 'ADMIN';
    const titulo = admin ? 'Cuidando das conexões.' : `Olá, ${String(usuario.nome || 'você').split(' ')[0]}.`;
    const area = el('div', { class: 'dashboard-body' }, cabecalho(admin ? 'ADMINISTRAÇÃO' : cliente ? 'SEU ESPAÇO PESSOAL' : 'SEU ESPAÇO PROFISSIONAL', titulo,
        admin ? 'Acompanhe a plataforma e acolha novos profissionais.' : 'Cada encontro faz parte da sua jornada.'));
    if (cliente) {
        const saldo = el('div', { class: 'balance-card' });
        let controleSaldo;
        const atualizarSaldo = () => {
            controleSaldo?.abort(); controleSaldo = new AbortController(); const atual = controleSaldo.signal;
            return carregar(saldo, atual, () => requisitar('/clientes/saldo', { auth: true, signal: atual }), r => el('div', {},
            el('p', { class: 'eyebrow' }, 'SEU SALDO'), el('strong', { class: 'balance-value' }, dinheiro(r.saldo)),
            el('p', {}, 'Para acompanhar seus encontros.'), el('p', { class: 'field-hint' }, 'Recargas ainda não estão disponíveis.')));
        };
        signal.addEventListener('abort', () => controleSaldo?.abort(), { once: true });
        globalThis.addEventListener('consultas-alteradas', atualizarSaldo, { signal }); atualizarSaldo();
        let pendencia;
        try { pendencia = operacoesAgendamento.ler(usuario.id); }
        catch (e) { area.append(aviso(e.message, 'erro')); }
        area.append(...[saldo, pendencia?.estado === 'PENDENTE' ? el('div', { class: 'booking-resume' },
            aviso('Você tem um agendamento aguardando confirmação.'), link('Retomar a mesma solicitação', '#/agendar/' + pendencia.payload.idTarologo)) : null,
            el('section', { class: 'panel-section' }, el('div', { class: 'heading-row' }, el('h2', {}, 'Minhas consultas'), link('Explorar profissionais →', '#/catalogo', 'text-link')), consultas(signal))].filter(Boolean));
    } else if (admin) {
        area.append(indicadores(signal), el('div', { class: 'admin-communities' },
            el('section', { class: 'panel-section admin-community' }, el('h2', {}, 'Profissionais da comunidade'), gestao(signal)),
            el('section', { class: 'panel-section admin-community' }, el('h2', {}, 'Clientes da comunidade'), gestao(signal, 'CLIENTE'))));
    } else {
        area.append(el('section', { class: 'panel-section' }, el('h2', {}, 'Próximos encontros'), consultas(signal)),
            el('section', { class: 'panel-section form-card', id: 'meu-perfil' }, el('h2', {}, 'Meu perfil profissional'), profissional(signal)));
    }
    return el('section', { class: 'dashboard shell section' + (admin ? ' dashboard-admin' : '') }, el('aside', { class: 'sidebar', 'aria-label': 'Seu espaço' },
        el('span', { class: 'sidebar-symbol', 'aria-hidden': 'true' }, '✧'), el('p', { class: 'eyebrow' }, admin ? 'ADMINISTRADOR' : cliente ? 'CLIENTE' : 'TARÓLOGO'),
        el('p', { class: 'sidebar-name' }, usuario.nome), el('p', { class: 'sidebar-email' }, usuario.email),
        el('nav', { 'aria-label': 'Menu do painel' }, el('a', { href: '#' + (admin ? '/admin' : cliente ? '/cliente' : '/tarologo'), 'aria-current': 'page' }, 'Visão geral'),
            link('Catálogo de profissionais', '#/catalogo', 'sidebar-link'), link('Página inicial', '#/inicio', 'sidebar-link'))), area);
}
