'use strict';
// Composição candidata por injeção explícita; NÃO registrada no servidor ativo.
function registrarMesaPersistente(socket, { servico, exigirPronto }) {
    if (!servico?.obter || !servico?.comandar || !servico?.historico || typeof exigirPronto !== 'function')
        throw new Error('Serviço persistente e barreira de prontidão obrigatórios.');
    let processando = false, ultimoComando = 0;
    const listeners = [];
    const contexto = { token: socket.token, salaAutorizada: id => socket.connected && socket.rooms.has(`consulta_${id}`) };
    for (const evento of ['mesa_obter', 'mesa_comando', 'mesa_historico_obter']) {
        const tratar = async (dados, ack) => {
            const responder = r => { if (typeof ack === 'function' && socket.connected) ack(r); };
            if (processando) return responder({ ok: false, codigo: 'OCUPADA', mensagem: 'Aguarde a operação anterior.' });
            processando = true;
            try {
                exigirPronto();
                if (!socket.connected) throw new Error('Socket encerrado.');
                if (evento === 'mesa_comando') {
                    if (Date.now() - ultimoComando < 100) throw Object.assign(new Error('Aguarde o próximo comando.'), { codigo: 'LIMITE_ENVIO' });
                    ultimoComando = Date.now();
                }
                const resultado = evento === 'mesa_comando' ? await servico.comandar(contexto, dados) :
                    evento === 'mesa_historico_obter' ? await servico.historico(contexto, dados?.idConsulta, { cursor: dados?.cursor, limite: dados?.limite }) :
                        await servico.obter(contexto, dados?.idConsulta);
                // Broadcast pertence exclusivamente ao publicador de outbox.
                responder({ ok: true, ...resultado });
            } catch (e) { responder({ ok: false, codigo: e.codigo || 'MESA_INDISPONIVEL', mensagem: e.codigo ? e.message : 'Não foi possível confirmar a mesa.' }); }
            finally { processando = false; }
        };
        socket.on(evento, tratar); listeners.push(() => socket.off(evento, tratar));
    }
    const dispose = () => { listeners.forEach(fn => fn()); socket.off('disconnect', dispose); };
    socket.once('disconnect', dispose);
    return { dispose };
}
module.exports = { registrarMesaPersistente };
