import { requisitar } from './api.mjs';
import { sessao } from './session.mjs';
import { el, dinheiro, data, selo, carregar, vazio, aviso, confirmarAcao, link } from './ui.mjs';

export function acoesConsulta(c, tipo, agora = Date.now()) {
    if (tipo === 'CLIENTE') return c.status === 'AGENDADO' ? [{ status: 'CANCELADO', texto: 'Cancelar consulta' }] : [];
    if (tipo !== 'TAROLOGO') return [];
    if (c.status === 'EM_ANDAMENTO') return [{ status: 'FINALIZADO', texto: 'Finalizar consulta' }];
    return c.status === 'AGENDADO' ? [{ status: 'CANCELADO', texto: 'Cancelar consulta' },
        { status: 'EM_ANDAMENTO', texto: 'Iniciar consulta', desabilitada: !Number.isFinite(new Date(c.dataHora).getTime()) || new Date(c.dataHora).getTime() > agora }] : [];
}

export function consultas(signal) {
    const tipo = sessao.ler()?.usuario.tipo;
    const alvo = el('div', { class: 'consultas-list' }), mensagem = el('div', { 'aria-live': 'polite' });
    let controle, ocupado = false, grupo='ativas', pagina=1;
    const mudar = (g,n=1)=>{grupo=g;pagina=n;atualizar();};
    const botao = (texto,onClick)=>el('button',{type:'button',class:'button button-small button-outline',onClick},texto);
    const ativas=botao('Próximas e em curso',()=>mudar('ativas'));
    const anteriores=botao('Histórico',()=>mudar('historico'));
    const atualizar = () => {
        if (signal.aborted) return;
        controle?.abort(); controle = new AbortController(); const atual = controle.signal;
        ativas.setAttribute('aria-pressed',String(grupo==='ativas'));
        anteriores.setAttribute('aria-pressed',String(grupo==='historico'));
        const url='/consultas/minhas?grupo='+grupo+'&pagina='+pagina;
        return carregar(alvo, atual, () => requisitar(url, { auth: true, signal: atual }), ({dados,mais}) => {
        if (!Array.isArray(dados)) throw new Error('Não foi possível interpretar suas consultas.');
        if (!dados.length && pagina===1) return vazio(grupo==='ativas'?'Sem consultas ativas':'Sem histórico',
            grupo==='ativas'?'Os próximos encontros aparecerão aqui.':'As consultas finalizadas e canceladas aparecerão aqui.');
        return el('div', {}, dados.map((c,indice) => {
            const acoes = el('div', { class: 'actions appointment-actions' });
            acoes.append(link(['AGENDADO', 'EM_ANDAMENTO'].includes(c.status) ? 'Abrir sala' : 'Ver atendimento', '#/atendimento/' + c.id, 'button button-small'));
            for (const acao of acoesConsulta(c, tipo)) {
                acoes.append(el('button', { type: 'button', class: 'button button-outline button-small', disabled: acao.desabilitada,
                    title: acao.desabilitada ? 'Disponível a partir do horário agendado. Atualize a lista nesse horário.' : undefined,
                    'aria-label': `${acao.texto} #${c.id}`, onClick: async () => {
                        if (ocupado || signal.aborted) return;
                        ocupado = true; refresh.disabled = true;
                        const botoes = [...acoes.querySelectorAll('button')]; botoes.forEach(b => { b.disabled = true; });
                        try {
                            const cancelar = acao.status === 'CANCELADO';
                            if (!await confirmarAcao(acao.texto + '?', `Consulta #${c.id} · ${data(c.dataHora)}. ` +
                                (cancelar ? 'Se autorizado, o valor será devolvido à carteira do cliente.' :
                                    acao.status === 'EM_ANDAMENTO' ? 'O estado passará para Em atendimento.' : 'O atendimento será registrado como finalizado.'), signal)) return;
                            mensagem.replaceChildren(aviso('Atualizando sua consulta…'));
                            const protegido = c.protecaoAtendimento ? await requisitar(`/consultas/${c.id}/atendimento`, { auth: true, signal }) : null;
                            const r = await requisitar(`/consultas/${c.id}/status`, { method: 'PATCH', auth: true,
                                body: { status: acao.status, ...(protegido ? { revisaoAtendimento: protegido.atendimento?.revisao } : {}) }, signal });
                            if (signal.aborted) return;
                            mensagem.replaceChildren(aviso(r.atendimento?.estadoLiquidacao === 'PENDENTE' ? r.mensagem : cancelar ?
                                (Number.isFinite(r.valorEstornado) ? `Consulta cancelada. Estorno de ${dinheiro(r.valorEstornado)} confirmado na carteira do cliente.` : 'Consulta cancelada. Confira o saldo atualizado na carteira.') : r.mensagem, 'sucesso'));
                            globalThis.dispatchEvent(new Event('consultas-alteradas'));
                        } catch (e) {
                            if (!signal.aborted) {
                                mensagem.replaceChildren(aviso([0, 500, 502, 503, 504].includes(e.status) ?
                                    'Não foi possível confirmar o resultado. Atualize suas consultas e saldo antes de tentar novamente.' : e.message, 'erro'));
                                globalThis.dispatchEvent(new Event('consultas-alteradas'));
                            }
                        } finally { ocupado = false; refresh.disabled = false; botoes.forEach(b => { b.disabled = false; }); }
                    } }, acao.texto));
            }
            return el('article', { class: 'appointment', 'data-consulta-id': c.id },
                el('div', {}, el('span', { class: 'appointment-number' }, (grupo==='ativas' && !indice && pagina===1 ? (c.status==='EM_ANDAMENTO'?'AGORA':'PRÓXIMA CONSULTA'):'CONSULTA')+' #' + c.id),
                    el('h3', {}, tipo === 'CLIENTE' ? c.nomeTarologo || 'Profissional #' + c.idTarologo : c.nomeCliente || 'Cliente #' + c.idCliente),
                    el('p', {}, data(c.dataHora)), el('p', { class: 'muted' }, `${c.duracaoMinutos} minutos · ${dinheiro(c.valorTotal)}`)), selo(c.status), acoes);
        }),el('div',{class:'actions'},pagina>1?botao('Anterior',()=>mudar(grupo,pagina-1)):null,
            mais?botao('Próxima página',()=>mudar(grupo,pagina+1)):null));
        });
    };
    const refresh = el('button', { type: 'button', class: 'button button-outline button-small', onClick: () => {
        globalThis.dispatchEvent(new Event('consultas-alteradas'));
    } }, 'Atualizar consultas e saldo');
    signal.addEventListener('abort', () => controle?.abort(), { once: true });
    globalThis.addEventListener('consultas-alteradas', atualizar, { signal });
    atualizar(); return el('div', {}, el('div',{class:'actions consulta-grupos'},ativas,anteriores,refresh), mensagem, alvo);
}
