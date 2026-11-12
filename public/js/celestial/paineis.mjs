import { requisitar } from './api.mjs';
import { sessao } from './session.mjs';
import { el, dinheiro, cabecalho, carregar, link } from './ui.mjs';
import { consultas } from './consultas.mjs';
import { profissional } from './profissional.mjs';
import { indicadores, gestao } from './admin.mjs';

export function painel(tipo, signal) {
    const usuario = sessao.ler().usuario;
    const cliente = tipo === 'CLIENTE', admin = tipo === 'ADMIN';
    const titulo = admin ? 'Cuidando das conexões.' : `Olá, ${String(usuario.nome || 'você').split(' ')[0]}.`;
    const area = el('div', { class: 'dashboard-body' }, cabecalho(admin ? 'ADMINISTRAÇÃO' : cliente ? 'SEU ESPAÇO PESSOAL' : 'SEU ESPAÇO PROFISSIONAL', titulo,
        admin ? 'Acompanhe a plataforma e acolha novos profissionais.' : 'Cada encontro faz parte da sua jornada.'));
    if (cliente) {
        const saldo = el('div', { class: 'balance-card' });
        carregar(saldo, signal, () => requisitar('/clientes/saldo', { auth: true, signal }), r => el('div', {},
            el('p', { class: 'eyebrow' }, 'SEU SALDO'), el('strong', { class: 'balance-value' }, dinheiro(r.saldo)),
            el('p', {}, 'Para acompanhar seus encontros.'), el('p', { class: 'field-hint' }, 'Recargas ainda não estão disponíveis.')));
        area.append(saldo, el('section', { class: 'panel-section' }, el('div', { class: 'heading-row' }, el('h2', {}, 'Minhas consultas'), link('Explorar profissionais →', '#/catalogo', 'text-link')), consultas(signal)));
    } else if (admin) {
        area.append(indicadores(signal), el('section', { class: 'panel-section' }, el('h2', {}, 'Profissionais da comunidade'), gestao(signal)),
            el('section', { class: 'panel-section' }, el('h2', {}, 'Clientes da comunidade'), gestao(signal, 'CLIENTE')));
    } else {
        area.append(el('section', { class: 'panel-section' }, el('h2', {}, 'Próximos encontros'), consultas(signal)),
            el('section', { class: 'panel-section form-card', id: 'meu-perfil' }, el('h2', {}, 'Meu perfil profissional'), profissional(signal)));
    }
    return el('section', { class: 'dashboard shell section' }, el('aside', { class: 'sidebar', 'aria-label': 'Seu espaço' },
        el('span', { class: 'sidebar-symbol', 'aria-hidden': 'true' }, '✧'), el('p', { class: 'eyebrow' }, admin ? 'ADMINISTRADOR' : cliente ? 'CLIENTE' : 'TARÓLOGO'),
        el('p', { class: 'sidebar-name' }, usuario.nome), el('p', { class: 'sidebar-email' }, usuario.email),
        el('nav', { 'aria-label': 'Menu do painel' }, el('a', { href: '#' + (admin ? '/admin' : cliente ? '/cliente' : '/tarologo'), 'aria-current': 'page' }, 'Visão geral'),
            link('Catálogo de profissionais', '#/catalogo', 'sidebar-link'), link('Página inicial', '#/inicio', 'sidebar-link'))), area);
}
