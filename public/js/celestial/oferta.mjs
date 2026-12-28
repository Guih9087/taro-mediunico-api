import { el, campo } from './ui.mjs';
import { opcoes } from './opcoes-oferta.mjs';

const titulos = { idiomas:'Idiomas de atendimento', areas:'Áreas de especialidade', metodos:'Métodos por baralho' };
export function editarOferta(form, oferta) {
    const bloco = el('details',{class:'oferta'},el('summary',{},'Experiência, idiomas e métodos de tiragem'));
    bloco.id = form.id+'-oferta';
    bloco.append(el('p',{class:'field-hint'},'Informações opcionais e públicas. Marque somente os métodos que oferece.'));
    campo(bloco,'anos','Anos completos de experiência',{type:'number',min:0,max:100,step:1,valor:oferta?.anos ?? ''});
    for (const [k,lista] of Object.entries(opcoes)) {
        bloco.append(el('fieldset',{},el('legend',{},titulos[k]),lista.map(v=>{
            const value = v.id || v;
            return el('label',{class:'check-field'},el('input',{type:'checkbox',name:k,value,
                checked:oferta?.[k]?.includes(value)}),v.nome || v);
        })));
    }
    bloco.addEventListener('invalid',()=>{bloco.open=true;},true);
    form.append(bloco);
}
export function lerOferta(dados) {
    const anos = dados.get('anos');
    const oferta = {anos:anos ? Number(anos) : null};
    for (const k of Object.keys(opcoes)) oferta[k] = dados.getAll(k);
    for (const metodo of oferta.metodos) {
        const deck = document.getElementById('baralho-'+metodo.split('/')[0]);
        if (deck && !deck.checked) throw Error('Marque também o baralho correspondente ao método escolhido.');
    }
    return oferta;
}
export function resumoOferta(o) {
    if (!o) return null;
    const linhas = [];
    if (o.anos != null) linhas.push(o.anos===0?'Menos de um ano de experiência':o.anos+' ano'+(o.anos===1?'':'s')+' de experiência');
    for (const [k,lista] of Object.entries(opcoes)) {
        const nomes = lista.filter(v=>o[k]?.includes(v.id || v)).map(v=>v.nome || v);
        if (nomes.length) linhas.push(titulos[k]+' · '+nomes.join(', '));
    }
    return linhas.length ? el('div',{class:'oferta-resumo'},linhas.map(l=>el('p',{},l))) : null;
}
export function filtrarCatalogo(dados, renderizar) {
    const filtros = el('div',{class:'oferta-filtros'});
    const resultado = el('div');
    const anos = el('input',{type:'number',min:0,max:100,placeholder:'Qualquer'});
    filtros.append(el('label',{},'Anos mínimos',anos));
    const controles = Object.entries(opcoes).map(([k,lista])=>{
        const seletor = el('select',{},el('option',{value:''},'Todos'),lista.map(v=>el('option',{value:v.id || v},v.nome || v)));
        filtros.append(el('label',{},titulos[k],seletor));
        return [k,seletor];
    });
    function atualizar() {
        const parte = dados.filter(({oferta:o})=>(!anos.value || (o?.anos!=null && o.anos>=anos.valueAsNumber)) &&
            controles.every(([k,s])=>!s.value || o?.[k]?.includes(s.value)));
        resultado.replaceChildren(parte.length?renderizar(parte):el('p',{role:'status'},'Nenhum perfil corresponde aos filtros.'));
    }
    filtros.addEventListener('input',atualizar);
    atualizar();
    return el('div',{},filtros,resultado);
}
