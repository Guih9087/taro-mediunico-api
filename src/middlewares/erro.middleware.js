'use strict';

const { isProduction } = require('../config');

module.exports = (err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
        ? err.status : (err.statusCode === 413 ? 413 : 500);
    if (status >= 500) console.error('Erro interno:', err);
    return res.status(status).json({
        sucesso: false,
        status,
        mensagem: status >= 500 && isProduction ? 'Erro interno no servidor.' : (err.message || 'Erro interno no servidor.')
    });
};
