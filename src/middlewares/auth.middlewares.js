'use strict';
const jwt = require('jsonwebtoken');
const { projetar, incluirSessao } = require('../services/perfis.service');
const { jwtSecret } = require('../config');
const { usandoMySQL, prisma } = require('../db/client');

async function verificarToken(token, banco = prisma) {
    const decoded = jwt.verify(token, jwtSecret(), { algorithms: ['HS256'] });
    if (!decoded || !Number.isSafeInteger(decoded.id) || !['CLIENTE', 'TAROLOGO', 'ADMIN'].includes(decoded.tipo)) {
        throw new Error('Identidade inválida');
    }
    const conta = await buscarConta(decoded, banco);
    if (!conta || conta.email !== decoded.email || (decoded.versao ?? 0) !== (conta.acessoConta?.versaoSessao ?? 0)) throw new Error('Conta indisponível');
    const usuario = projetar(conta, decoded.tipo);
    if (usuario.id !== decoded.id) throw new Error('Identidade inválida');
    return usuario;
}

function buscarConta({ tipo, id }, banco = prisma) {
    return usandoMySQL ? banco.usuario.findUnique({ where: { id }, include: incluirSessao })
        : require('../services/usuarios.service').encontrarPorIdentidade(tipo, id);
}

async function autenticar(req, res, next) {
    const partes = (req.headers.authorization || '').match(/^Bearer\s+(\S+)$/);
    if (!partes) return res.status(401).json({ mensagem: 'Token de acesso não fornecido ou inválido.' });
    try {
        req.usuario = await verificarToken(partes[1]);
        const { exp, versao } = jwt.decode(partes[1]);
        req.expiracao = exp;
        req.versaoSessao = versao ?? 0;
        return next();
    } catch {
        return res.status(401).json({ mensagem: 'Token inválido, expirado ou conta indisponível.' });
    }
}
function permitirPerfis(...tipos) {
    return (req, res, next) => req.usuario && tipos.includes(req.usuario.tipo)
        ? next() : res.status(403).json({ mensagem: 'Você não tem permissão para realizar esta ação.' });
}
const apenasAdmin = permitirPerfis('ADMIN');
module.exports = { buscarConta, verificarToken, autenticar, permitirPerfis, apenasAdmin };
