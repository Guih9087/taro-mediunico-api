'use strict';
const transmissores = new Set();
function registrarTransmissor(io) {
    transmissores.add(io);
    io.httpServer?.once('close', () => transmissores.delete(io));
}
function publicarEstadoConsulta(consulta) {
    const sala = `consulta_${consulta.id}`;
    for (const io of transmissores) {
        io.to(sala).emit('consulta_atualizada', { idConsulta: consulta.id, status: consulta.status });
        if (['FINALIZADO', 'CANCELADO'].includes(consulta.status)) io.in(sala).socketsLeave(sala);
    }
}
function publicarAtendimento(atendimento) {
    for (const io of transmissores) io.to(`consulta_${atendimento.idConsulta}`).emit('atendimento_atualizado', atendimento);
}
module.exports = { registrarTransmissor, publicarEstadoConsulta, publicarAtendimento };
