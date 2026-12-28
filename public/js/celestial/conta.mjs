import { painelSeguranca } from './seguranca.mjs';
import { requisitar } from './api.mjs';
import { sessao, destinoPerfil } from './session.mjs';
import { el, campo, aviso, link, envio, carregar } from './ui.mjs';

const form = id => el('form', { id, class: 'celestial-form' });
const botao = (texto, onClick) => el('button', { type: 'button', class: 'button button-outline button-small', onClick }, texto);
const postar = (rota, body, signal, auth = false) => requisitar('/auth/' + rota, { method: 'POST', body, signal, auth });
function caixa(simulacao, canal) {
    if (!simulacao) return null;
    const pasta = canal === 'sms' ? 'sms-teste' : 'correio-teste';
    return aviso('Simulação local. Consulte a terceira linha da mensagem mais recente em ~/.local/share/taro-mediunico/private/' + pasta + '/. Nenhuma mensagem real foi enviada.');
}
function codigo(f) {
    campo(f, 'codigo', 'Código de seis dígitos', { required: true, inputmode: 'numeric',
        autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxlength: 6 });
}
function senhaAtual(f) {
    return campo(f, 'senhaAtual', 'Senha atual', { type: 'password', required: true, autocomplete: 'current-password' });
}
function novasSenhas(f) {
    const opcoes = { type: 'password', required: true, minlength: 8, maxlength: 72, autocomplete: 'new-password' };
    campo(f, 'novaSenha', 'Nova senha', opcoes);
    campo(f, 'confirmacao', 'Confirme a nova senha', opcoes);
    f.append(el('p', { class: 'field-hint' }, 'Mínimo de 8 caracteres e máximo de 72 bytes. A senha vale para todas as áreas da conta. Você precisará entrar novamente.'));
}
function entrar(mensagem = 'Senha atualizada. Entre novamente com a nova senha.') {
    sessao.limpar();
    globalThis.dispatchEvent(new CustomEvent('conta-atualizada', { detail: mensagem }));
    location.hash = '#/entrar';
}
function contato(f, canal, obrigatorio) {
    const sms = canal === 'sms';
    campo(f, 'destino', sms ? 'Celular com DDD' : 'E-mail', { type: sms ? 'tel' : 'email',
        autocomplete: sms ? 'tel' : 'email', required: obrigatorio, maxlength: sms ? 32 : 254,
        placeholder: sms ? '(11) 90000-0000' : 'nome@example.test' });
}

export function recuperar(signal) {
    const area = el('section', { class: 'shell section account-page' });
    const card = el('div', { class: 'form-card' });
    const etapa = el('div');
    card.append(el('h1', {}, 'Recuperar acesso'), etapa, link('Voltar ao login', '#/entrar', 'text-link'));
    area.append(card);
    function solicitar(canal) {
        const f = form('recuperar');
        const opcao = (valor, titulo) => el('button', { type: 'button', 'aria-pressed': String(valor === canal),
            class: 'button button-small' + (canal === valor ? '' : ' button-outline'), onClick: () => solicitar(valor) }, titulo);
        f.append(el('p', {}, 'Escolha um contato já verificado na sua conta.'),
            el('div', { class: 'account-options' }, opcao('email', 'E-mail'), opcao('sms', 'SMS')));
        contato(f, canal, true);
        envio(f, 'Enviar código', async dados => {
            const chave = { canal, destino: dados.get('destino').trim() };
            const { mensagem } = await postar('recuperar', chave, signal);
            const validar = form('validar');
            validar.append(aviso(mensagem), caixa(simulacao, canal) || '', el('p', {}, 'O código vale por 10 minutos.'));
            codigo(validar);
            envio(validar, 'Validar código', async dados => {
                await postar('recuperar/validar', { ...chave, codigo: dados.get('codigo') }, signal);
                const nova = form('redefinir');
                nova.append(aviso('Código confirmado. Defina sua senha em até cinco minutos.'));
                novasSenhas(nova);
                envio(nova, 'Redefinir senha', async dados => {
                    await postar('recuperar/redefinir', { ...chave, ...Object.fromEntries(dados) }, signal);
                    entrar();
                });
                etapa.replaceChildren(nova);
            });
            validar.append(botao('Solicitar outro código', () => solicitar(canal)));
            etapa.replaceChildren(validar);
        });
        etapa.replaceChildren(f);
    }
    let simulacao = false;
    requisitar('/auth/canais', { signal }).then(r => { simulacao = r.simulacao; }).catch(() => {});
    solicitar('email');
    return area;
}

export function conta(signal) {
    const area = el('section', { class: 'shell section account-page' });
    const atual = sessao.ler().usuario;
    const dados = el('div');
    const atualizar = mensagem => carregar(dados, signal, () => Promise.all([
        requisitar('/auth/contatos', { signal, auth: true }), requisitar('/auth/canais', { signal })
    ]), ([c, { simulacao }]) => {
        const painel = el('div', { class: 'form-card' }, el('h2', {}, 'Contatos privados'),
            mensagem ? aviso(mensagem, 'sucesso') : null,
            el('p', {}, 'Confirme seus contatos para recuperar o acesso. O celular fica fora do catálogo.'));
        function opcao(canal, confirmado, jaInformado) {
            const sms = canal === 'sms';
            const titulo = sms ? 'Celular' + (jaInformado ? ' · final ' + c.finalCelular : '') : 'E-mail';
            const acao = confirmado ? (sms ? 'Trocar celular' : 'Trocar e-mail') :
                sms ? (jaInformado ? 'Verificar celular' : 'Adicionar e verificar celular') : 'Verificar e-mail';
            const etapa = el('div');
            function iniciar(trocar) {
                const f = form('contato-' + canal);
                if (trocar) contato(f, canal, true);
                const senha = senhaAtual(f);
                envio(f, 'Enviar código', async d => {
                    try { await postar('contatos', { canal, ...Object.fromEntries(d) }, signal, true); }
                    finally { senha.value = ''; }
                    const confirmar = form('confirmar-' + canal);
                    confirmar.append(aviso('Digite o código enviado ao destino escolhido. Validade de 10 minutos.'), caixa(simulacao, canal) || '');
                    codigo(confirmar);
                    envio(confirmar, 'Confirmar contato', async dados => {
                        const r = await postar('contatos/confirmar', { canal, codigo: dados.get('codigo') }, signal, true);
                        if (r.entrar) entrar('E-mail confirmado. Entre com o novo endereço.');
                        else atualizar('Contato confirmado.');
                    });
                    etapa.replaceChildren(confirmar);
                });
                etapa.replaceChildren(f);
            }
            painel.append(el('section', { class: 'contact-row' },
                el('p', {}, titulo, el('strong', {}, confirmado ? ' · Verificado' : ' · Não verificado')),
                el('div', { class: 'actions' }, botao(acao, () => iniciar(confirmado || !jaInformado)),
                    !confirmado && jaInformado ? botao(sms ? 'Trocar celular' : 'Trocar e-mail', () => iniciar(true)) : null), etapa));
        }
        opcao('email', c.emailVerificado, true);
        opcao('sms', c.celularVerificado, !!c.finalCelular);
        return painel;
    });
    const alterar = form('alterar-senha');
    senhaAtual(alterar);
    novasSenhas(alterar);
    envio(alterar, 'Alterar senha', async d => {
        try { await postar('senha', Object.fromEntries(d), signal, true); entrar(); }
        finally { alterar.reset(); }
    });
    area.append(link('← Voltar ao painel', '#' + destinoPerfil(atual.tipo), 'text-link'), el('h1', {}, 'Minha conta'),
        dados, painelSeguranca(signal), el('div', { class: 'form-card' }, el('h2', {}, 'Alterar senha'), alterar));
    atualizar();
    return area;
}
