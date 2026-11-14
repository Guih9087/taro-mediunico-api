import { permiteMensagens } from './atendimento-mensagens.mjs';

// Um socket exclusivo por sala montada; listeners instalados somente uma vez.
export function criarConexaoSala({ socket, idConsulta, verificar, aoEstado, aoMensagens, aoConsulta, aoAviso = () => {}, aoAtendimento = () => {}, aoMesa = () => {} }) {
    let destruida = false, encerrada = false, entrou = false, enviando = false, geracao = 0, texto = 'Conectando…';
    const eventos = [], pendencias = new Set();
    let protecao = null, heartbeat = null, sequencia = 0, confirmando = false, ultimoAtendimento = null, minhaProntidao = false;
    function pararPresenca() { clearInterval(heartbeat); heartbeat = null; protecao = null; minhaProntidao = false; }
    function receberAtendimento(d) {
        if (d?.idConsulta !== idConsulta || destruida) return;
        ultimoAtendimento = d; aoAtendimento(d);
        if (d.estado === 'ENCERRADO') pararPresenca();
    }
    function confirmar(nome, extra = {}) {
        if (!protecao || !entrou || !socket.connected || confirmando || destruida || encerrada) return Promise.resolve({ ok: false });
        confirmando = true;
        const versao = geracao;
        return new Promise(resolve => {
            socket.volatile.timeout(5000).emit(nome, { idConsulta, geracaoSala: protecao, sequencia: ++sequencia, ...extra }, (erro, r) => {
                if (destruida || versao !== geracao) { resolve({ ok: false }); return; }
                confirmando = false;
                if (erro || !r?.ok) {
                    pararPresenca(); entrou = false; estado('Presença não confirmada');
                    aoAviso('Confirme a conexão novamente antes de continuar o atendimento.');
                    resolve({ ok: false }); return;
                }
                receberAtendimento(r.atendimento);
                if (nome === 'atendimento_pronto') { minhaProntidao = !!protecao && extra.pronto; estado(); }
                resolve({ ok: true });
            });
        });
    }
    const ouvir = (alvo, nome, fn) => { alvo.on(nome, fn); eventos.push(() => alvo.off(nome, fn)); };
    function estado(mensagem = texto) {
        texto = mensagem;
        if (!destruida) aoEstado({ texto, pronta: !encerrada && entrou && socket.connected && !enviando,
            salaAutorizada: !encerrada && entrou && socket.connected, enviando, encerrada, minhaProntidao });
    }
    function encerrar() {
        if (destruida || encerrada) return;
        encerrada = true; entrou = false; geracao++; pararPresenca(); estado('Consulta encerrada'); socket.disconnect();
    }
    async function conferir() {
        const consulta = await verificar();
        if (destruida) return null;
        aoConsulta(consulta);
        if (!permiteMensagens(consulta.status)) encerrar();
        return consulta;
    }
    async function entrar() {
        if (destruida || encerrada || !socket.connected) return;
        const versao = ++geracao; entrou = false; estado('Sincronizando sala…');
        pararPresenca(); sequencia = 0; confirmando = false;
        try {
            await conferir();
            if (destruida || encerrada || versao !== geracao || !socket.connected) return;
            socket.timeout(5000).emit('entrar_sala', idConsulta, (erro, r) => {
                if (destruida || encerrada || versao !== geracao) return;
                if (erro || !r?.ok || r.idConsulta !== idConsulta) {
                    entrou = false; estado('Entrada não confirmada'); aoAviso('Não foi possível entrar na sala. Confira sua consulta e tente reconectar.');
                    conferir().catch(() => {}); return;
                }
                entrou = true; estado('Conectado à consulta');
                aoMesa(r.mesaAstral === true);
                if (r.protecaoAtendimento && typeof r.geracaoSala === 'string') {
                    protecao = r.geracaoSala; receberAtendimento(r.atendimento);
                    if (protecao) heartbeat = setInterval(() => confirmar('atendimento_presenca'), 2000);
                }
            });
        } catch {
            if (!destruida && !encerrada && versao === geracao) { entrou = false; estado('Não foi possível validar o acesso'); aoAviso('Confira sua sessão e tente novamente.'); }
        }
    }
    ouvir(socket, 'connect', entrar);
    ouvir(socket, 'disconnect', motivo => {
        pararPresenca(); confirmando = false;
        geracao++; entrou = false;
        if (destruida || encerrada) return;
        estado(motivo === 'io server disconnect' ? 'Conexão encerrada pelo servidor' : 'Conexão interrompida. Reconectando…');
        if (motivo === 'io server disconnect') conferir().catch(() => {});
    });
    ouvir(socket, 'connect_error', () => {
        pararPresenca();
        entrou = false; estado('Não foi possível conectar'); aoAviso('A conexão não foi autorizada ou está indisponível. Tente novamente.');
        conferir().catch(() => {});
    });
    ouvir(socket, 'receber_mensagem', m => { if (!destruida && !encerrada && m?.idConsulta === idConsulta) aoMensagens([m]); });
    ouvir(socket, 'historico_mensagens', lista => { if (!destruida && !encerrada && Array.isArray(lista)) aoMensagens(lista); });
    ouvir(socket, 'atendimento_atualizado', receberAtendimento);
    ouvir(socket, 'consulta_atualizada', c => {
        if (destruida || encerrada || c?.idConsulta !== idConsulta || !['AGENDADO', 'EM_ANDAMENTO', 'FINALIZADO', 'CANCELADO'].includes(c.status)) return;
        aoConsulta(c); if (!permiteMensagens(c.status)) encerrar();
    });
    if (socket.io?.on) {
        ouvir(socket.io, 'reconnect_attempt', () => { if (!encerrada) estado('Reconectando…'); });
        ouvir(socket.io, 'reconnect_failed', () => { if (!encerrada) estado('Sem conexão. Tente reconectar.'); });
    }
    return {
        conectar() { if (!destruida && !encerrada) { estado(); socket.connect(); } },
        async reconectar() {
            if (destruida || encerrada || enviando) return;
            try { await conferir(); if (!destruida && !encerrada) { if (socket.connected) await entrar(); else socket.connect(); } }
            catch { estado('Não foi possível validar o acesso'); }
        },
        encerrar,
        confirmarProntidao(pronto) { return typeof pronto === 'boolean' ? confirmar('atendimento_pronto', { pronto }) : Promise.resolve({ ok: false }); },
        enviar(valor) {
            const mensagem = typeof valor === 'string' ? valor.trim() : '';
            if (!mensagem || mensagem.length > 2000 || destruida || encerrada || !entrou || !socket.connected || enviando || ultimoAtendimento && !ultimoAtendimento.podeEnviar) {
                return Promise.resolve({ ok: false, mensagem: 'Aguarde a entrada autorizada e escreva até 2000 caracteres.' });
            }
            enviando = true; estado();
            return new Promise(resolve => {
                let terminou = false;
                const concluir = r => { if (terminou) return; terminou = true; pendencias.delete(concluir); enviando = false; estado(); resolve(r); };
                pendencias.add(concluir);
                // Sem fila/retry de mensagens: um ACK perdido pode representar envio concluido.
                socket.volatile.timeout(5000).emit('enviar_mensagem', { idConsulta, mensagem }, (erro, r) => {
                    if (destruida) { concluir({ ok: false, abandonada: true }); return; }
                    if (erro) { concluir({ ok: false, incerta: true, mensagem: 'Envio sem confirmação. Confira o histórico antes de reenviar; a mensagem pode já ter chegado.' }); return; }
                    if (!r?.ok) { concluir({ ok: false, mensagem: typeof r?.mensagem === 'string' ? r.mensagem : 'Não foi possível enviar a mensagem.' }); return; }
                    if (r.mensagem && typeof r.mensagem === 'object') aoMensagens([r.mensagem]);
                    concluir({ ok: true });
                });
            });
        },
        dispose() {
            if (destruida) return;
            destruida = true; geracao++; entrou = false;
            pararPresenca();
            eventos.forEach(fn => fn());
            for (const concluir of [...pendencias]) concluir({ ok: false, abandonada: true });
            socket.disconnect();
        }
    };
}
