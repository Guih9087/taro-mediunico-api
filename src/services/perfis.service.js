'use strict';
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { jwtSecret } = require('../config');
const { emailValido, erroHttp } = require('../utils/validacao');

// Usuario.tipo identifica a origem da conta. O vínculo pertence à conta e não ao e-mail.
const profissionais = { tipo: { in: ['CLIENTE', 'TAROLOGO'] }, perfilTarologo: { isNot: null } };
const incluirNome = { cadastroProfissional: { select: { nomeProfissional: true } } };
const incluirSessao = { acessoConta: { select: { versaoSessao: true, emailVerificadoEm: true } }, perfilTarologo: true, cadastroProfissional: { select: { nomeProfissional: true, estado: true } } };
const nomeProfissional = u => u.tipo === 'CLIENTE'
    ? u.cadastroProfissional?.nomeProfissional || '' : u.nome;

function permitido(u, tipo) {
    if (!u?.ativo) return false;
    if (tipo === 'TAROLOGO') return ['CLIENTE','TAROLOGO'].includes(u.tipo) &&
        ['APROVADO','PENDENTE'].includes(u.perfilTarologo?.status);
    return ['ADMIN','CLIENTE'].includes(tipo) && u.tipo === tipo;
}
function participa(u, tipo, consulta) {
    if (!permitido(u, tipo)) return false;
    if (tipo === 'CLIENTE') return consulta.idCliente === u.id;
    return tipo === 'TAROLOGO' && u.perfilTarologo.status === 'APROVADO' && consulta.idTarologo === u.id;
}
function projetar(u, tipo) {
    if (!permitido(u, tipo)) throw erroHttp(403, 'Área indisponível para esta conta.');
    const profissional = tipo === 'TAROLOGO';
    return { id: profissional ? (u.perfilTarologo.usuarioId ?? u.id) : u.id,
        nome: profissional ? nomeProfissional(u) : u.nome, email: u.email, tipo,
        ...(tipo !== 'ADMIN' ? { cliente: u.tipo === 'CLIENTE', idProfissional: u.perfilTarologo?.usuarioId ?? null,
            statusProfissional: u.perfilTarologo?.status ?? null,
            estadoCadastro: u.cadastroProfissional?.estado ?? null } : {}) };
}
function emitir(usuario, exp, versao = 0) {
    const { id, email, tipo } = usuario;
    // A troca de área conserva a expiração original.
    const token = jwt.sign({ id, email, tipo, versao, exp: exp ?? Math.floor(Date.now() / 1000) + 8 * 3600 },
        jwtSecret(), { algorithm: 'HS256' });
    return { mensagem: 'Login realizado com sucesso!', token, usuario };
}
function criarLogin(buscar) {
    return async function login(req, res, next) {
        try {
            const { email, senha, perfil } = req.body || {};
            if (typeof senha !== 'string' || !senha) throw erroHttp(400, 'E-mail e senha são obrigatórios.');
            const u = await buscar(emailValido(email));
            const tipo = perfil ?? u?.tipo;
            if (!u?.ativo || !bcrypt.compareSync(senha, u.senha) || !permitido(u, tipo))
                throw erroHttp(401, 'Não foi possível entrar. Confira o e-mail e a senha atual da conta.');
            return res.json(emitir(projetar(u, tipo), undefined, u.acessoConta?.versaoSessao));
        } catch (e) { next(e); }
    };
}
module.exports = { profissionais, incluirNome, incluirSessao, nomeProfissional, participa, projetar, emitir, criarLogin };
