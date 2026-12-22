'use strict';
const { revogarSessoes } = require('./sessoes.service');
function registrarAcao(ator, id, tipo, resultado) {
    if (!resultado.alterado) return;
    if (['BLOQUEADO', 'INATIVO', 'PENDENTE'].includes(resultado.atual)) {
        revogarSessoes(tipo, id);
        if (tipo === 'CLIENTE') {
            const profissionalId = require('../db/client').usandoMySQL ? id : require('./usuarios.service').profissionalDoCliente(id)?.id;
            if (profissionalId) revogarSessoes('TAROLOGO', profissionalId);
        }
    }
    // IDs e estados controlados; nunca nome, e-mail, token, senha ou corpo HTTP.
    console.info(JSON.stringify({ evento: 'ADMIN_USUARIO_STATUS', ocorridoEm: new Date().toISOString(),
        administradorId: ator.id, alvoId: id, tipoAlvo: tipo, anterior: resultado.anterior, atual: resultado.atual }));
}
module.exports = { registrarAcao };
