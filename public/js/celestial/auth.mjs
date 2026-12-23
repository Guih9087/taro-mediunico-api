import { apresentacao, precos, valores } from './campos-profissionais.mjs';
import { requisitar } from './api.mjs';
import { sessao, destinoPerfil } from './session.mjs';
import { el, campo, envio, aviso, link } from './ui.mjs';

export async function trocarArea(perfil, signal) {
    const anterior = sessao.ler();
    const r = await requisitar(perfil ? '/auth/area' : '/auth/candidatura', {
        auth: true, signal, method: 'POST', body: perfil ? { perfil } : {}
    });
    if (signal?.aborted || sessao.ler()?.token !== anterior.token) return;
    sessao.salvar(r);
    location.hash = '#' + destinoPerfil(r.usuario.tipo);
}

function opcoes(rota, login) {
    const base = login ? '/entrar/' : '/cadastro/';
    const opcao = (perfil, texto) => el('a', { href: '#' + base + perfil,
        'aria-current': rota === base + perfil ? 'page' : null }, texto);
    return el('nav', { class: 'account-options', 'aria-label': login ? 'Entrar por perfil' : 'Escolha o tipo de cadastro' },
        opcao('cliente', login ? 'Entrar como cliente' : 'Quero me consultar'),
        opcao('tarologo', login ? 'Entrar como tarólogo' : 'Quero atender como tarólogo'));
}

export function autenticacao(rota, { destinoAposLogin, emailRetomada = '', falhaCandidatura } = {}) {
    const login = rota.startsWith('/entrar');
    const continuar = rota === '/entrar/continuar';
    const perfil = ({ '/entrar/cliente': 'CLIENTE', '/entrar/tarologo': 'TAROLOGO' })[rota];
    const tarologo = rota === '/cadastro/tarologo';
    const form = el('form', { id: login ? 'login' : 'cadastro', class: 'celestial-form' });
    if (!login) campo(form, 'nome', tarologo ? 'Nome profissional público' : 'Seu nome', { required: true, maxlength: 100, autocomplete: 'name' });
    campo(form, 'email', 'E-mail', { type: 'email', required: true, maxlength: 254,
        autocomplete: login ? 'username' : 'email', valor: continuar ? emailRetomada : '' });
    if (!login) {
        campo(form, 'celular', 'Celular com DDD', { type: 'tel', required: true, autocomplete: 'tel',
            maxlength: 32, placeholder: '(11) 90000-0000' });
        form.append(el('p', { class: 'field-hint' }, 'Seu celular é privado. Confirme o e-mail e o celular em Minha conta para recuperar o acesso. Use somente contatos fictícios nesta simulação.'));
    }
    const senha = campo(form, 'senha', continuar ? 'Senha atual da conta' : 'Senha', { type: 'password', required: true, minlength: login ? 1 : 8, maxlength: login ? 128 : 72, autocomplete: login ? 'current-password' : 'new-password' });
    if (login) form.append(link('Esqueci minha senha', '#/recuperar', 'text-link forgot-link'));
    if (!login) {
        form.append(el('p', { class: 'field-hint' }, 'Use ao menos 8 caracteres e no máximo 72 bytes. Acentos e emojis ocupam mais de um byte.'));
        const confirmar = campo(form, 'confirmar', 'Confirme sua senha', { type: 'password', required: true, maxlength: 72, autocomplete: 'new-password' });
        confirmar.addEventListener('input', () => confirmar.setCustomValidity(confirmar.value === senha.value ? '' : 'As senhas precisam ser iguais.'));
        senha.addEventListener('input', () => confirmar.setCustomValidity(confirmar.value === senha.value ? '' : 'As senhas precisam ser iguais.'));
    }
    if (tarologo) {
        apresentacao(form);
        precos(form);
        form.append(aviso('Após criar sua conta, complete a verificação. Simulação local. Use e-mail fictício terminado em .test e apenas dados de teste.'));
    }
    envio(form, login ? 'Entrar no meu espaço →' : 'Criar minha conta →', async (dados, mensagens) => {
        const body = { email: dados.get('email').trim(), senha: dados.get('senha') };
        if (!login) Object.assign(body, { nome: dados.get('nome').trim(), celular: dados.get('celular') });
        if (tarologo) Object.assign(body, { especialidade: dados.get('especialidade').trim(), bio: dados.get('bio').trim(),
            ...valores(dados) });
        try {
            if (!login) {
                try {
                    const r = await requisitar(tarologo ? '/tarologos' : '/clientes', { method: 'POST', body });
                    if (!tarologo) {
                        form.reset();
                        mensagens.replaceChildren(aviso(r.mensagem, 'sucesso'), link('Entrar na minha conta', '#/entrar/cliente', 'text-link'));
                        return;
                    }
                } catch (e) {
                    if (e.status !== 409) throw e;
                    mensagens.replaceChildren(aviso(tarologo
                        ? 'Este e-mail não está disponível. Se a conta for sua, use a senha atual para entrar. Esta tentativa de cadastro não alterou sua senha.'
                        : 'Este e-mail não está disponível. Se a conta for sua, entre para continuar.', 'erro'),
                        link(tarologo ? 'Entrar e retomar candidatura' : 'Entrar na minha conta', tarologo ? '#/entrar/continuar' : '#/entrar', 'text-link'));
                    return;
                }
            }
            // Na retomada o cliente pode ainda não ter vínculo profissional.
            const credenciais = { email: body.email, senha: body.senha };
            if (tarologo) credenciais.perfil = 'TAROLOGO';
            else if (perfil) credenciais.perfil = perfil;
            const r = await requisitar('/auth/login', { method: 'POST', body: credenciais });
            sessao.salvar(r);
            if (continuar && r.usuario.tipo === 'CLIENTE') {
                try { await trocarArea(); }
                catch (e) {
                    if (sessao.ler()?.token === r.token) {
                        falhaCandidatura?.(e.message);
                        location.hash = '#/cliente';
                    }
                }
                return;
            }
            const retorno = login && !continuar && destinoAposLogin?.(r.usuario);
            location.hash = '#' + (retorno || destinoPerfil(r.usuario.tipo));
        } catch (e) {
            if (continuar && e.status === 401) {
                mensagens.replaceChildren(aviso('Não foi possível entrar. Confira o e-mail e a senha atual da conta.', 'erro'));
                return;
            }
            if (!tarologo) throw e;
            mensagens.replaceChildren(aviso(e.message, 'erro'), link('Entrar e continuar', '#/entrar/continuar', 'text-link'));
        } finally {
            senha.value = '';
            const confirmar = form.elements.namedItem('confirmar');
            if (confirmar) { confirmar.value = ''; confirmar.setCustomValidity(''); }
        }
    });
    return el('section', { class: 'auth-layout shell section' },
        el('div', { class: 'auth-intro' }, el('p', { class: 'eyebrow' }, login ? 'BEM-VINDO DE VOLTA' : 'UM NOVO CAPÍTULO'),
            el('h1', {}, login ? 'Seu espaço de' : tarologo ? 'Compartilhe sua' : 'Abra espaço para', el('br'), el('em', {}, login ? 'conexão.' : tarologo ? 'sabedoria.' : 'novos olhares.')),
            el('p', { class: 'muted' }, login ? 'Entre para acompanhar seus encontros e cuidar da sua jornada.' : tarologo ? 'Apresente seu trabalho e encontre pessoas que se conectam à sua abordagem.' : 'Comece sua jornada com uma conta pessoal.'),
            el('img', { src: '/img/oraculo.svg', alt: '', width: 270, height: 280, class: 'auth-symbol' })),
        el('div', { class: 'form-card' },
            el('h2', {}, continuar ? 'Retomar candidatura' : login ? 'Entrar' : tarologo ? 'Cadastro de tarólogo' : 'Cadastro de cliente'),
            continuar ? aviso('Use a mesma senha com que você já entra na sua conta. Depois do login, vamos abrir ou criar seu rascunho profissional.') : opcoes(rota, login),
            perfil ? link('Entrada geral', '#/entrar', 'text-link account-alt') : null,
            tarologo ? link('Já sou cliente — entrar e continuar', '#/entrar/continuar', 'text-link account-alt') : null,
            form,
            el('p', { class: 'auth-switch' }, login ? 'Ainda não tem conta? ' : 'Já tem uma conta? ', link(login ? 'Crie sua conta' : 'Entrar', login ? '#/cadastro/cliente' : '#/entrar', 'text-link')),
            login ? el('p', { class: 'auth-switch' }, link('Sou profissional de tarot →', '#/cadastro/tarologo', 'text-link')) : null));
}
