import { el, aviso, data } from './ui.mjs';
import { requisitar } from './api.mjs';
import { sessao } from './session.mjs';

const textos = {
    AGENDADO:'Consulta agendada', CANCELADO:'Consulta cancelada', FINALIZADO:'Consulta finalizada',
    EM_ANDAMENTO:'Consulta em andamento', PROXIMA:'Sua consulta começa em até 15 minutos',
    PRONTO:'Profissional pronto para atender', AVALIACAO:'Você recebeu uma avaliação',
    ENVIADO:'Candidatura enviada', CORRECAO:'Confira as correções solicitadas na candidatura',
    APROVADO:'Sua candidatura foi aprovada', RECUSADO:'Sua candidatura foi recusada',
    REVOGACAO:'Sessões encerradas', SENHA_ALTERADA:'Senha alterada', EMAIL_ALTERADO:'E-mail alterado',
    CELULAR_ALTERADO:'Celular alterado', LOGIN_FALHOU:'Tentativa de entrada sem sucesso',
    RECUPERACAO_CONCLUIDA:'Senha redefinida'
};
export function notificacoes(signal) {
    const contador=el('span',{role:'status'}), itens=el('div'), mensagem=el('div',{role:'status'});
    const titulo=el('summary',{},el('span',{'aria-hidden':'true'},'🔔 '),'Notificações ',contador);
    const raiz=el('details',{class:'panel-section oferta avisos',id:'notificacoes'},titulo,mensagem,itens);
    const token=sessao.ler()?.token;
    let carregadaEm=0, pagina=1, temporizador, proximo, socket, fila, lendo=false;
    function atualizar() {
        clearTimeout(temporizador);
        if (!signal.aborted) temporizador=setTimeout(buscar,80);
    }
    async function marcar(id) {
        if (lendo) return;
        lendo=true;
        try {
            await requisitar('/auth/notificacoes/'+id+'/lida',{auth:true,signal,method:'POST',body:{}});
            atualizar();
        } catch(e) { if (!signal.aborted) mensagem.replaceChildren(aviso(e.message,'erro')); }
        finally { lendo=false; }
    }
    const botao=(texto,onClick)=>el('button',{class:'button button-small button-outline',type:'button',onClick},texto);
    async function buscar() {
        if (signal.aborted || token!==sessao.ler()?.token) return;
        fila?.abort();
        fila=new AbortController();
        const atual=AbortSignal.any([fila.signal,signal]);
        try {
            const r=await requisitar('/auth/notificacoes?pagina='+pagina,{auth:true,signal:atual});
            if (atual.aborted || token!==sessao.ler()?.token) return;
            carregadaEm=Date.now();
            clearTimeout(proximo);
            if (r.proxima) proximo=setTimeout(atualizar,Math.max(1000,Math.min(2147483647,Date.parse(r.proxima)-Date.now()+500)));
            contador.textContent='('+r.naoLidas+' não lidas)';
            mensagem.replaceChildren();
            const mudar=n=>{pagina=n;atualizar();titulo.focus();};
            itens.replaceChildren(el('div',{},r.naoLidas?botao('Marcar todas como lidas',()=>marcar('todas')):null,
                r.itens.length ? r.itens.map(n=>el('article',{class:'seg-evento'},
                    el(n.lida?'span':'strong',{},textos[n.tipo] || 'Atualização da conta'),
                    el('small',{},data(n.quando)),n.lida?null:botao('Marcar como lida',()=>marcar(n.id)))) :
                    el('p',{},'Nenhuma notificação nesta página.'),
                el('div',{class:'actions'},pagina>1?botao('Anterior',()=>mudar(pagina-1)):null,
                    r.mais?botao('Próxima',()=>mudar(pagina+1)):null)));
        } catch(e) { if(!atual.aborted) mensagem.replaceChildren(aviso(e.message,'erro'),botao('Atualizar',atualizar)); }
    }
    atualizar();
    import('/socket.io/socket.io.esm.min.js').then(({io})=>{
        if (signal.aborted) return;
        socket=io({forceNew:true,auth:{token},reconnectionAttempts:4});
        socket.on('notificacoes_alteradas',atualizar);
        socket.io.on('reconnect',atualizar);
    }).catch(()=>{ /* A leitura por HTTP continua disponível. */ });
    window.addEventListener('focus',atualizar,{signal});
    raiz.addEventListener('toggle',()=>{if(raiz.open && Date.now()-carregadaEm>5000) atualizar();});
    signal.addEventListener('abort',()=>{clearTimeout(temporizador);clearTimeout(proximo);socket?.disconnect();},{once:true});
    return raiz;
}
