import { el, aviso, carregar, campo, envio } from './ui.mjs';
import { requisitar } from './api.mjs';
import { sessao } from './session.mjs';

const opcoes = (name, itens) => el('select',{name, required:true,'aria-label':name},
    itens.map(([value,texto])=>el('option',{value},texto)));
function avaliar(idConsulta, signal, atualizar) {
    const form = el('form',{class:'celestial-form',id:'nota-'+idConsulta},
        el('fieldset',{},el('legend',{},'Como foi a experiência?'),
            [1,2,3,4,5].map(n=>el('label',{class:'check-field'},
                el('input',{type:'radio',name:'nota',value:n,required:true}),n+' ★'))));
    campo(form,'comentario','Comentário público opcional',{type:'textarea',maxlength:2000,rows:3});
    form.append(el('small',{},'Não inclua nomes, contatos ou assuntos da consulta.'));
    envio(form,'Enviar avaliação',async dados=>{
        await requisitar('/avaliacoes',{method:'POST',auth:true,signal,body:{
            idConsulta,nota:Number(dados.get('nota')),comentario:dados.get('comentario')
        }});
        if (!signal.aborted) atualizar();
    });
    return el('details',{},el('summary',{},'Avaliar consulta #'+idConsulta),form);
}
export function reputacao(tipo, signal, id) {
    const publico = tipo==='PUBLICO', admin = tipo==='ADMIN', cliente = tipo==='CLIENTE';
    const titulo = publico?'Reputação':admin?'Denúncias de avaliações':cliente?'Minhas avaliações':'Avaliações recebidas';
    const alvo = el('div'), retorno = el('div',{role:'status'});
    const rota = publico?'tarologo/'+id:admin?'denuncias':'minhas';
    function item(a) {
        const card = el('article',{class:'form-card'},el('strong',{},'★'.repeat(a.nota)),
            cliente ? el('p',{},'Consulta #'+a.idConsulta+' · '+a.estado.toLowerCase()) : null,
            el('p',{class:'bio'},a.comentario || 'Sem comentário público.'));
        if (admin || (publico && a.denunciavel && ['CLIENTE','TAROLOGO'].includes(sessao.ler()?.usuario.tipo))) {
            const form = el('form',{class:'celestial-form'},
                admin ? el('p',{},'Denúncia #'+a.id+' · '+a.motivo.toLowerCase()) : null,
                admin ? opcoes('decisao',[['','Escolha a decisão'],['OCULTO','Ocultar comentário'],['MANTIDO','Manter comentário']]) :
                    opcoes('motivo',[['','Escolha o motivo'],['OFENSA','Ofensa'],['PRIVACIDADE','Dados pessoais'],['SPAM','Spam']]));
            envio(form,admin?'Confirmar decisão':'Enviar denúncia',async dados=>{
                await requisitar('/avaliacoes/'+a.id+(admin?'/moderar':'/denunciar'),
                    {method:'POST',auth:true,signal,body:Object.fromEntries(dados)});
                if (!signal.aborted) {
                    retorno.textContent = admin?'Decisão registrada.':'Denúncia encaminhada.';
                    carregarPagina(1);
                }
            });
            card.append(el('details',{},el('summary',{},admin?'Revisar comentário':'Denunciar comentário'),form));
        }
        return card;
    }
    function carregarPagina(pagina) {
        carregar(alvo,signal,()=>requisitar('/avaliacoes/'+rota+'?pagina='+pagina,{auth:!publico,signal}),r=>{
            const botao = (texto,n)=>el('button',{type:'button',class:'button button-outline button-small',onClick:()=>carregarPagina(n)},texto);
            return el('div',{},cliente ? r.pendentes.map(c=>avaliar(c.id,signal,()=>carregarPagina(1))) : null,
                admin ? el('p',{},r.totalAvaliacoes+' para revisar') : r.totalAvaliacoes ?
                    el('div',{},el('strong',{},r.mediaNotas+' de 5 · '+r.totalAvaliacoes+(r.totalAvaliacoes===1?' avaliação':' avaliações')),
                        el('p',{},r.distribuicao.map((q,i)=>(i+1)+' ★ ('+q+')').join(' · '))) : aviso('Ainda sem avaliações.'),
                r.avaliacoes.map(item),
                el('div',{class:'actions'},pagina>1?botao('Anterior',pagina-1):null,r.mais?botao('Próxima',pagina+1):null));
        });
    }
    const painel = el('details',{class:'panel-section oferta'},el('summary',{},titulo),retorno,alvo);
    painel.addEventListener('toggle',()=>{if(painel.open) carregarPagina(1);});
    return painel;
}
