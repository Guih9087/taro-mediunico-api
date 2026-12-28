import { el, aviso, carregar, link } from './ui.mjs';
import { requisitar } from './api.mjs';

export const listarFavoritos = signal => requisitar('/clientes/favoritos',{auth:true,signal});
export function favorito(id, selecionados, signal, atualizar) {
    const retorno = el('span',{role:'status'});
    const botao = el('button',{type:'button',class:'button button-outline button-small',onClick:async()=>{
        if (botao.disabled) return;
        botao.disabled=true;
        const retirar = selecionados.has(id);
        try {
            await requisitar('/clientes/favoritos/'+id,{auth:true,method:retirar?'DELETE':'PUT',signal});
            if (signal.aborted) return;
            if (retirar) selecionados.delete(id); else selecionados.add(id);
            renderizar();
            retorno.textContent = retirar?'Removido dos favoritos.':'Salvo nos favoritos.';
            atualizar?.();
        } catch (e) {
            if (!signal.aborted) retorno.replaceChildren(aviso(e.message,'erro'));
        } finally { botao.disabled=false; }
    }});
    function renderizar() {
        botao.setAttribute('aria-pressed',String(selecionados.has(id)));
        botao.textContent=selecionados.has(id)?'♥ Remover dos favoritos':'♡ Favoritar';
    }
    renderizar();
    return el('div',{class:'favorito'},botao,retorno);
}
export function favoritos(signal) {
    const lista = el('div');
    carregar(lista,signal,()=>listarFavoritos(signal),itens=>{
        const ids=new Set(itens.map(t=>t.id));
        const conteudo = el('div');
        function renderizar() {
            if (!ids.size) return conteudo.replaceChildren(link('Encontrar profissionais','#/catalogo','text-link'));
            conteudo.replaceChildren(...itens.filter(t=>ids.has(t.id)).map(t=>
                el('article',{class:'form-card'},t.ativo?link(t.nome,'#/profissional/'+t.id,'text-link'):
                    el('strong',{},'Perfil fora do catálogo'),
                el('p',{},t.disponivel?'Disponível':'Indisponível no momento'),favorito(t.id,ids,signal,renderizar))));
        }
        renderizar();
        return conteudo;
    });
    return el('section',{class:'panel-section',id:'favoritos'},el('h2',{},'Meus favoritos'),lista);
}
