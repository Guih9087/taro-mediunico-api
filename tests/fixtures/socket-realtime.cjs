'use strict';
// Cliente de teste do protocolo Socket.IO/EIO4 sobre WebSocket nativo do Node.
// Token somente no pacote de autenticacao, nunca na URL. Sem dependencia nova.
const { EventEmitter } = require('node:events');
async function conectarSocket(base, token, { timeoutAck = 4000 } = {}) {
    if(!Number.isSafeInteger(timeoutAck)||timeoutAck<1000||timeoutAck>12000)throw new Error('Prazo de ACK invalido.');
    const ws = new WebSocket(base.replace(/^http/, 'ws') + '/socket.io/?EIO=4&transport=websocket');
    const eventos = new EventEmitter(), filas = new Map(), acks = new Map(), recebidos = [];
    let id = 0, conectado = false, resolver, rejeitar;
    const pronto = new Promise((r,j) => { resolver = r; rejeitar = j; });
    const prazo = setTimeout(() => rejeitar(new Error('Timeout de conexão sintética.')), 4000);
    const emitir = (nome, dados) => {
        recebidos.push({ nome, dados });
        const fila = filas.get(nome) || []; fila.push(dados); filas.set(nome, fila); eventos.emit(nome);
    };
    ws.onmessage = e => {
        const p = String(e.data);
        if (p[0] === '0') ws.send('40' + JSON.stringify({ token }));
        else if (p === '2') ws.send('3');
        else if (p.startsWith('40')) { conectado = true; clearTimeout(prazo); resolver(); }
        else if (p.startsWith('44')) { clearTimeout(prazo); rejeitar(new Error('Autenticação recusada.')); ws.close(); }
        else if (p.startsWith('42')) { const [nome, dados] = JSON.parse(p.slice(2)); emitir(nome, dados); }
        else if (p.startsWith('43')) {
            const [, numero, corpo] = /^43(\d+)(\[.*)$/s.exec(p) || [];
            const ack = acks.get(Number(numero)); if (ack) { acks.delete(Number(numero)); clearTimeout(ack.prazo); ack.resolve(JSON.parse(corpo)[0]); }
        } else if (p === '41') { conectado = false; emitir('fechado'); }
    };
    ws.onclose = () => { conectado = false; clearTimeout(prazo); emitir('fechado'); rejeitar(new Error('Conexão encerrada.')); };
    ws.onerror = () => { clearTimeout(prazo); rejeitar(new Error('WebSocket indisponível.')); };
    try { await pronto; } catch (e) { ws.close(); throw e; }
    return {
        recebidos, get connected() { return conectado; },
        emitir(nome, dados) {
            if (!conectado) return Promise.reject(new Error('Socket desconectado.'));
            return new Promise((resolve,reject) => {
                const numero = ++id, prazo = setTimeout(() => { acks.delete(numero); reject(new Error('ACK ausente.')); }, timeoutAck);
                acks.set(numero, { resolve, prazo }); ws.send('42' + numero + JSON.stringify([nome, dados]));
            });
        },
        esperar(nome, predicado = () => true, timeout = 4000) {
            return new Promise((resolve,reject) => {
                let prazo;
                const conferir = () => {
                    const fila = filas.get(nome) || [], indice = fila.findIndex(predicado);
                    if (indice < 0) return;
                    const [dado] = fila.splice(indice,1); clearTimeout(prazo); eventos.off(nome, conferir); resolve(dado);
                };
                prazo = setTimeout(() => { eventos.off(nome, conferir); reject(new Error('Evento ausente: ' + nome)); }, timeout);
                eventos.on(nome, conferir); conferir();
            });
        },
        fechar() { conectado = false; clearTimeout(prazo); for (const ack of acks.values()) clearTimeout(ack.prazo); acks.clear(); ws.close(); }
    };
}
module.exports = { conectarSocket };
