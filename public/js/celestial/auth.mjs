import { requisitar } from './api.mjs';
import { sessao, destinoPerfil } from './session.mjs';
import { el, campo, envio, aviso, link } from './ui.mjs';

export function autenticacao(rota, { destinoAposLogin } = {}) {
    const login = rota === '/entrar';
    const tarologo = rota === '/cadastro/tarologo';
    const form = el('form', { id: login ? 'login' : 'cadastro', class: 'celestial-form' });
    if (!login) campo(form, 'nome', 'Seu nome', { required: true, maxlength: 100, autocomplete: 'name' });
    campo(form, 'email', 'E-mail', { type: 'email', required: true, maxlength: 254, autocomplete: 'email' });
    const senha = campo(form, 'senha', 'Senha', { type: 'password', required: true, minlength: login ? 1 : 8, maxlength: 128, autocomplete: login ? 'current-password' : 'new-password' });
    if (!login) {
        form.append(el('p', { class: 'field-hint' }, 'Use de 8 a 128 caracteres. Sua senha nunca será salva neste navegador.'));
        const confirmar = campo(form, 'confirmar', 'Confirme sua senha', { type: 'password', required: true, maxlength: 128, autocomplete: 'new-password' });
        confirmar.addEventListener('input', () => confirmar.setCustomValidity(confirmar.value === senha.value ? '' : 'As senhas precisam ser iguais.'));
        senha.addEventListener('input', () => confirmar.setCustomValidity(confirmar.value === senha.value ? '' : 'As senhas precisam ser iguais.'));
    }
    if (tarologo) {
        campo(form, 'especialidade', 'Especialidade', { maxlength: 120, placeholder: 'Ex.: Tarot e autoconhecimento' });
        campo(form, 'bio', 'Sua apresentação', { type: 'textarea', maxlength: 2000, rows: 4 });
        campo(form, 'valorMinuto', 'Tarifa por minuto (R$)', { type: 'number', min: 0, max: 1000, step: '0.01', required: true, valor: '0' });
        campo(form, 'valorConsulta', 'Valor de referência da consulta (R$)', { type: 'number', min: 0, max: 100000, step: '0.01', required: true, valor: '0' });
        form.append(aviso('Seu cadastro passará pela aprovação da administração antes de aparecer no catálogo.'));
    }
    envio(form, login ? 'Entrar no meu espaço →' : 'Criar minha conta →', async (dados, mensagens) => {
        const body = { email: dados.get('email').trim(), senha: dados.get('senha') };
        if (!login) body.nome = dados.get('nome').trim();
        if (tarologo) Object.assign(body, { especialidade: dados.get('especialidade').trim(), bio: dados.get('bio').trim(),
            valorMinuto: Number(dados.get('valorMinuto')), valorConsulta: Number(dados.get('valorConsulta')) });
        try {
            const r = await requisitar(login ? '/auth/login' : tarologo ? '/tarologos' : '/clientes', { method: 'POST', body });
            if (login) { sessao.salvar(r); location.hash = '#' + (destinoAposLogin?.(r.usuario) || destinoPerfil(r.usuario.tipo)); }
            else {
                form.reset(); mensagens.replaceChildren(aviso(r.mensagem || 'Conta criada com sucesso.', 'sucesso'), link('Entrar na minha conta', '#/entrar', 'text-link'));
            }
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
        el('div', { class: 'form-card' }, el('h2', {}, login ? 'Entrar' : tarologo ? 'Cadastro de tarólogo' : 'Cadastro de cliente'), form,
            el('p', { class: 'auth-switch' }, login ? 'Ainda não tem conta? ' : 'Já tem uma conta? ', link(login ? 'Comece como cliente' : 'Entrar', login ? '#/cadastro/cliente' : '#/entrar', 'text-link')),
            login ? el('p', { class: 'auth-switch' }, link('Sou profissional de tarot →', '#/cadastro/tarologo', 'text-link')) : null));
}
