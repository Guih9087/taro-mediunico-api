'use strict';
const { revogarSessoes } = require('./sessoes.service');
function registrarAcao(ator, id, tipo, resultado) {
    if (!resultado.alterado) return;
    if (!require('../db/client').usandoMySQL && require('./usuarios.service').contaDaSessao(tipo, id))
        require('./seguranca-conta').evento(null, id, tipo + '_' + resultado.atual,
            { administradorId: ator.id, perfil: tipo, motivo: resultado.anterior });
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
// O nome do recurso vem do registro da rota. Nunca gravar URL, corpo ou parâmetros livres.
function auditarFicha(recurso) {
    return (req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        const id = Number(req.params.id);
        let registrado = false;
        function registrar() {
            if (registrado) return;
            registrado = true;
            if ([401,403].includes(res.statusCode) && req.usuario) {
                const { prisma } = require('../db/client');
                require('./seguranca-conta').evento(prisma, req.usuario.id, 'ACESSO_NEGADO',
                    { categoria: 'ACESSO', resultado: 'NEGADO', gravidade: 'ATENCAO', motivo: recurso })
                    .catch(() => console.error('Falha de auditoria de acesso.'));
            }
            console.info(JSON.stringify({ evento: 'ADMIN_FICHA', ocorridoEm: new Date().toISOString(),
                administradorId: req.usuario?.tipo === 'ADMIN' ? req.usuario.id : null,
                alvoId: Number.isSafeInteger(id) && id > 0 ? id : null, recurso,
                ...res.locals.auditoria, resultado: res.writableFinished ? res.statusCode : 'INTERROMPIDO' }));
        }
        res.once('finish', registrar);
        res.once('close', registrar);
        next();
    };
}
module.exports = { registrarAcao, auditarFicha };
