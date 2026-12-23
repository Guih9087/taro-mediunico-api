import { el, data, dinheiro, carregar, aviso } from './ui.mjs';
export const momento = v => v ? data(v) : 'Sem registro';
export const valor = v => v == null ? 'Sem registro' : dinheiro(v / 100);
export const media = v => v == null ? 'Sem avaliações' : v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' / 5';
export const nota = texto => el('p', { class: 'ficha-nota' }, texto);
export const botao = (texto, onClick, classe = 'button button-small button-outline') =>
    el('button', { class: classe, type: 'button', onClick }, texto);
export const bloco = (titulo, ...corpo) => el('section', { class: 'ficha-bloco' }, el('h3', {}, titulo), corpo);
export const grade = (itens, classe = '') => el('dl', { class: 'ficha-grade ' + classe },
    itens.map(([titulo, conteudo]) => el('div', {}, el('dt', {}, titulo), el('dd', {}, conteudo === '' || conteudo == null ? 'Sem registro' : conteudo))));
export const opcoes = (nome, titulo, itens) => el('label', { class: 'ficha-campo' }, titulo,
    el('select', { name: nome }, Object.entries(itens).map(([value, nome]) => el('option', { value }, nome))));
export const avatar = (foto, nome) => foto ? el('img', { class: 'avatar', alt: '', src: foto, loading: 'lazy' }) :
    el('span', { class: 'avatar', 'aria-hidden': 'true' }, nome?.trim().slice(0, 1).toUpperCase() || '✧');
export const papeis = r => [r.cliente && 'Cliente', r.profissional &&
    (r.candidatura && r.candidatura !== 'APROVADO' ? 'Candidato' : 'Tarólogo')].filter(Boolean).join(' e ');
export const estados = { RASCUNHO: 'Rascunho privado', ENVIADO: 'Em análise', CORRECAO: 'Correção solicitada',
    APROVADO: 'Aprovado', RECUSADO: 'Recusado', PENDENTE: 'Pendente', BLOQUEADO: 'Bloqueado' };

export function janela(titulo, classe, signal, origem = document.activeElement) {
    const controle = new AbortController();
    const dialog = el('dialog', { class: 'ficha ' + classe, 'aria-label': titulo });
    const fechar = botao('×', encerrar, 'ficha-fechar');
    fechar.setAttribute('aria-label', 'Fechar ' + titulo.toLowerCase());
    const cabeca = el('div', { class: 'ficha-topo' });
    const area = el('div', { class: 'ficha-conteudo', tabindex: '0' });
    dialog.append(el('div', { class: 'ficha-titulo' }, cabeca, fechar), area);
    function encerrar() {
        if (controle.signal.aborted) return;
        controle.abort();
        signal.removeEventListener('abort', encerrar);
        dialog.close();
        dialog.remove();
        if (origem?.isConnected && !signal.aborted) origem.focus({ preventScroll: true });
    }
    signal.addEventListener('abort', encerrar, { once: true });
    dialog.addEventListener('cancel', e => { e.preventDefault(); encerrar(); });
    dialog.addEventListener('close', encerrar);
    document.body.append(dialog);
    dialog.showModal();
    fechar.focus({ preventScroll: true });
    return { cabeca, area, signal: controle.signal, encerrar };
}
export function detalhe(ctx, titulo, montar) {
    const modal = janela(titulo, 'ficha-detalhe', ctx.signal);
    modal.cabeca.append(el('h2', {}, titulo));
    montar({ ...ctx, ...modal });
}
// A justificativa é uma categoria controlada e nunca passa pela URL.
export function protegido(ctx, titulo, rota, exibir, imagem = false) {
    return botao(titulo, () => detalhe(ctx, titulo, sub => {
        const finalidade = opcoes('justificativa', 'Finalidade do acesso', { '': 'Selecione uma finalidade',
            CONFERENCIA_CADASTRAL: 'Conferência cadastral', SUPORTE_A_CONTA: 'Suporte à conta', AUDITORIA_INTERNA: 'Auditoria interna' });
        const select = finalidade.querySelector('select');
        select.required = true;
        const form = el('form', { class: 'ficha-autorizacao' }, nota('Este acesso será registrado na auditoria.'),
            finalidade, el('button', { type: 'submit', class: 'button button-small' }, 'Confirmar acesso'));
        sub.area.append(form);
        form.onsubmit = async e => {
            e.preventDefault();
            const body = { justificativa: select.value };
            sub.area.replaceChildren(aviso('Consultando registro protegido…'));
            try {
                const r = await ctx.api(rota, sub.signal, { method: 'POST', body, imagem });
                if (sub.signal.aborted) return;
                const conteudo = await exibir(r, sub);
                if (!sub.signal.aborted) sub.area.replaceChildren(conteudo);
            } catch (erro) {
                if (!sub.signal.aborted) sub.area.replaceChildren(aviso(erro.message, 'erro'), form);
            }
        };
        select.focus();
    }));
}

export function paginar(ctx, rota, exibir, filtros = null) {
    const alvo = el('div', { class: 'ficha-resultados', 'aria-live': 'polite' });
    let controle, parametros = {}, pagina = 1;
    function pedir(n) {
        pagina = n;
        controle?.abort();
        controle = new AbortController();
        const signal = AbortSignal.any([ctx.signal, controle.signal]);
        const url = rota + '?' + new URLSearchParams({ ...parametros, pagina });
        ctx.area.scrollTop = 0;
        carregar(alvo, signal, () => ctx.api(url, signal), r => {
            const nav = el('nav', { class: 'admin-pagination', 'aria-label': 'Páginas da seção' });
            if (pagina > 1) nav.append(botao('Anterior', () => pedir(pagina - 1)));
            if (pagina > 1 || r.mais) nav.append(el('span', {}, 'Página ' + pagina));
            if (r.mais) nav.append(botao('Próxima', () => pedir(pagina + 1)));
            return el('div', { class: 'ficha-pilha' }, exibir(r, { ...ctx, signal }), nav.childElementCount ? nav : null);
        });
    }
    if (filtros) {
        function aplicar() {
            const dados = Object.fromEntries(new FormData(filtros));
            parametros = {};
            for (const [k,v] of Object.entries(dados)) {
                if (!v) continue;
                if (k === 'inicio' || k === 'fim') {
                    const d = new Date(v + 'T00:00:00');
                    if (k === 'fim') d.setDate(d.getDate() + 1);
                    parametros[k] = d.toISOString();
                } else parametros[k] = v;
            }
            pedir(1);
        }
        filtros.onsubmit = e => { e.preventDefault(); aplicar(); };
        filtros.onchange = e => { if (e.target.tagName === 'SELECT') filtros.requestSubmit(); };
        aplicar();
    } else pedir(1);
    return el('div', { class: 'ficha-pilha' }, filtros, alvo);
}
