import { requisitar } from './api.mjs';
import { sessao, acesso, destinoPerfil } from './session.mjs';
import { el, link, aviso, vazio } from './ui.mjs';
import { inicio } from './catalogo.mjs';
import { autenticacao } from './auth.mjs';
import { conta, recuperar } from './conta.mjs';
import { painel } from './paineis.mjs';
import { agendamento, detalhesProfissional } from './agendamento.mjs';
import { atendimento } from './atendimento.mjs';

const main = document.getElementById('conteudo'), nav = document.getElementById('navegacao'), global = document.getElementById('aviso-global');
let controle, conectado = Boolean(sessao.ler()), retornoProtegido, erroCandidatura;
document.querySelector('.skip-link').addEventListener('click', e => {
    e.preventDefault(); main.focus(); main.scrollIntoView();
});
function navegacao(rota) {
    const atual = sessao.ler();
    const itens = [link('Início', '#/inicio', 'nav-link'), link('Oráculos', '#/catalogo', 'nav-link'), link('Como funciona', '#/como-funciona', 'nav-link')];
    if (atual) itens.push(link('Meu espaço', '#' + destinoPerfil(atual.usuario.tipo), 'button button-small'), el('button', { type: 'button', class: 'nav-link logout', onClick: () => {
        requisitar('/auth/seguranca/sair', { auth: true, method: 'POST', body: {} }).catch(() => {});
        sessao.limpar(); conectado = false; global.replaceChildren(aviso('Você saiu da sua conta.')); location.hash = '#/entrar'; renderizar();
    } }, 'Sair'));
    else itens.push(link('Entrar', '#/entrar', 'nav-link'), link('Crie sua conta', '#/cadastro/cliente', 'button button-small button-outline'));
    for (const n of itens) if (n.getAttribute('href') === '#' + rota) n.setAttribute('aria-current', 'page');
    nav.replaceChildren(...itens);
}
function renderizar() {
    controle?.abort(); controle = new AbortController();
    let rota = location.hash.slice(1) || '/inicio';
    const atual = sessao.ler(), permitida = acesso(rota, atual?.usuario);
    if (permitida !== rota) {
        if (!atual && /^\/(agendar|atendimento)\/[1-9][0-9]*$/.test(rota)) retornoProtegido = rota;
        location.replace('#' + permitida); return;
    }
    if (rota === '/conta' && !atual) { location.replace('#/entrar'); return; }
    if (rota.startsWith('/entrar') && atual) { location.replace('#' + destinoPerfil(atual.usuario.tipo)); return; }
    conectado = Boolean(atual); navegacao(rota);
    if (erroCandidatura && rota === '/cliente') {
        global.replaceChildren(aviso('Você entrou como cliente, mas não foi possível abrir a candidatura. ' + erroCandidatura, 'erro'));
    }
    erroCandidatura = null;
    if (['/inicio', '/catalogo', '/como-funciona'].includes(rota)) main.replaceChildren(inicio(controle.signal,rota.slice(1)));
    else if (rota === '/recuperar') main.replaceChildren(recuperar(controle.signal));
    else if (rota === '/conta') main.replaceChildren(conta(controle.signal));
    else if (['/entrar', '/entrar/cliente', '/entrar/tarologo', '/entrar/continuar', '/cadastro/cliente', '/cadastro/tarologo'].includes(rota)) main.replaceChildren(autenticacao(rota, {
        // Só transfere o e-mail do formulário visível, sem gravá-lo na URL ou no armazenamento.
        emailRetomada: rota === '/entrar/continuar' ? main.querySelector('#cadastro-email')?.value.trim() : '',
        falhaCandidatura: mensagem => { erroCandidatura = mensagem; },
        destinoAposLogin: usuario => {
            const retorno = retornoProtegido && acesso(retornoProtegido, usuario) === retornoProtegido ? retornoProtegido : null;
            retornoProtegido = null; return retorno;
        }
    }));
    else if (/^\/profissional\/[1-9][0-9]*$/.test(rota)) main.replaceChildren(detalhesProfissional(Number(rota.split('/')[2]), controle.signal));
    else if (/^\/agendar\/[1-9][0-9]*$/.test(rota)) main.replaceChildren(agendamento(Number(rota.split('/')[2]), controle.signal));
    else if (/^\/atendimento\/[1-9][0-9]*$/.test(rota)) main.replaceChildren(atendimento(Number(rota.split('/')[2]), controle.signal));
    else if (['/cliente', '/tarologo', '/admin'].includes(rota)) main.replaceChildren(painel(atual.usuario.tipo, controle.signal));
    else main.replaceChildren(vazio('Este caminho ainda não existe', 'Use a navegação para voltar ao seu espaço.'), link('Voltar ao início', '#/inicio'));
    document.title = ({ '/conta': 'Minha conta', '/recuperar': 'Recuperar acesso', '/cliente': 'Meu espaço', '/tarologo': 'Área profissional', '/admin': 'Administração', '/entrar': 'Entrar', '/cadastro/cliente': 'Cadastro de cliente', '/cadastro/tarologo': 'Cadastro de tarólogo' }[rota] || 'Novas perspectivas') + ' · TaroMediunico';
    if (rota === '/catalogo' || rota === '/como-funciona') document.getElementById(rota.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
}
addEventListener('hashchange', () => { if (location.hash !== '#/entrar') global.replaceChildren(); renderizar(); });
addEventListener('conta-atualizada', e => {
    conectado = false;
    retornoProtegido = null;
    global.replaceChildren(aviso(e.detail, 'sucesso'));
});
addEventListener('sessao-expirada', () => {
    sessao.limpar(); conectado = false;
    location.hash = '#/entrar'; renderizar();
    global.replaceChildren(aviso('Sua sessão terminou ou sua conta está indisponível. Entre novamente.', 'erro'));
});
setInterval(() => { if (conectado && !sessao.ler()) dispatchEvent(new Event('sessao-expirada')); }, 15000);
renderizar();
