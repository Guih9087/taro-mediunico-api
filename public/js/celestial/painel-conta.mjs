import { requisitar } from './api.mjs';
import { el, data, dinheiro, carregar } from './ui.mjs';
const botao=(texto,onClick)=>el('button',{type:'button',class:'button button-outline button-small',onClick},texto);
export function atalhos(itens) {
    return el('nav',{class:'actions atalhos','aria-label':'Atalhos do painel'},itens.map(([nome,id])=>botao(nome,()=>{
        const alvo=document.getElementById(id);
        if (!alvo) return;
        if (alvo.tagName==='DETAILS') alvo.open=true;
        const foco=alvo.querySelector('summary,h2,h3') || alvo;
        if (foco.tagName!=='SUMMARY') foco.tabIndex=-1;
        foco.focus({preventScroll:true});
        alvo.scrollIntoView({block:'start'});
    })));
}
const tipos={CREDITO_DEMO:'Crédito de demonstração',CREDITO_PAGAMENTO:'Pagamento',
    DEBITO_CONSULTA:'Reserva de consulta',ESTORNO_CONSULTA:'Estorno de consulta'};
export function extrato(signal) {
    const alvo=el('div'), painel=el('details',{class:'panel-section oferta'},el('summary',{},'Movimentações da carteira'),alvo);
    let anterior;
    function buscar(pagina=1) {
        anterior?.abort();
        if (!painel.open) return;
        anterior=new AbortController();
        const atual=AbortSignal.any([signal,anterior.signal]);
        carregar(alvo,atual,()=>requisitar('/clientes/movimentos?pagina='+pagina,{auth:true,signal:atual}),r=>
            el('div',{},r.dados.length?r.dados.map(m=>el('article',{class:'movimento'},
                el('div',{},el('strong',{},tipos[m.tipo]),el('small',{},data(m.criadoEm)+(m.idConsulta?' · #'+m.idConsulta:''))),
                el('strong',{},dinheiro(m.valorCentavos/100)))):el('p',{},r.persistente?'Nenhuma movimentação.':'Extrato indisponível no modo demonstração.'),
                el('div',{class:'actions'},pagina>1?botao('Anterior',()=>buscar(pagina-1)):null,r.mais?botao('Próxima',()=>buscar(pagina+1)):null)));
    }
    painel.addEventListener('toggle',()=>buscar());
    window.addEventListener('consultas-alteradas',()=>buscar(),{signal});
    return painel;
}

function tempo(ms) {
    if (ms===null) return 'Sem medição';
    return Math.floor(ms/3600000)+' h '+Math.floor(ms/60000)%60+' min '+Math.floor(ms/1000)%60+' s';
}
export function desempenho(signal) {
    const alvo=el('section',{id:'desempenho',class:'panel-section'});
    let controle;
    function atualizar() {
        controle?.abort();controle=new AbortController();
        const atual=AbortSignal.any([signal,controle.signal]);
        carregar(alvo,atual,()=>requisitar('/tarologos/indicadores',{auth:true,signal:atual}),r=>
            el('div',{},el('h2',{},'Atendimentos finalizados'),
                el('div',{class:'metrics'},[
                    ['Consultas',r.finalizadas],['Tempo registrado',tempo(r.tempoMs)],
                    ['Tempo faturável',tempo(r.faturavelMs)],
                    ['Cobrado dos clientes',r.cobradoCentavos==null?'Sem registro':dinheiro(r.cobradoCentavos/100)]
                ].map(([nome,v])=>el('article',{class:'metric'},el('p',{},nome),el('strong',{},v)))),
                el('small',{},r.medidas+' com tempo medido · '+r.cobrancas+' com valor confirmado. O total cobrado não representa ganhos líquidos.')));
    }
    window.addEventListener('consultas-alteradas',atualizar,{signal});
    atualizar();
    return alvo;
}
