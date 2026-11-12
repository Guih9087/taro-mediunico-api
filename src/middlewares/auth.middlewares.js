'use strict';
const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../config');
const { usandoMySQL, prisma } = require('../db/client');

async function verificarToken(token, banco = prisma) {
    const decoded = jwt.verify(token, jwtSecret(), { algorithms: ['HS256'] });
    if (!decoded || !Number.isSafeInteger(decoded.id) || !['CLIENTE', 'TAROLOGO', 'ADMIN'].includes(decoded.tipo)) {
        throw new Error('Identidade inválida');
    }
    let usuario;
    if (usandoMySQL) {
        usuario = await banco.usuario.findUnique({ where: { id: decoded.id }, include: { perfilTarologo: true } });
        if (!usuario?.ativo || (usuario.tipo === 'TAROLOGO' && usuario.perfilTarologo?.status === 'BLOQUEADO')) {
            throw new Error('Conta indisponível');
        }
    } else {
        const { encontrarPorIdentidade } = require('../services/usuarios.service');
        usuario = encontrarPorIdentidade(decoded.tipo, decoded.id);
        if (usuario?.ativo === false) throw new Error('Conta indisponível');
        if (usuario?.tipo === 'TAROLOGO' && usuario.status === 'BLOQUEADO') throw new Error('Conta indisponível');
    }
    if (!usuario || usuario.email !== decoded.email || usuario.tipo !== decoded.tipo) throw new Error('Conta indisponível');
    return { id: usuario.id, nome: usuario.nome, email: usuario.email, tipo: usuario.tipo };
}

async function autenticar(req, res, next) {
    const partes = (req.headers.authorization || '').match(/^Bearer\s+(\S+)$/);
    if (!partes) return res.status(401).json({ mensagem: 'Token de acesso não fornecido ou inválido.' });
    try {
        req.usuario = await verificarToken(partes[1]);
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
module.exports = { verificarToken, autenticar, permitirPerfis, apenasAdmin };
