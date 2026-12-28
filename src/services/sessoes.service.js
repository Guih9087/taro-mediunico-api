'use strict';
// Aplicacao atual em um processo; escala horizontal exige revogacao distribuida.
const sessoes = new Map();
const chave = (tipo, id) => `${tipo}:${id}`;
function registrarSessao(socket) {
    const key = chave(socket.usuario.tipo, socket.usuario.id);
    if (!sessoes.has(key)) sessoes.set(key, new Set());
    sessoes.get(key).add(socket);
    socket.once('disconnect', () => {
        const grupo = sessoes.get(key); grupo?.delete(socket);
        if (!grupo?.size) sessoes.delete(key);
    });
}
function revogarSessoes(tipo, id) {
    const key = chave(tipo, id), grupo = sessoes.get(key);
    sessoes.delete(key);
    for (const socket of grupo || []) socket.disconnect(true);
}
function desconectar(ids) {
    const alvos = new Set(ids);
    for (const grupo of sessoes.values()) for (const socket of grupo)
        if (alvos.has(socket.sid)) socket.disconnect(true);
}
function avisar(conta) {
    for (const grupo of sessoes.values()) for (const socket of grupo) {
        const {id,tipo} = socket.usuario;
        if (typeof conta==='number' ? id===conta : require('./usuarios.service').contaDaSessao(tipo,id)===conta)
            socket.emit('notificacoes_alteradas');
    }
}
module.exports = { avisar, registrarSessao, revogarSessoes, desconectar };
