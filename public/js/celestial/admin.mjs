import { requisitar } from './api.mjs';
import { cartao } from './ficha-janela.mjs';
import { el, dinheiro, selo, carregar, vazio, aviso, campo, data } from './ui.mjs';

function confirmar(nome, acao, signal, perfil = 'profissional') {
    return new Promise(resolve => {
        const dialog = el('dialog', { class: 'confirm-dialog', 'aria-labelledby': 'confirmar-titulo' });
        const encerrar = valor => { signal.removeEventListener('abort', cancelar); dialog.close(); dialog.remove(); resolve(valor); };
        const cancelar = () => encerrar(false);
        dialog.append(el('p', { class: 'eyebrow' }, 'CONFIRMAR ALTERAÇÃO'), el('h2', { id: 'confirmar-titulo' }, `${acao} ${perfil}?`),
            el('p', {}, `Você vai ${acao.toLowerCase()} o cadastro de ${nome}.`),
            acao === 'Bloquear' ? aviso(perfil === 'cliente' ? 'O bloqueio da conta impede o acesso a todas as áreas.' :
                'O bloqueio profissional preserva a área de cliente, se houver.') : null,
            el('div', { class: 'actions' }, el('button', { class: 'button button-outline', type: 'button', onClick: cancelar }, 'Voltar'),
                el('button', { class: 'button', type: 'button', onClick: () => encerrar(true) }, 'Confirmar')));
        dialog.addEventListener('cancel', e => { e.preventDefault(); cancelar(); });
        signal.addEventListener('abort', cancelar, { once: true });
        document.body.append(dialog); dialog.showModal();
        dialog.querySelector('button').focus();
    });
}

export function indicadores(signal) {
    const alvo = el('div');
    let controle;
    const atualizar = () => {
        controle?.abort(); controle = new AbortController();
        return carregar(alvo, controle.signal, () => requisitar('/admin/dashboard', { auth: true, signal: controle.signal }), dados => {
        const e = dados.estatisticas || {};
        return el('div', { class: 'metrics' }, [['Clientes ativos', e.clientes], ['Perfis em contas ativas', e.tarologos], ['Consultas', e.consultas],
            ['Valor contratado · finalizadas', typeof e.valorConsultasFinalizadas === 'number' ? dinheiro(e.valorConsultasFinalizadas) : undefined]]
            .map(([titulo, valor]) => el('article', { class: 'metric' }, el('p', {}, titulo), el('strong', {}, valor === undefined ? 'Não informado' : valor))));
        });
    };
    signal.addEventListener('abort', () => controle?.abort(), { once: true });
    globalThis.addEventListener('admin-usuarios-alterados', atualizar, { signal });
    atualizar();
    return alvo;
}
export function gestao(signal, tipo = 'TAROLOGO') {
    const cliente = tipo === 'CLIENTE', plural = cliente ? 'clientes' : 'tarologos';
    const endpoint = cliente ? '/admin/clientes' : '/admin/tarologos/paginados';
    const alvo = el('div', { 'aria-live': 'polite' }), mensagem = el('div', { 'aria-live': 'polite' });
    const form = el('form', { id: 'admin-' + plural, class: 'admin-filters', 'aria-label': cliente ? 'Buscar clientes' : 'Buscar tarólogos' });
    campo(form, 'busca', 'Nome, e-mail ou ID', { type: 'search', maxlength: 254, placeholder: 'Buscar usuários' });
    const selecionar = (nome, titulo, opcoes) => {
        const select = el('select', { name: nome, id: form.id + '-' + nome }, opcoes.map(([valor, rotulo]) => el('option', { value: valor }, rotulo)));
        form.append(el('label', { class: 'field', for: select.id }, el('span', {}, titulo), select));
        select.addEventListener('change', () => form.requestSubmit());
    };
    selecionar('status', 'Status', cliente ? [['TODOS', 'Todos'], ['ATIVO', 'Ativo'], ['BLOQUEADO', 'Bloqueado / inativo']] :
        [['TODOS', 'Todos'], ['PENDENTE', 'Pendente'], ['APROVADO', 'Aprovado'], ['BLOQUEADO', 'Bloqueado'], ['INATIVO', 'Conta desativada']]);
    selecionar('limite', 'Por página', [['10', '10'], ['25', '25'], ['50', '50']]);
    let estado = { busca: '', status: 'TODOS', pagina: 1, limite: 10 }, controle;
    let alterando = false;
    const atualizar = () => {
        if (signal.aborted) return;
        controle?.abort(); controle = new AbortController();
        const atual = controle.signal;
        const filtrosAtuais = { ...estado };
        return carregar(alvo, atual, async () => {
            const pedir = () => requisitar(endpoint + '?' + new URLSearchParams(filtrosAtuais), { auth: true, signal: atual });
            let pagina = await pedir();
            const ultima = Math.max(1, pagina.totalPaginas);
            if (!atual.aborted && filtrosAtuais.pagina > ultima) {
                estado.pagina = filtrosAtuais.pagina = ultima; pagina = await pedir();
            }
            if (!Array.isArray(pagina.dados) || !Number.isInteger(pagina.total)) throw new Error('Não foi possível interpretar a lista de usuários.');
            // O modo em memória ainda usa o cartão simples. Uma API MySQL desatualizada
            // também pode devolver esse formato, inclusive com o e-mail completo.
            if (pagina.dados.some(t => t.ficha !== true)) {
                const saude = await requisitar('/health', { signal: atual });
                if (saude.persistencia !== 'memory')
                    throw new Error('A API não enviou os dados da ficha administrativa. Confira a versão da API e tente novamente.');
            }
            return pagina;
        }, pagina => {
        const lista = el('div', { class: 'admin-list', tabindex: 0, 'aria-label': 'Resultados de ' + plural }, pagina.dados.map(t => {
            const acoes = el('div', { class: 'actions admin-actions' });
            const nome = t.nome?.trim() || (cliente ? 'Cliente #' : 'Candidato #') + t.id;
            const identificacao = t.nome?.trim() ? `${nome} (ID #${t.id})` : nome;
            for (const [status, texto] of cliente ? [['ATIVO', 'Desbloquear'], ['BLOQUEADO', 'Bloquear']] : t.status === 'BLOQUEADO' ? [['PENDENTE', 'Desbloquear para análise'], ['APROVADO', 'Restaurar aprovação anterior']] : [['BLOQUEADO', 'Bloquear']]) {
                if (t.status === status) continue;
                if (t.status === 'INATIVO') break;
                acoes.append(el('button', { type: 'button', class: status === 'APROVADO' ? 'button button-small' : 'button button-outline button-small',
                    'aria-label': `${texto} ${nome}`, onClick: async () => {
                        if (alterando || signal.aborted) return;
                        alterando = true;
                        const botoes = [...acoes.querySelectorAll('button')]; botoes.forEach(b => { b.disabled = true; });
                        try {
                            if (!await confirmar(identificacao, texto, signal, cliente ? 'cliente' : 'profissional') || signal.aborted) return;
                            mensagem.replaceChildren(aviso('Atualizando o cadastro…'));
                            await requisitar(`/admin/${plural}/${t.id}/status`, { method: 'PATCH', auth: true, body: { status, statusAnterior: t.status }, signal });
                            if (!signal.aborted) {
                                mensagem.replaceChildren(aviso('Situação cadastral atualizada.', 'sucesso'));
                                globalThis.dispatchEvent(new Event('admin-usuarios-alterados')); await atualizar();
                            }
                        } catch (e) { if (!signal.aborted) mensagem.replaceChildren(aviso(e.message, 'erro')); }
                        finally { alterando = false; botoes.forEach(b => { b.disabled = false; }); }
                    } }, texto));
            }
            if (t.ficha) return cartao({ ...t, nome }, acoes, signal);
            return el('article', { class: 'admin-reader' }, el('div', {}, el('h3', {}, nome), el('p', { class: 'muted' }, t.email),
                el('p', {}, `ID #${t.id}`), el('p', { class: 'muted' }, t.criadoEm ? 'Cadastro: ' + data(t.criadoEm) : 'Cadastro sem data informada'),
                cliente ? null : el('p', {}, t.especialidade || 'Especialidade não informada')), selo(t.status), acoes);
        }));
        const navegar = destino => { estado.pagina = destino; atualizar(); };
        return el('div', {}, el('p', { class: 'admin-count' }, pagina.total ?
            `${(pagina.pagina - 1) * pagina.limite + 1}–${Math.min(pagina.pagina * pagina.limite, pagina.total)} de ${pagina.total} resultados` : '0 resultados'),
            pagina.dados.length ? lista : vazio('Nenhum resultado', 'Ajuste a busca ou os filtros para encontrar usuários.'),
            el('nav', { class: 'admin-pagination', 'aria-label': 'Paginação de ' + plural },
                el('button', { type: 'button', class: 'button button-outline button-small', disabled: pagina.pagina <= 1, onClick: () => navegar(pagina.pagina - 1) }, 'Anterior'),
                el('span', {}, `Página ${pagina.pagina} de ${Math.max(1, pagina.totalPaginas)}`),
                el('button', { type: 'button', class: 'button button-outline button-small', disabled: pagina.pagina >= pagina.totalPaginas, onClick: () => navegar(pagina.pagina + 1) }, 'Próxima')));
        });
    };
    form.append(el('div', { class: 'actions' }, el('button', { type: 'submit', class: 'button button-small' }, 'Buscar'),
        el('button', { type: 'button', class: 'button button-outline button-small', onClick: () => { form.reset(); estado = { busca: '', status: 'TODOS', pagina: 1, limite: 10 }; mensagem.replaceChildren(); atualizar(); } }, 'Limpar')));
    form.addEventListener('submit', e => {
        e.preventDefault(); if (!form.reportValidity()) return;
        const dados = new FormData(form);
        estado = { busca: dados.get('busca').trim(), status: dados.get('status'), limite: Number(dados.get('limite')), pagina: 1 };
        mensagem.replaceChildren(); atualizar();
    });
    signal.addEventListener('abort', () => controle?.abort(), { once: true });
    if (!cliente) globalThis.addEventListener('cadastro-decidido', atualizar, { signal });
    atualizar(); return el('div', { 'data-admin-usuarios': tipo }, form, cliente ?
        el('p', { class: 'field-hint' }, 'O bloqueio da conta impede o acesso a todas as áreas. Saldo e histórico são preservados.') :
        el('p', { class: 'field-hint' }, 'O bloqueio profissional preserva o acesso à área de cliente, quando vinculada.'), mensagem, alvo);
}

export function relatorio(signal) {
    const form=el('form',{id:'periodo',class:'admin-filters'});
    const alvo=el('div',{'aria-live':'polite'});
    const painel=el('details',{class:'panel-section',id:'relatorio'},el('summary',{},'Relatório de atividade'),form,alvo);
    campo(form,'inicio','De',{type:'date'});
    campo(form,'fim','Até (inclusive)',{type:'date'});
    const estados={TODAS:'Todas',AGENDADO:'Agendada',EM_ANDAMENTO:'Em andamento',FINALIZADO:'Finalizada',CANCELADO:'Cancelada'};
    for (const [name,label,opts] of [['status','Situação',estados],['ordem','Ordem',{desc:'Recentes primeiro',asc:'Antigas primeiro'}]]) {
        form.append(el('label',{class:'field'},label,el('select',{name},Object.entries(opts).map(([v,s])=>el('option',{value:v},s)))));
    }
    form.append(el('button',{type:'submit',class:'button'},'Aplicar filtros'));
    let controle;
    const cards=pares=>el('div',{class:'metrics'},pares.map(([k,v])=>el('article',{class:'metric'},el('p',{},k),el('strong',{},v))));
    function buscar(p=1,q) {
        controle?.abort();
        controle=new AbortController();
        const atual=AbortSignal.any([signal,controle.signal]);
        if (!q) {
            q=new URLSearchParams(new FormData(form));
            for (const chave of ['inicio','fim']) {
                if (!q.get(chave)) {q.delete(chave);continue;}
                const d=new Date(q.get(chave)+'T00:00:00');
                if (chave==='fim') d.setDate(d.getDate()+1);
                q.set(chave,d.toISOString());
            }
        }
        q.set('pagina',p);
        carregar(alvo,atual,()=>requisitar('/admin/relatorio?'+q,{auth:true,signal:atual}),r=>{
            if (!r.disponivel) return aviso('Relatório disponível com MySQL.');
            const ir=(n,s)=>el('button',{class:'button button-outline',disabled:n<1||(n-1)*10>=r.total,onClick:()=>buscar(n,q)},s);
            return el('div',{},el('h3',{},'Situação atual'),
                cards([['Aprovados ativos',r.aprovados],['Perfis pendentes',r.pendentes],['Candidaturas em análise',r.candidaturas],['Denúncias abertas',r.denuncias]]),
                el('h3',{},'Segurança no período'),cards([['Eventos críticos',r.criticos],['Acessos negados',r.negados]]),
                el('h3',{},'Consultas por data agendada · '+r.total),
                cards(Object.entries(r.situacoes).map(([k,v])=>[estados[k],v])),
                el('p',{},r.acertos+' acertos concluídos'+(r.acertos?' · '+Math.round(r.tempoFaturavelMs/60000)+' min faturáveis · '+dinheiro(r.cobradoCentavos/100)+' cobrados':'')),
                el('ul',{},r.itens.map(c=>el('li',{},data(c.dataHora)+' · '+estados[c.status]+' · '+c.duracaoMinutos+' min contratados'))),
                el('div',{class:'actions'},ir(p-1,'Anterior'),'Página '+p,ir(p+1,'Seguinte')));
        });
    }
    form.addEventListener('submit',e=>{e.preventDefault();buscar();});
    painel.addEventListener('toggle',()=>painel.open?buscar():controle?.abort());
    return painel;
}
