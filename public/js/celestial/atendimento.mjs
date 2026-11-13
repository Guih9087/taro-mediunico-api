import { requisitar, ErroAPI } from './api.mjs';
import { sessao, destinoPerfil } from './session.mjs';
import { el, link, data, dinheiro, selo, aviso, carregar, campo, confirmarAcao } from './ui.mjs';
import { acoesConsulta } from './consultas.mjs';
import { criarMensagens, mensagemPropria, permiteMensagens } from './atendimento-mensagens.mjs';
import { criarConexaoSala } from './atendimento-conexao.mjs';
import { criarPainelTempo } from './atendimento-tempo.mjs';

export function atendimento(id, signal) {
    const sessaoInicial = sessao.ler(), usuario = sessaoInicial?.usuario;
    if (!usuario || !['CLIENTE', 'TAROLOGO'].includes(usuario.tipo)) return aviso('Entre com uma conta participante para acessar a sala.', 'erro');
    const raiz = el('section', { class: 'sala shell section', 'aria-label': 'Sala de atendimento' });
    let conexao, intervalo, intervaloTempo, consulta, encerrada = false, valida = false, verificacao;
    let aplicar = () => {}, mostrarAviso = () => {}, controlar = () => {};
    async function verificar() {
        if (verificacao) return verificacao;
        verificacao = requisitar('/consultas/minhas', { auth: true, signal }).then(lista => {
            const c = Array.isArray(lista) && lista.find(c => c.id === id &&
                (usuario.tipo === 'CLIENTE' ? c.idCliente === usuario.id : c.idTarologo === usuario.id));
            if (!c) throw new ErroAPI(404, 'Consulta indisponível para este perfil.');
            if (signal.aborted) return c;
            valida = true; aplicar(c); return consulta || c;
        }).catch(e => {
            if (!signal.aborted) {
                valida = false; controlar(); mostrarAviso('Não foi possível conferir o acesso à consulta. Atualize a conexão.');
                if ([401, 403, 404].includes(e.status)) { conexao?.dispose(); clearInterval(intervalo); }
            }
            throw e;
        }).finally(() => { verificacao = null; });
        return verificacao;
    }
    signal.addEventListener('abort', () => { clearInterval(intervalo); clearInterval(intervaloTempo); conexao?.dispose(); }, { once: true });
    carregar(raiz, signal, verificar, inicial => {
        consulta = inicial;
        const mensagens = criarMensagens(id), nos = new Map();
        const informacoes = el('div'), acoes = el('div', { class: 'actions sala-acoes' });
        const estadoConsulta = el('div', { 'aria-live': 'polite' }), alertas = el('div', { 'aria-live': 'polite' });
        const estadoConexao = el('p', { class: 'sala-conexao', role: 'status' }, 'Preparando conexão…');
        const vazio = el('p', { class: 'sala-vazia' }, 'As mensagens desta conversa aparecerão aqui.');
        const log = el('div', { class: 'sala-mensagens', role: 'log', 'aria-label': 'Mensagens da consulta', 'aria-live': 'polite', 'aria-relevant': 'additions', tabindex: 0 }, vazio);
        const novas = el('button', { type: 'button', class: 'button button-outline button-small sala-novas', hidden: true, onClick: () => {
            log.scrollTop = log.scrollHeight; novas.hidden = true;
        } }, 'Ir para as últimas mensagens');
        const form = el('form', { id: 'sala-mensagem', class: 'celestial-form sala-compor' });
        const texto = campo(form, 'texto', 'Sua mensagem', { type: 'textarea', rows: 3, maxlength: 2000, required: true, disabled: true, placeholder: 'Escreva com tranquilidade…' });
        const contagem = el('span', { class: 'field-hint' }, '0 / 2000');
        const enviar = el('button', { type: 'submit', class: 'button', disabled: true }, 'Enviar mensagem');
        form.append(contagem, enviar);
        const reconectar = el('button', { type: 'button', class: 'button button-outline button-small', onClick: () => conexao ? conexao.reconectar() : iniciar() }, 'Atualizar conexão');
        let ultimoEstado = { pronta: false, enviando: false }, alterando = false, iniciando = false;
        const painelTempo = criarPainelTempo({ id, tipo: usuario.tipo, aoPronto: pronto => conexao?.confirmarProntidao(pronto) });
        function receberTempo(d) {
            if (signal.aborted || !painelTempo.atualizar(d)) return;
            controlar(); renderizarAcoes();
            if (d.estadoLiquidacao === 'CONCLUIDA') {
                clearInterval(intervaloTempo);
                globalThis.dispatchEvent(new Event('consultas-alteradas'));
            }
        }
        let lendoTempo = false;
        async function conferirTempo() {
            if (lendoTempo || signal.aborted) return;
            lendoTempo = true;
            try {
                const r = await requisitar(`/consultas/${id}/atendimento`, { auth: true, signal });
                if (signal.aborted) return;
                if (r.ativo) receberTempo(r.atendimento);
                else clearInterval(intervaloTempo);
            } catch (e) {
                if (!signal.aborted && consulta.protecaoAtendimento) mostrarAviso(e.message);
                if ([401, 403, 404].includes(e.status)) { clearInterval(intervaloTempo); conexao?.dispose(); }
            } finally { lendoTempo = false; }
        }
        controlar = () => {
            texto.disabled = !valida || encerrada || !ultimoEstado.pronta || consulta.protecaoAtendimento && !painelTempo.ler()?.podeEnviar;
            enviar.disabled = texto.disabled || !texto.value.trim();
            enviar.textContent = ultimoEstado.enviando ? 'Enviando…' : 'Enviar mensagem';
            reconectar.disabled = encerrada || ultimoEstado.enviando || iniciando;
            painelTempo.conectar(ultimoEstado.pronta, ultimoEstado.minhaProntidao);
        };
        mostrarAviso = mensagem => alertas.replaceChildren(aviso(mensagem, 'erro'));
        function renderizarMensagens(lista) {
            const pertoFim = log.scrollHeight - log.scrollTop - log.clientHeight < 70;
            if (!mensagens.adicionar(lista)) return;
            const ordenadas = mensagens.listar(), chaves = new Set(ordenadas.map(m => m.chave));
            for (const [chave, no] of nos) if (!chaves.has(chave)) { no.remove(); nos.delete(chave); }
            vazio.remove(); let propriaNova = false;
            ordenadas.forEach((m, i) => {
                let no = nos.get(m.chave);
                if (!no) {
                    const propria = mensagemPropria(m, usuario); propriaNova ||= propria;
                    no = el('article', { class: 'sala-mensagem' + (propria ? ' sala-mensagem-propria' : '') },
                        el('div', { class: 'sala-mensagem-cabecalho' }, el('strong', {}, propria ? 'Você' : m.emissor),
                            el('span', {}, m.tipoEmissor === 'CLIENTE' ? 'Cliente' : 'Tarólogo')),
                        el('p', {}, m.mensagem), el('time', { datetime: m.horario }, data(m.horario)));
                    nos.set(m.chave, no);
                }
                if (log.children[i] !== no) log.insertBefore(no, log.children[i] || null);
            });
            if (pertoFim || propriaNova) { log.scrollTop = log.scrollHeight; novas.hidden = true; }
            else novas.hidden = false;
        }
        function renderizarAcoes() {
            acoes.replaceChildren();
            const protegido = painelTempo.ler(), capacidades = { EM_ANDAMENTO: 'podeIniciar', FINALIZADO: 'podeFinalizar', CANCELADO: 'podeCancelar' };
            for (const acao of acoesConsulta(consulta, usuario.tipo, protegido ? Date.parse(protegido.servidorEm) : Date.now())) acoes.append(el('button', { type: 'button',
                class: 'button button-outline button-small', disabled: (consulta.protecaoAtendimento ? !protegido?.[capacidades[acao.status]] : acao.desabilitada) || alterando, 'aria-label': `${acao.texto} #${id}`,
                title: acao.desabilitada ? 'Aguarde o horário agendado e atualize a conexão.' : undefined, onClick: async () => {
                    if (alterando || signal.aborted) return;
                    alterando = true; renderizarAcoes();
                    try {
                        if (!await confirmarAcao(acao.texto + '?', acao.status === 'CANCELADO' ? 'O cancelamento autorizado devolve o valor à carteira do cliente.' :
                            acao.status === 'FINALIZADO' ? 'A finalização encerra o envio de novas mensagens nesta consulta.' : 'O atendimento passará para Em atendimento.', signal)) return;
                        const r = await requisitar(`/consultas/${id}/status`, { method: 'PATCH', auth: true,
                            body: { status: acao.status, ...(consulta.protecaoAtendimento ? { revisaoAtendimento: painelTempo.ler()?.revisao } : {}) }, signal });
                        if (!signal.aborted) { if (r.atendimento) receberTempo(r.atendimento); aplicar(r.consulta); globalThis.dispatchEvent(new Event('consultas-alteradas')); }
                    } catch (e) { if (!signal.aborted) { mostrarAviso(e.message); verificar().catch(() => {}); } }
                    finally { alterando = false; if (!signal.aborted) renderizarAcoes(); }
                } }, acao.texto));
        }
        aplicar = c => {
            if (signal.aborted || encerrada && permiteMensagens(c.status)) return;
            consulta = { ...consulta, ...c };
            informacoes.replaceChildren(el('p', { class: 'eyebrow' }, 'CONSULTA #' + id), el('h1', {}, 'Um espaço para acolher.'),
                el('div', { class: 'sala-participantes' },
                    el('div', {}, el('span', { class: 'eyebrow' }, 'CLIENTE'), el('strong', {}, consulta.nomeCliente || 'Cliente #' + consulta.idCliente)),
                    el('div', {}, el('span', { class: 'eyebrow' }, 'TARÓLOGO'), el('strong', {}, consulta.nomeTarologo || 'Profissional #' + consulta.idTarologo))),
                el('p', { class: 'muted' }, `${data(consulta.dataHora)} · ${consulta.duracaoMinutos} minutos · ${dinheiro(consulta.valorTotal)}`));
            estadoConsulta.replaceChildren(selo(consulta.status)); renderizarAcoes();
            if (!permiteMensagens(consulta.status)) {
                encerrada = true; clearInterval(intervalo); conexao?.encerrar(); estadoConexao.textContent = 'Consulta encerrada';
                if (!mensagens.listar().length) vazio.textContent = 'Nenhuma mensagem carregada nesta sessão. O atendimento está encerrado.';
                alertas.replaceChildren(aviso(consulta.status === 'FINALIZADO' ? 'Atendimento finalizado. Novas mensagens estão encerradas.' : 'Consulta cancelada. Novas mensagens estão encerradas.'));
            }
            controlar();
        };
        async function iniciar() {
            if (iniciando || conexao || encerrada || signal.aborted) return;
            iniciando = true; controlar();
            try {
                const { io } = await import('/socket.io/socket.io.esm.min.js');
                if (signal.aborted || encerrada) return;
                const socket = io({ autoConnect: false, forceNew: true, multiplex: false, auth: { token: sessaoInicial.token },
                    reconnectionAttempts: 5, reconnectionDelay: 1000, reconnectionDelayMax: 5000 });
                conexao = criarConexaoSala({ socket, idConsulta: id, verificar, aoConsulta: aplicar, aoMensagens: renderizarMensagens,
                    aoAviso: mostrarAviso, aoAtendimento: receberTempo, aoEstado: estado => {
                        ultimoEstado = estado; estadoConexao.textContent = estado.texto; controlar();
                        log.setAttribute('aria-busy', String(estado.texto === 'Sincronizando sala…'));
                    } });
                conexao.conectar();
            } catch { if (!signal.aborted) { estadoConexao.textContent = 'Conexão indisponível'; mostrarAviso('Não foi possível carregar a conexão. Tente novamente.'); } }
            finally { iniciando = false; controlar(); }
        }
        texto.addEventListener('input', () => { contagem.textContent = `${texto.value.length} / 2000`; controlar(); });
        form.addEventListener('submit', async e => {
            e.preventDefault(); if (!conexao || enviar.disabled || !form.reportValidity()) return;
            const r = await conexao.enviar(texto.value);
            if (signal.aborted || r.abandonada) return;
            if (r.ok) { texto.value = ''; contagem.textContent = '0 / 2000'; if (!encerrada) alertas.replaceChildren(); }
            else mostrarAviso(r.mensagem);
            controlar();
        });
        aplicar(inicial);
        const layout = el('div', {}, el('div', { class: 'sala-topo' }, informacoes, estadoConsulta),
            el('div', { class: 'actions sala-voltar' }, link('Voltar ao meu painel', '#' + destinoPerfil(usuario.tipo), 'text-link'), acoes),
            painelTempo.raiz,
            el('div', { class: 'sala-layout' }, el('section', { class: 'sala-mesa', 'aria-label': 'Espaço de leitura compartilhada' },
                el('p', { class: 'eyebrow' }, 'CONEXÃO · ESCUTA · PRESENÇA'), el('h2', {}, 'Sua leitura, seu momento.'),
                el('div', { class: 'mesa-host', 'data-mesa-host': true }, el('span', { 'aria-hidden': 'true', class: 'mesa-simbolo' }, '✧'),
                    el('p', {}, 'Este espaço receberá a mesa compartilhada em uma próxima etapa.'))),
                el('section', { class: 'sala-chat', 'aria-label': 'Conversa do atendimento' }, el('div', { class: 'sala-chat-topo' },
                    el('h2', {}, 'Entre nós'), estadoConexao, reconectar), log, novas, form)), alertas);
        conferirTempo();
        if (consulta.protecaoAtendimento) intervaloTempo = setInterval(() => { if (!document.hidden) conferirTempo(); }, 5000);
        if (!encerrada) {
            iniciar(); intervalo = setInterval(() => { if (!document.hidden) verificar().catch(() => {}); }, 15000);
            document.addEventListener('visibilitychange', () => { if (!document.hidden && !encerrada) verificar().catch(() => {}); }, { signal });
        }
        return layout;
    });
    return raiz;
}
