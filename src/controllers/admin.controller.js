'use strict';

const bcrypt = require('bcryptjs');
const { demoEnabled } = require('../config');
const { erroHttp, idPositivo, publicoTarologo } = require('../utils/validacao');
const { tarologos, removerTarologo } = require('./tarologos.controller');

// Administrador não tem cadastro público; bootstrap de desenvolvimento apenas por variáveis de ambiente.
const admins = [];
if (demoEnabled() && process.env.DEMO_ADMIN_EMAIL && process.env.DEMO_ADMIN_PASSWORD) {
    if (process.env.DEMO_ADMIN_PASSWORD.length < 8) throw new Error('DEMO_ADMIN_PASSWORD deve ter ao menos 8 caracteres.');
    admins.push({
        id: 1, nome: 'Administrador de Desenvolvimento',
        email: process.env.DEMO_ADMIN_EMAIL.trim().toLowerCase(),
        senha: bcrypt.hashSync(process.env.DEMO_ADMIN_PASSWORD, 10), tipo: 'ADMIN'
    });
}

function painelAdmin(req, res) {
    res.json({ mensagem: 'Bem-vindo ao Painel Administrativo!', estatisticas: {
        statusSistema: 'Operacional', usuarioLogado: req.usuario
    }});
}

function listarTodosTarologos(req, res) {
    res.json(tarologos.map(t => publicoTarologo(t, true)));
}

function alterarStatusTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const { status } = req.body || {};
        if (!['APROVADO', 'BLOQUEADO', 'PENDENTE'].includes(status)) {
            throw erroHttp(400, 'Status inválido. Use APROVADO, BLOQUEADO ou PENDENTE.');
        }
        const tarologo = tarologos.find(t => t.id === id);
        if (!tarologo) throw erroHttp(404, 'Tarólogo não encontrado.');
        tarologo.status = status;
        res.json({ mensagem: `Status do tarólogo ${tarologo.nome} alterado para ${status}.`, tarologo: publicoTarologo(tarologo, true) });
    } catch (erro) { next(erro); }
}

module.exports = { admins, painelAdmin, listarTodosTarologos, alterarStatusTarologo, deletarTarologo: removerTarologo };
