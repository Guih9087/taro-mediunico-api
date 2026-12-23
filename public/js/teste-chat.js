'use strict';

const statusEl = document.getElementById('status');
const mensagensEl = document.getElementById('mensagens');
const entrarEl = document.getElementById('entrar');
const chatForm = document.getElementById('chat');
const enviarEl = chatForm.querySelector('button');
let socket = null;
let consultaAtual = null;

function mostrarStatus(mensagem) { statusEl.textContent = mensagem; }
function mostrarMensagem(dados) {
    const p = document.createElement('p');
    const horario = new Date(dados.horario).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    // textContent evita injeção de HTML nas mensagens recebidas.
    p.textContent = `[${horario}] ${dados.emissor}: ${dados.mensagem}`;
    mensagensEl.appendChild(p);
    mensagensEl.scrollTop = mensagensEl.scrollHeight;
}

document.getElementById('login').addEventListener('submit', async evento => {
    evento.preventDefault();
    try {
        const resposta = await fetch('/auth/login', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: document.getElementById('email').value, senha: document.getElementById('senha').value })
        });
        const dados = await resposta.json();
        if (!resposta.ok) throw new Error(dados.mensagem || 'Falha no login.');
        socket?.disconnect();
        consultaAtual = null;
        enviarEl.disabled = true;
        socket = io({ auth: { token: dados.token } });
        socket.on('connect', () => mostrarStatus(`Conectado como ${dados.usuario.nome}. Selecione a consulta.`));
        socket.on('connect_error', erro => mostrarStatus(`Falha de conexão: ${erro.message}`));
        socket.on('receber_mensagem', mostrarMensagem);
        socket.on('historico_mensagens', historico => {
            mensagensEl.replaceChildren();
            if (Array.isArray(historico)) historico.forEach(mostrarMensagem);
        });
        socket.on('disconnect', () => { enviarEl.disabled = true; mostrarStatus('Desconectado.'); });
        entrarEl.disabled = false;
        document.getElementById('senha').value = '';
    } catch (erro) { mostrarStatus(erro.message); }
});

entrarEl.addEventListener('click', () => {
    if (!socket?.connected) return mostrarStatus('Conecte-se primeiro.');
    const id = Number(document.getElementById('idConsulta').value);
    socket.timeout(4000).emit('entrar_sala', id, (erro, resultado) => {
        if (erro || !resultado?.ok) return mostrarStatus(resultado?.mensagem || 'Falha ao entrar na sala.');
        consultaAtual = resultado.idConsulta;
        // Ao usar MySQL, 'historico_mensagens' substitui as mensagens antigas.
        enviarEl.disabled = false;
        mostrarStatus(`Você entrou na consulta #${consultaAtual}.`);
    });
});

chatForm.addEventListener('submit', evento => {
    evento.preventDefault();
    if (!consultaAtual || !socket?.connected) return;
    const campo = document.getElementById('mensagem');
    const mensagem = campo.value.trim();
    if (!mensagem) return;
    socket.timeout(4000).emit('enviar_mensagem', { idConsulta: consultaAtual, mensagem }, (erro, resultado) => {
        if (erro || !resultado?.ok) return mostrarStatus(resultado?.mensagem || 'Não foi possível enviar.');
        campo.value = '';
    });
});
