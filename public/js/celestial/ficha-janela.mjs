import { el, carregar, data, selo } from './ui.mjs';
import { requisitar } from './api.mjs';
import { janela, valor, media, avatar, papeis, grade, estados, botao } from './ficha-componentes.mjs';
import { dados, profissional, documentos, historico, seguranca } from './ficha-cadastro.mjs';
import { consultas, financeiro, avaliacoes } from './ficha-atividade.mjs';

export function cartao(t, acoes, signal) {
    const nome = t.nome;
    const abrir = e => ficha(t.id, signal, e.currentTarget);
    const info = botao([avatar(t.foto, nome), el('span', { class: 'cartao-texto' },
        el('strong', {}, nome), el('span', {}, t.email + ' · ID #' + t.id),
        t.especialidade ? el('span', {}, t.especialidade) : null,
        el('span', {}, 'Cadastro · ' + (t.criadoEm ? data(t.criadoEm) : 'Sem registro')))], abrir, 'cartao-abrir');
    info.setAttribute('aria-haspopup', 'dialog');
    const ver = botao([el('span', { 'aria-hidden': 'true' }, '✧'), 'Ver ficha completa'], abrir, 'button button-small cartao-ver');
    ver.setAttribute('aria-haspopup', 'dialog');
    ver.setAttribute('aria-label', 'Ver ficha completa de ' + nome);
    acoes.prepend(ver);
    return el('article', { class: 'admin-reader cartao-conta' }, info, selo(t.status), acoes);
}

const abas = [
    ['dados','Dados pessoais', dados], ['profissional','Perfil profissional', profissional],
    ['documentos','Documentos', documentos], ['consultas','Consultas', consultas],
    ['financeiro','Financeiro', financeiro], ['avaliacoes','Avaliações', avaliacoes],
    ['historico','Histórico', historico], ['seguranca','Segurança', seguranca]
];
function titulo(r) {
    const nome = r.nomeProfissional || r.nomeExibicao || 'Candidato #' + r.id;
    const status = r.candidatura === 'RECUSADO' ? 'RECUSADO' : r.situacao;
    return el('div', { class: 'ficha-identidade' }, avatar(r.foto, nome),
        el('div', {}, el('p', { class: 'eyebrow' }, 'Conta #' + r.id + ' · ' + papeis(r)),
            el('h2', {}, nome), el('div', { class: 'ficha-selos' }, selo(r.ativo ? 'ATIVO' : 'BLOQUEADO'),
                status ? el('span', { class: 'badge status-' + status.toLowerCase() }, 'Profissional · ' + estados[status]) : null),
            el('p', { class: 'ficha-cadastro' }, 'Cadastro · ' + data(r.criadoEm))),
        grade([['Consultas', r.consultas], ['Nota recebida', media(r.mediaRecebida)], ['Saldo disponível', valor(r.saldoCentavos)]], 'ficha-metricas'));
}
function ficha(id, signal, origem) {
    const modal = janela('Ficha administrativa', 'ficha-principal', signal, origem);
    const { area, cabeca } = modal;
    const api = (rota, signal, opcoes) => requisitar('/admin/usuarios/' + id + '/' + rota, { auth: true, signal, ...opcoes });
    const menu = el('div', { class: 'ficha-menu', role: 'tablist', 'aria-label': 'Seções da ficha' });
    area.before(menu);
    area.setAttribute('role', 'tabpanel');
    area.id = 'ficha-painel';
    carregar(cabeca, modal.signal, () => api('resumo', modal.signal), resumo => {
        let ativa = -1, controle;
        const disponiveis = abas.filter(([nome]) => resumo.profissional || !['profissional', 'documentos'].includes(nome));
        function ativar(i, focar) {
            const tab = menu.children[i];
            if (focar) {
                tab.focus({ preventScroll: true });
                tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
            if (i === ativa) return;
            ativa = i;
            controle?.abort();
            controle = new AbortController();
            const signal = AbortSignal.any([modal.signal, controle.signal]);
            [...menu.children].forEach((el, j) => {
                el.setAttribute('aria-selected', String(j === i));
                el.tabIndex = j === i ? 0 : -1;
            });
            area.setAttribute('aria-labelledby', tab.id);
            area.scrollTop = 0;
            area.replaceChildren(disponiveis[i][2]({ area, signal, api, resumo }));
        }
        disponiveis.forEach(([id, nome], i) => {
            const tab = el('button', { id: 'aba-' + id, role: 'tab', type: 'button', 'aria-controls': area.id,
                onClick: () => ativar(i, true) }, nome);
            tab.onkeydown = e => {
                const n = disponiveis.length;
                const destino = { ArrowLeft: (i+n-1)%n, ArrowRight: (i+1)%n, Home: 0, End: n-1 }[e.key];
                if (destino !== undefined) { e.preventDefault(); ativar(destino, true); }
            };
            menu.append(tab);
        });
        ativar(0, false);
        return titulo(resumo);
    });
}
