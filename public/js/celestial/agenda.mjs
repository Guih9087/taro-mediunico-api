import { el, aviso, carregar, envio } from './ui.mjs';
import { requisitar } from './api.mjs';

const zona = Intl.DateTimeFormat().resolvedOptions().timeZone;
const dias = ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const pad = n=>String(n).padStart(2,'0');
const data = d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const hora = n=>pad(Math.floor(n/60))+':'+pad(n%60);
const minutos = s=>Number(s.slice(0,2))*60+Number(s.slice(3));
const botao = (texto,onClick)=>el('button',{type:'button',class:'button button-outline button-small',onClick},texto);
const opcao = (texto,value,selected=false)=>el('option',{value,selected},texto);
const rotulo = (texto,input)=>el('label',{},texto,input);

export function calendario(id,signal,duracao,escolher) {
    const inicio = el('input',{type:'date',value:data(new Date()),required:true});
    const vista = el('select',{},opcao('Dia','dia'),opcao('Semana','semana',true),opcao('Mês','mes'));
    const resultado = el('div',{class:'agenda-resultado'});
    const painel = el('details',{class:'agenda oferta'},el('summary',{},'Próximos horários'),
        el('p',{},'Horários no seu fuso · '+zona+' · '+(duracao?'Escolha a duração antes de consultar.':'Janelas de 30 minutos.')),
        el('div',{class:'agenda-linha'},rotulo('Data',inicio),rotulo('Período',vista)),resultado);
    let anterior;
    function buscar() {
        anterior?.abort();
        if (!painel.open || signal.aborted) return;
        const minutos = duracao?Number(duracao.value):30;
        if (!inicio.value || !Number.isInteger(minutos) || minutos<10 || minutos>240)
            return resultado.replaceChildren(aviso('Confira a data e a duração.'));
        const de = new Date(inicio.value+'T00:00');
        if (vista.value==='mes') de.setDate(1);
        const ate = new Date(de);
        if (vista.value==='mes') ate.setMonth(de.getMonth()+1);
        else ate.setDate(de.getDate()+(vista.value==='dia'?1:7));
        const q = new URLSearchParams({inicio:de.toISOString(),fim:ate.toISOString(),duracao:minutos});
        anterior = new AbortController();
        const atual = AbortSignal.any([signal,anterior.signal]);
        carregar(resultado,atual,()=>requisitar('/tarologos/'+id+'/horarios?'+q,{auth:true,signal:atual}),lista=>{
            const grupos = new Map();
            for (const item of lista) {
                const d = data(new Date(item.inicio));
                if (!grupos.has(d)) grupos.set(d,[]);
                grupos.get(d).push(item);
            }
            const grade = el('div',{class:'agenda-dias'});
            const horarios = el('div',{class:'actions agenda-horas','aria-live':'polite'});
            let primeiro;
            for (const d=new Date(de);d<ate;d.setDate(d.getDate()+1)) {
                const itens = grupos.get(data(d)) || [];
                const livres = itens.filter(i=>!i.ocupado).length;
                const nome = d.toLocaleDateString('pt-BR',{weekday:'short',day:'numeric',month:'short'});
                const abrir = ()=>{
                    for (const b of grade.children) b.setAttribute('aria-pressed',String(b===dia));
                    horarios.replaceChildren(el('strong',{},nome),...itens.map(({inicio,ocupado})=>{
                        const texto = new Date(inicio).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZoneName:'shortOffset'});
                        if (ocupado || !escolher) return el('span',{class:'badge'},texto+(ocupado?' · Ocupado':''));
                        return botao(texto,()=>{escolher(inicio);painel.open=false;painel.querySelector('summary').focus();});
                    }));
                };
                const dia = botao(nome+' · '+livres+' livres',abrir);
                dia.disabled=!itens.length;
                if (!primeiro && livres) primeiro=abrir;
                grade.append(dia);
            }
            primeiro?.();
            return el('div',{},grade,primeiro?null:aviso('Sem horários livres no período.'),horarios);
        });
    }
    painel.addEventListener('toggle',buscar);
    for (const input of [inicio,vista,duracao]) input?.addEventListener('change',buscar);
    return painel;
}

export function agendaProfissional(id,signal) {
    const bloco=el('details',{class:'panel-section oferta agenda'},el('summary',{},'Minha agenda'));
    const alvo=el('div');
    bloco.append(alvo);
    bloco.addEventListener('toggle',()=>{
        if (!bloco.open) return;
        carregar(alvo,signal,()=>requisitar('/tarologos/agenda',{auth:true,signal}),({agenda})=>{
            const ativa=el('input',{type:'checkbox',checked:agenda?.ativa});
            const fuso=el('select',{},[...new Set([zona,agenda?.fuso,'UTC',...Intl.supportedValuesOf('timeZone')].filter(Boolean))]
                .map(v=>opcao(v,v,v===(agenda?.fuso || zona))));
            const form=el('form',{class:'celestial-form'},rotulo('Fuso dos intervalos',fuso),
                el('label',{class:'check-field'},ativa,'Restringir atendimento aos períodos informados'),
                el('small',{},'Use duas faixas para fazer uma pausa. Bloqueios prevalecem até sobre aberturas extras. Nenhuma edição cancela reservas.'));
            const grupos = {};
            for (const chave of ['semanal','excecoes']) {
                const semana=chave==='semanal', linhas=el('div');
                function adicionar(r={}) {
                    const quando=semana?el('select',{},dias.map((nome,i)=>opcao(nome,i,i===r.dia))):
                        el('input',{type:'date',required:true,value:r.data || data(new Date())});
                    const abrir=el('select',{},opcao('Bloquear','nao'),opcao('Abrir horário extra','sim',r.abrir));
                    const inicio=el('input',{type:'time',required:true,value:hora(r.inicio??540)});
                    const fim=el('input',{type:'time',required:true,value:hora((r.fim??1080)%1440)});
                    const linha=el('div',{class:'agenda-linha'},rotulo('Dia',quando),semana?null:rotulo('Ação',abrir),
                        rotulo('Das',inicio),rotulo('Até (00:00 encerra o dia)',fim),botao('Remover',()=>linha.remove()));
                    linha.ler=()=>({...(semana?{dia:Number(quando.value)}:{data:quando.value,abrir:abrir.value==='sim'}),
                        inicio:minutos(inicio.value),fim:minutos(fim.value)||1440});
                    linhas.append(linha);
                }
                for (const r of agenda?.[chave] || []) adicionar(r);
                grupos[chave]=()=>Array.from(linhas.children,l=>l.ler());
                form.append(el('h3',{},semana?'Semana habitual':'Datas especiais'),linhas,
                    botao(semana?'Adicionar faixa semanal':'Adicionar exceção',()=>adicionar()));
            }
            const grade=el('div',{},calendario(id,signal));
            envio(form,'Salvar agenda',async (_,retorno)=>{
                const body={ativa:ativa.checked,fuso:fuso.value,semanal:grupos.semanal(),excecoes:grupos.excecoes()};
                if ([...body.semanal,...body.excecoes].some(r=>r.fim<=r.inicio)) throw Error('O fim deve ser após o início.');
                await requisitar('/tarologos/agenda',{method:'PUT',body,auth:true,signal});
                retorno.replaceChildren(aviso('Agenda salva.','sucesso'));
                grade.replaceChildren(calendario(id,signal));
            });
            return el('div',{},grade,form);
        });
    },{once:true});
    return bloco;
}
