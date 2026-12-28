import { patrocinadores } from './patrocinios.mjs';
import { extrato, atalhos, desempenho } from './painel-conta.mjs';
import { notificacoes } from './notificacoes.mjs';
import { agendaProfissional } from './agenda.mjs';
import { favoritos } from './favoritos.mjs';
import { reputacao } from './avaliacoes.mjs';
import { cadastro, fila } from './cadastro.mjs';
import { requisitar } from './api.mjs';
import { trocarArea } from './auth.mjs';
import { sessao } from './session.mjs';
import { el, dinheiro, cabecalho, carregar, link, aviso } from './ui.mjs';
import { consultas } from './consultas.mjs';
import { profissional } from './profissional.mjs';
import { indicadores, gestao, relatorio } from './admin.mjs';
import { operacoesAgendamento } from './agendamento-operacao.mjs';

export function painel(tipo, signal) {
    const alvo = el('div');
    const anterior = sessao.ler();
    carregar(alvo, signal, () => requisitar('/auth/sessao', { auth: true, signal }), usuario => {
        if (sessao.ler()?.token !== anterior.token || tipo !== usuario.tipo) return aviso('Atualize a página para continuar.');
        sessao.salvar({ token: anterior.token, usuario });
        return conteudo(usuario, signal);
    });
    return alvo;
}

function alternar(usuario, signal) {
    const cliente = usuario.tipo === 'CLIENTE';
    const status = usuario.statusProfissional;
    if (cliente && status === 'BLOQUEADO') return aviso('O perfil profissional está bloqueado. Sua área de cliente continua disponível.');
    const acoes = { ENVIADO: 'Acompanhar análise', CORRECAO: 'Corrigir documentação', RECUSADO: 'Consultar decisão' };
    const rotulo = !cliente ? 'Voltar à área de cliente' : !status ? 'Quero ser tarólogo' :
        status === 'APROVADO' ? 'Entrar na área de tarólogo' : acoes[usuario.estadoCadastro] || 'Continuar cadastro profissional';
    const retorno = el('div');
    const botao = el('button', { class: 'button button-outline button-small', type: 'button', onClick: async () => {
        botao.disabled = true;
        try { await trocarArea(!cliente ? 'CLIENTE' : status ? 'TAROLOGO' : null, signal); }
        catch (e) { if (!signal.aborted) retorno.replaceChildren(aviso(e.message, 'erro')); }
        finally { botao.disabled = false; }
    } }, rotulo);
    return el('div', { class: 'area-switch' }, botao, retorno);
}

function conteudo(usuario, signal) {
    const tipo = usuario.tipo;
    const cliente = tipo === 'CLIENTE', admin = tipo === 'ADMIN';
    if (tipo === 'TAROLOGO' && usuario.statusProfissional === 'PENDENTE') {
        const area = el('section', { class: 'shell candidatura' }, cadastro(signal, false));
        area.append(notificacoes(signal));
        if (usuario.cliente) area.append(alternar(usuario, signal));
        area.append(link('Minha conta · Contatos e senha', '#/conta', 'text-link'));
        return area;
    }
    const titulo = admin ? 'Cuidando das conexões.' : `Olá, ${String(usuario.nome || 'você').split(' ')[0]}.`;
    const area = el('div', { class: 'dashboard-body' }, cabecalho(admin ? 'ADMINISTRAÇÃO' : cliente ? 'SEU ESPAÇO PESSOAL' : 'SEU ESPAÇO PROFISSIONAL', titulo,
        admin ? 'Acompanhe a plataforma e acolha novos profissionais.' : 'Cada encontro faz parte da sua jornada.'));
    if (tipo==='TAROLOGO') area.append(atalhos([['Atender','encontros'],['Agenda','minha-agenda'],['Disponibilidade e perfil','meu-perfil'],['Avaliações','avaliacoes'],['Avisos','notificacoes']]));
    if (cliente) area.append(atalhos([['Consultas','consultas'],['Carteira','carteira'],['Favoritos','favoritos'],['Avaliações','avaliacoes'],['Avisos','notificacoes']]));
    area.append(el('p', {}, link('Minha conta · Contatos e senha', '#/conta', 'text-link')));
    if (usuario.cliente) area.append(alternar(usuario, signal));
    area.append(notificacoes(signal));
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
        const carteira=el('section',{id:'carteira'},saldo,extrato(signal));
        area.append(...[ pendencia?.estado === 'PENDENTE' ? el('div', { class: 'booking-resume' },
            aviso('Você tem um agendamento aguardando confirmação.'), link('Retomar a mesma solicitação', '#/agendar/' + pendencia.payload.idTarologo)) : null,
            el('section', { class: 'panel-section',id:'consultas' }, el('div', { class: 'heading-row' }, el('h2', {}, 'Minhas consultas'), link('Explorar profissionais →', '#/catalogo', 'text-link')), consultas(signal)),carteira].filter(Boolean));
    } else if (admin) {
        area.append(indicadores(signal), relatorio(signal), patrocinadores(signal), fila(signal), el('div', { class: 'admin-communities' },
            el('section', { class: 'panel-section admin-community' }, el('h2', {}, 'Profissionais da comunidade'), gestao(signal)),
            el('section', { class: 'panel-section admin-community' }, el('h2', {}, 'Clientes da comunidade'), gestao(signal, 'CLIENTE'))));
    } else {
        const agenda=agendaProfissional(usuario.id,signal);
        agenda.id='minha-agenda';
        area.append(desempenho(signal),agenda);
        area.append(el('section', { class: 'panel-section',id:'encontros' }, el('h2', {}, 'Próximos encontros'), consultas(signal)),
            el('section', { class: 'panel-section form-card', id: 'meu-perfil' }, el('h2', {}, 'Meu perfil profissional'), profissional(signal)),cadastro(signal,true));
    }
    if (cliente) area.append(favoritos(signal));
    const avaliacoes=reputacao(tipo,signal);
    avaliacoes.id='avaliacoes';
    area.append(avaliacoes);
    return el('section', { class: 'dashboard shell section' + (admin ? ' dashboard-admin' : '') }, el('aside', { class: 'sidebar', 'aria-label': 'Seu espaço' },
        el('span', { class: 'sidebar-symbol', 'aria-hidden': 'true' }, '✧'), el('p', { class: 'eyebrow' }, admin ? 'ADMINISTRADOR' : cliente ? 'CLIENTE' : 'TARÓLOGO'),
        el('p', { class: 'sidebar-name' }, usuario.nome), el('p', { class: 'sidebar-email' }, usuario.email),
        el('nav', { 'aria-label': 'Menu do painel' }, el('a', { href: '#' + (admin ? '/admin' : cliente ? '/cliente' : '/tarologo'), 'aria-current': 'page' }, 'Visão geral'),
            link('Catálogo de profissionais', '#/catalogo', 'sidebar-link'), link('Página inicial', '#/inicio', 'sidebar-link'))), area);
}
