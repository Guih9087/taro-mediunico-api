'use strict';

const { isProduction } = require('../config');

module.exports = (err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
        ? err.status : (err.statusCode === 413 ? 413 : 500);
    const codigo = err.code || err.errorCode;
    if (status >= 500) console.error('Erro interno:', {
        status, codigo: /^P\d{4}$/.test(codigo || '') ? codigo : 'ERRO_INTERNO'
    });
    return res.status(status).json({
        sucesso: false,
        status,
        ...(err.codigo === 'HORARIO_INDISPONIVEL' ? { codigo: err.codigo } : {}),
        mensagem: err.type === 'entity.parse.failed' ? 'JSON inválido.' : status === 500 || (status >= 500 && isProduction)
            ? 'Erro interno no servidor.' : (err.message || 'Erro interno no servidor.')
    });
};
