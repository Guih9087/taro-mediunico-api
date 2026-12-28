import { el, aviso, carregar, data } from './ui.mjs';
import { requisitar } from './api.mjs';

const rotulos = {
    CONTA:'Conta', ACESSO:'Acesso', SESSAO:'Sessões', ADMIN:'Administração',
    INFORMATIVO:'Informativo', ATENCAO:'Atenção', CRITICO:'Crítico', SUCESSO:'Sucesso', NEGADO:'Negado',
    LOGIN:'Entrada na conta', LOGIN_FALHOU:'Falha ao entrar', LOGOUT:'Saída da conta',
    EXPIRACAO:'Sessão expirada', REVOGACAO:'Encerramento de sessões', CONTA_CRIADA:'Conta criada',
    RECUPERACAO_SOLICITADA:'Pedido de recuperação', RECUPERACAO_CONCLUIDA:'Senha redefinida',
    SENHA_ALTERADA:'Alteração de senha', EMAIL_ALTERADO:'E-mail alterado', CELULAR_ALTERADO:'Celular alterado',
    EMAIL_VERIFICADO:'E-mail confirmado', CELULAR_VERIFICADO:'Celular confirmado',
    ACESSO_NEGADO:'Acesso negado', EVENTOS_CRITICOS:'Eventos críticos',
    SOLICITACAO_TITULAR:'Pedido do titular', RISCO_ACESSO:'Risco de acesso indevido', SUPORTE_A_CONTA:'Suporte à conta'
};
const nome = k => rotulos[k] || k.replaceAll('_',' ').toLowerCase();
const quando = v => v ? data(v) : 'Sem registro';
const botao = (texto,onClick) => el('button',{type:'button',class:'button button-outline button-small',onClick},texto);
function escolha(titulo, campo, valores) {
    const select = el('select',{name:campo},el('option',{value:''},campo==='motivo'?'Escolha um motivo':'Todos'),
        valores.map(v=>el('option',{value:v},campo==='dias'? v+' dia'+(v==='1'?'':'s'):nome(v))));
    return el('label',{},titulo,select);
}
export function painelSeguranca(signal, api) {
    const admin = !!api;
    const raiz = el('section',{class:'seg-conta'});
    const conteudo = el('div',{class:'seg-corpo'});
    const filtros = el('div',{class:'seg-filtros'});
    const retorno = el('div',{role:'status'});
    const chamar = (url,sinal,opcoes) => admin ? api('sessoes'+url,sinal,opcoes) :
        requisitar('/auth/seguranca'+url,{auth:true,signal:sinal,...opcoes});
    let controle;
    function atualizar(antes) {
        controle?.abort();
        controle = new AbortController();
        const atual = AbortSignal.any([signal,controle.signal]);
        const busca = new URLSearchParams();
        for (const f of filtros.querySelectorAll('select')) if (f.value) busca.set(f.name,f.value);
        if (antes) busca.set('antes',antes);
        carregar(conteudo,atual,()=>chamar('?'+busca,atual),exibir);
    }
    function comando(texto,alvo) {
        const grupo = el('div',{class:'seg-comando'});
        const abrir = botao(texto,()=>{
            const motivo = admin ? escolha('Justificativa','motivo',['SOLICITACAO_TITULAR','RISCO_ACESSO','SUPORTE_A_CONTA']) : null;
            const cancelar = botao('Cancelar',()=>{grupo.replaceChildren(abrir); abrir.focus();});
            const confirmar = botao('Confirmar encerramento',async ()=>{
                const justificativa = motivo?.querySelector('select').value;
                if (admin && !justificativa) { motivo.querySelector('select').focus(); return; }
                confirmar.disabled = cancelar.disabled = true;
                try {
                    const r = await chamar('/revogar',signal,{method:'POST',body:{alvo,...(admin && {justificativa,confirmar:true})}});
                    if (signal.aborted) return;
                    retorno.textContent = 'Sessões encerradas: '+r.quantidade+'.';
                    atualizar();
                    retorno.focus();
                } catch(e) {
                    if (!signal.aborted) grupo.replaceChildren(aviso(e.message,'erro'),abrir);
                }
            });
            grupo.replaceChildren(el('strong',{},texto+'?'),...(motivo?[motivo]:[]),cancelar,confirmar);
            cancelar.focus();
        });
        grupo.append(abrir);
        return grupo;
    }
    function exibir(r) {
        const outras = r.sessoes.filter(s=>!s.atual);
        const linha = (titulo,valor) => el('div',{},el('span',{},titulo),el('strong',{},valor));
        return el('div',{class:'seg-pilha'},
            el('div',{class:'seg-resumo'},linha('Último acesso',quando(r.ultimoLogin)),
                linha('Última troca de senha',quando(r.ultimaSenha)),
                admin ? linha('Falhas em '+r.minutos+' min',r.falhas):null),
            admin ? el('div',{}, el('h4',{},'Alertas recentes'),
                r.alertas.length ? r.alertas.map(a=>el('p',{},nome(a.gravidade)+' · '+nome(a.tipo)+' ('+a.quantidade+')')) :
                    el('p',{},'Nenhum indicador atingiu o limite no período.')) : null,
            el('h4',{},'Sessões ativas ('+r.sessoes.length+')'),
            r.sessoes.map(s=>el('article',{class:'seg-sessao'},
                el('div',{},el('strong',{},s.navegador+' · '+s.sistema),s.atual ? el('span',{class:'seg-atual'},'Sessão atual'):null,
                    el('small',{},'Início '+quando(s.criadaEm)+' · Atividade '+quando(s.atividade)),
                    el('small',{},'Expira em '+quando(s.expiraEm))),
                s.atual ? null : comando('Encerrar sessão',s.id))),
            outras.length ? comando(admin?'Encerrar todas as sessões':'Encerrar outras sessões',admin?'todas':'outras'):null,
            el('h4',{},'Histórico de segurança'),
            r.eventos.length ? r.eventos.map(e=>el('article',{class:'seg-evento'},
                el('strong',{},nome(e.tipo)),el('small',{},quando(e.criadoEm)+' · '+nome(e.gravidade)+' · '+nome(e.resultado)),
                e.administradorId ? el('small',{},'Admin #'+e.administradorId+(e.motivo?' · '+nome(e.motivo):'')):null)) :
                el('p',{},'Nenhum registro para esta seleção.'),
            r.antes ? botao('Eventos anteriores',()=>atualizar(r.antes)):null,
            botao('Voltar aos mais recentes',()=>atualizar()));
    }
    if (admin) {
        filtros.append(escolha('Categoria','categoria',['ADMIN','SESSAO','ACESSO','CONTA']),
            escolha('Gravidade','gravidade',['INFORMATIVO','ATENCAO','CRITICO']),
            escolha('Período','dias',['1','7','30','90']),escolha('Resultado','resultado',['SUCESSO','NEGADO']));
        filtros.addEventListener('change',()=>atualizar());
    }
    retorno.tabIndex = -1;
    raiz.append(el('h3',{},'Segurança da conta'),filtros,retorno,conteudo);
    atualizar();
    return raiz;
}
