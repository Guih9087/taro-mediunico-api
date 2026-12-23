import { el, campo, confirmarAcao } from './ui.mjs';

function lixeira() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const linha = document.createElementNS(svg.namespaceURI, 'path');
    linha.setAttribute('d', 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7');
    svg.append(linha);
    return svg;
}
export function listaCorrecoes(form, decisao, itens, signal) {
    const lista = el('div', { class: 'correcao-lista' });
    const adicionar = el('button', { class: 'button button-outline button-small', type: 'button', onClick: () => incluir(true) }, '＋ Adicionar outro item');
    const grupo = el('div', { class: 'correcao-grupo' }, lista, adicionar);
    form.append(grupo);
    const motivo = campo(form, 'motivo', 'Motivo para o candidato (obrigatório em correção ou recusa)', { type: 'textarea', maxlength: 500 });
    const seletores = () => [...lista.querySelectorAll('select')];
    const valores = () => decisao.value === 'CORRECAO' ? seletores().map(n => n.value).filter(Boolean) : [];
    function validar() {
        grupo.hidden = decisao.value !== 'CORRECAO';
        motivo.required = ['CORRECAO','RECUSADO'].includes(decisao.value);
        adicionar.disabled = lista.childElementCount >= Object.keys(itens).length;
        const enviar = form.querySelector('[type=submit]');
        if (enviar && !form.hasAttribute('aria-busy')) enviar.disabled = !decisao.value ||
            (!grupo.hidden && !valores().length) || (motivo.required && !motivo.value.trim());
    }
    function numerar() {
        [...lista.children].forEach((linha, i) => {
            linha.querySelector('span').textContent = 'Item ' + (i + 1);
            linha.querySelector('button').setAttribute('aria-label', 'Remover item ' + (i + 1));
        });
        validar();
    }
    function incluir(focar) {
        const select = el('select', {}, el('option', { value: '' }, 'Escolha o que corrigir'),
            Object.entries(itens).map(([value, nome]) => el('option', { value }, nome)));
        const remover = el('button', { type: 'button', class: 'correcao-remover', onClick: async () => {
            if (select.value && !await confirmarAcao('Remover este item?', itens[select.value] +
                ' será retirado desta solicitação. O motivo e os demais itens serão mantidos.', signal, 'Remover')) return;
            const indice = seletores().indexOf(select);
            linha.remove();
            numerar();
            const atuais = seletores();
            (atuais[indice] ?? atuais.at(-1) ?? adicionar).focus();
        } }, lixeira(), 'Remover');
        const linha = el('div', { class: 'correcao-linha' }, el('label', {}, el('span'), select), remover);
        lista.append(linha);
        numerar();
        if (focar) select.focus();
    }
    form.addEventListener('input', validar);
    form.addEventListener('change', validar);
    incluir(false);
    return { validar, valores };
}
