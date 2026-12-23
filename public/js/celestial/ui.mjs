export function el(tag, atributos = {}, ...filhos) {
    const n = document.createElement(tag);
    for (const [chave, valor] of Object.entries(atributos)) {
        if (valor === undefined || valor === null || valor === false) continue;
        if (chave === 'class') n.className = valor;
        else if (chave === 'text') n.textContent = valor;
        else if (chave === 'onClick') n.addEventListener('click', valor);
        else if (chave === 'checked') n.checked = valor;
        else n.setAttribute(chave, valor === true ? '' : String(valor));
    }
    for (const filho of filhos.flat(Infinity)) if (filho !== null && filho !== undefined) {
        n.append(filho instanceof Node ? filho : document.createTextNode(String(filho)));
    }
    return n;
}
export const dinheiro = v => typeof v === 'number' && Number.isFinite(v) ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v) : 'Não informado';
export const data = v => {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? 'Data não informada' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
};
export const link = (texto, href, classe = 'button') => el('a', { href, class: classe }, texto);
export const etiquetas = { ATIVO: 'Ativo', INATIVO: 'Conta desativada', AGENDADO: 'Agendada', EM_ANDAMENTO: 'Em atendimento', FINALIZADO: 'Finalizada', CANCELADO: 'Cancelada', APROVADO: 'Aprovado', PENDENTE: 'Pendente', BLOQUEADO: 'Bloqueado' };
export const selo = status => el('span', { class: 'badge status-' + (Object.hasOwn(etiquetas, status) ? status.toLowerCase() : 'neutro') }, etiquetas[status] || 'Não informado');
export function aviso(texto, tipo = 'info') { return el('p', { class: 'notice notice-' + tipo, role: tipo === 'erro' ? 'alert' : 'status' }, texto); }
export function confirmarAcao(titulo, descricao, signal, rotulo = 'Confirmar') {
    if (signal.aborted) return Promise.resolve(false);
    return new Promise(resolve => {
        const dialog = el('dialog', { class: 'confirm-dialog', 'aria-labelledby': 'confirmar-consulta-titulo' });
        const fechar = valor => { signal.removeEventListener('abort', cancelar); dialog.close(); dialog.remove(); resolve(valor); };
        const cancelar = () => fechar(false);
        dialog.append(el('h2', { id: 'confirmar-consulta-titulo' }, titulo), el('p', {}, descricao),
            el('div', { class: 'actions' }, el('button', { class: 'button button-outline', type: 'button', onClick: cancelar }, 'Voltar'),
                el('button', { class: 'button', type: 'button', onClick: () => fechar(true) }, rotulo)));
        dialog.addEventListener('cancel', e => { e.preventDefault(); cancelar(); });
        signal.addEventListener('abort', cancelar, { once: true });
        document.body.append(dialog); dialog.showModal(); dialog.querySelector('button').focus();
    });
}
export function vazio(titulo, texto) { return el('div', { class: 'empty-state' }, el('span', { class: 'empty-star', 'aria-hidden': 'true' }, '✧'), el('h3', {}, titulo), el('p', {}, texto)); }
export function cabecalho(sobre, titulo, descricao) {
    return el('div', { class: 'section-heading' }, el('p', { class: 'eyebrow' }, sobre), el('h1', {}, titulo), el('p', { class: 'muted' }, descricao));
}
export function campo(form, nome, rotulo, { type = 'text', valor = '', ...attrs } = {}) {
    const id = form.id + '-' + nome;
    const input = el(type === 'textarea' ? 'textarea' : 'input', { id, name: nome, ...(type === 'textarea' ? {} : { type }), ...attrs });
    input.value = valor;
    if (type === 'password') {
        const botao = el('button', { type: 'button', class: 'password-toggle', 'aria-controls': id });
        const visibilidade = mostrar => {
            input.type = mostrar ? 'text' : 'password';
            botao.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
            botao.setAttribute('aria-pressed', String(mostrar));
        };
        visibilidade(false);
        botao.addEventListener('click', () => visibilidade(input.type === 'password'));
        form.addEventListener('reset', () => visibilidade(false));
        form.addEventListener('submit', () => visibilidade(false));
        form.append(el('div', { class: 'field' }, el('label', { for: id }, rotulo),
            el('div', { class: 'password-box' }, input, botao)));
        return input;
    }
    const label = el('label', { class: type === 'checkbox' ? 'check-field' : 'field', for: id }, type === 'checkbox' ? input : el('span', {}, rotulo), type === 'checkbox' ? rotulo : input);
    form.append(label); return input;
}
export function envio(form, texto, executar) {
    const mensagens = el('div', { class: 'form-messages', 'aria-live': 'polite' });
    const botao = el('button', { type: 'submit', class: 'button' }, texto);
    form.append(mensagens, botao);
    form.addEventListener('submit', async e => {
        e.preventDefault();
        if (botao.disabled || !form.reportValidity()) return;
        botao.disabled = true; botao.textContent = 'Aguarde…'; form.setAttribute('aria-busy', 'true'); mensagens.replaceChildren();
        try { await executar(new FormData(form), mensagens, e.submitter); }
        catch (erro) { mensagens.replaceChildren(aviso(erro.message || 'Não foi possível concluir.', 'erro')); }
        finally { botao.disabled = false; botao.textContent = texto; form.removeAttribute('aria-busy'); }
    });
}
export async function carregar(alvo, signal, executar, renderizar) {
    alvo.replaceChildren(el('p', { class: 'loading', role: 'status' }, 'Consultando seu universo…'));
    try {
        const dados = await executar();
        if (!signal.aborted) alvo.replaceChildren(renderizar(dados));
    } catch (e) {
        if (signal.aborted) return;
        alvo.replaceChildren(aviso(e.message, 'erro'), el('button', { type: 'button', class: 'button button-outline',
            onClick: () => carregar(alvo, signal, executar, renderizar) }, 'Tentar novamente'));
    }
}
