'use strict';

const bcrypt = require('bcryptjs');
const { demoEnabled } = require('../config');
const { publicoTarologo } = require('../utils/validacao');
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

function indicadores(consultas) {
    const { clientes } = require('./cliente.controller');
    return {
        totalClientes: clientes.filter(c => c.ativo !== false).length,
        totalTarologos: tarologos.filter(t => t.ativo !== false).length,
        faturamentoGlobal: consultas.filter(c => c.status === 'FINALIZADO').reduce((total, c) => total + c.valorTotal, 0)
    };
}

function obterEstatisticas(_req, res) {
    res.json(indicadores(require('./consultas.controller').consultas));
}

function painelAdmin(req, res) {
    const { consultas } = require('./consultas.controller');
    const { totalClientes, totalTarologos, faturamentoGlobal } = indicadores(consultas);
    res.json({ mensagem: 'Bem-vindo ao Painel Administrativo!', estatisticas: {
        statusSistema: 'Operacional', usuarioLogado: req.usuario,
        clientes: totalClientes, tarologos: totalTarologos, consultas: consultas.length,
        valorConsultasFinalizadas: faturamentoGlobal
    }});
}

function listarTodosTarologos(req, res) {
    res.json(tarologos.filter(t => t.ativo !== false).map(t => publicoTarologo(t, true)));
}

const { criarGestao } = require('./admin-usuarios.controller');
const profissionais = criarGestao('TAROLOGO', { lista: () => tarologos, apresentar: u => publicoTarologo(u, true) });
const clientes = criarGestao('CLIENTE', { lista: () => require('./cliente.controller').clientes });
module.exports = { admins, painelAdmin, obterEstatisticas, listarTodosTarologos, listarTarologosPaginados: profissionais.listar,
    listarClientesPaginados: clientes.listar, alterarStatusCliente: clientes.alterar,
    alterarStatusTarologo: profissionais.alterar, deletarTarologo: removerTarologo };
