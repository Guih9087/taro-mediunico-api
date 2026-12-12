'use strict';
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../../config');
const { prisma } = require('../../db/client');
const { emailValido, erroHttp } = require('../../utils/validacao');
async function login(req, res, next) {
    try {
        const { email, senha } = req.body || {};
        if (typeof senha !== 'string' || !senha) throw erroHttp(400, 'E-mail e senha são obrigatórios.');
        const usuario = await prisma.usuario.findUnique({ where: { email: emailValido(email) }, include: { perfilTarologo: true } });
        if (!usuario?.ativo || !bcrypt.compareSync(senha, usuario.senha) ||
            (usuario.tipo === 'TAROLOGO' && usuario.perfilTarologo?.status === 'BLOQUEADO')) {
            throw erroHttp(401, 'Credenciais inválidas.');
        }
        const token = jwt.sign({ id: usuario.id, email: usuario.email, tipo: usuario.tipo }, jwtSecret(), { algorithm: 'HS256', expiresIn: '8h' });
        res.json({ mensagem: 'Login realizado com sucesso!', token,
            usuario: { id: usuario.id, nome: usuario.nome, email: usuario.email, tipo: usuario.tipo } });
    } catch (erro) { next(erro); }
}
module.exports = { login };
