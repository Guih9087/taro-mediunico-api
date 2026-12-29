import { el,campo,envio,carregar,aviso,data } from './ui.mjs';
import { requisitar } from './api.mjs';

function cartao({nome,logo,destino}) {
    return el('div',{class:'patrocinio'},el('small',{},'Publicidade'),
        el('img',{alt:'',src:'data:image/png;base64,'+logo}),
        destino?el('a',{href:destino,target:'_blank',rel:'sponsored noopener noreferrer'},nome):el('strong',{},nome));
}
export function publicidade(signal,espaco) {
    if (!['inicio','catalogo'].includes(espaco)) return null;
    const alvo=el('aside',{class:'shell publicidade',hidden:true,'aria-label':'Publicidade'});
    requisitar('/tarologos/patrocinios?espaco='+espaco,{signal}).then(itens=>{
        if (!signal.aborted && itens.length) {
            alvo.append(...itens.map(cartao));
            alvo.hidden=false;
        }
    }).catch(()=>{ /* Falha opcional mantém o espaço oculto. */ });
    return alvo;
}
const local=d=>new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
export function vigencia(c, agora=Date.now()) {
    if (!c.ativo) return 'Inativa';
    if (agora < Date.parse(c.inicio)) return 'Agendada';
    return agora < Date.parse(c.fim) ? 'Dentro da vigência' : 'Encerrada';
}

function campanha(c, editar, signal) {
    const estado=el('strong',{class:'badge'});
    // Mantém o estado correto quando a Central fica aberta na mudança de período.
    let timer;
    function atualizar() {
        const agora=Date.now();
        estado.textContent=vigencia(c,agora);
        if (!c.ativo) return;
        const proximo=[c.inicio,c.fim].map(Date.parse).find(t=>t>agora);
        if (proximo) timer=setTimeout(atualizar,Math.min(proximo-agora,2147483647));
    }
    atualizar();
    if (timer) signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    const espacos=[c.inicial && 'Página inicial', c.catalogo && 'Catálogo'].filter(Boolean).join(' e ');
    return el('article',{class:'campanha'},cartao({...c,destino:null}),
        el('div',{},estado,
            el('p',{},el('time',{datetime:c.inicio},data(c.inicio)), ' até ', el('time',{datetime:c.fim},data(c.fim))),
            el('p',{class:'muted'},espacos+' · Ordem '+c.ordem+' · #'+c.id)),
        el('button',{type:'button',class:'button button-outline button-small',
            'aria-label':'Editar '+c.nome+' #'+c.id,onClick:()=>editar(c)},'Editar '+c.nome));
}
export function patrocinadores(signal) {
    const rota='/admin/patrocinadores', lista=el('div'), editor=el('div');
    const painel=el('details',{id:'patrocinadores',class:'panel-section'},el('summary',{},'Patrocinadores'),
        el('button',{class:'button button-outline',onClick:()=>editar()},'Nova campanha'),editor,lista);
    let controle;
    function buscar(p=1) {
        controle?.abort();
        controle=new AbortController();
        const atual=AbortSignal.any([signal,controle.signal]);
        carregar(lista,atual,()=>requisitar(rota+'?pagina='+p,{signal:atual,auth:true}),r=>
            el('div',{},el('p',{class:'muted'},'Horários locais. A exibição depende do espaço e da ordem de cada campanha.'),
                r.itens.map(c=>campanha(c,editar,atual)),
                el('div',{class:'actions'},p>1?el('button',{class:'button',onClick:()=>buscar(p-1)},'Voltar'):null,
                r.mais?el('button',{class:'button',onClick:()=>buscar(p+1)},'Mais campanhas'):null)));
    }
    function editar(c={}) {
        const f=el('form',{id:'campanha',class:'form-card'},el('h3',{},c.id?'Editar campanha':'Nova campanha'));
        const nome=campo(f,'nome','Nome',{required:true,maxlength:80,valor:c.nome});
        const destino=campo(f,'destino','Endereço HTTPS',{type:'url',required:true,maxlength:1024,pattern:'https://.+',valor:c.destino});
        const inicio=campo(f,'inicio','Início local',{type:'datetime-local',required:true,valor:local(c.id?new Date(c.inicio):new Date())});
        const fim=campo(f,'fim','Encerramento local',{type:'datetime-local',required:true,valor:c.id?local(new Date(c.fim)):''});
        const ordem=campo(f,'ordem','Ordem de exibição',{type:'number',required:true,min:0,max:9999,valor:c.ordem??0});
        const inicial=campo(f,'inicial','Página inicial',{type:'checkbox',checked:c.inicial});
        const catalogo=campo(f,'catalogo','Catálogo',{type:'checkbox',checked:c.catalogo});
        const ativo=campo(f,'ativo','Ativar durante o período',{type:'checkbox',checked:c.ativo});
        const arquivo=campo(f,'logo','Logotipo PNG · até 512 × 256 e 9 KiB',{type:'file',accept:'image/png',required:!c.id});
        const previa=el('div',{'aria-live':'polite'});
        f.append(previa);
        let logo=c.logo;
        function mostrar() { previa.replaceChildren(...(logo?[cartao({nome:nome.value,logo})]:[])); }
        arquivo.addEventListener('change',async()=>{
            const file=arquivo.files[0];
            logo=file?null:c.logo;
            mostrar();
            if (!file) return;
            if (file.size>9216 || file.type!=='image/png') return previa.append(aviso('Confira formato e tamanho.'));
            const bytes=new Uint8Array(await file.arrayBuffer());
            if (file===arquivo.files[0]) { logo=btoa(String.fromCharCode(...bytes));mostrar(); }
        });
        nome.addEventListener('input',mostrar);
        mostrar();
        envio(f,'Salvar campanha',async()=>{
            if (!logo) throw Error('Escolha um logotipo válido.');
            const espacos=['inicio','catalogo'].filter((_,i)=>[inicial,catalogo][i].checked);
            if (!espacos.length || inicio.value>=fim.value) throw Error('Confira período e espaços.');
            const body={nome:nome.value,destino:destino.value,logo,ordem:Number(ordem.value),ativo:ativo.checked,espacos,
                inicio:new Date(inicio.value).toISOString(),fim:new Date(fim.value).toISOString()};
            await requisitar(rota+(c.id?'/'+c.id:''),{auth:true,signal,method:c.id?'PUT':'POST',body});
            if (editor.contains(f)) editor.replaceChildren(aviso('Campanha salva.'));
            buscar();
        });
        editor.replaceChildren(f);
        nome.focus();
    }
    painel.addEventListener('toggle',()=>painel.open?buscar():controle?.abort());
    return painel;
}
