'use strict';
const { revogarSessoes } = require('./sessoes.service');
function registrarAcao(ator, id, tipo, resultado) {
    if (!resultado.alterado) return;
    if (['BLOQUEADO', 'INATIVO'].includes(resultado.atual)) revogarSessoes(tipo, id);
    // IDs e estados controlados; nunca nome, e-mail, token, senha ou corpo HTTP.
    console.info(JSON.stringify({ evento: 'ADMIN_USUARIO_STATUS', ocorridoEm: new Date().toISOString(),
        administradorId: ator.id, alvoId: id, tipoAlvo: tipo, anterior: resultado.anterior, atual: resultado.atual }));
}
module.exports = { registrarAcao };
