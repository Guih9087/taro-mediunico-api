'use strict';

const bcrypt = require('bcryptjs');
const { demoEnabled } = require('../config');
const {
    erroHttp, idPositivo, texto, emailValido, celularValido, senhaValida, publicoCliente, apenasCampos
} = require('../utils/validacao');

// Dados de demonstração somente quando DEMO_MODE=true e NODE_ENV != production.
const clientes = demoEnabled() ? [
    { id: 1, nome: 'Cliente Demo', email: 'cliente.demo@exemplo.test', senha: bcrypt.hashSync('demo12345', 10), saldo: 100 },
    { id: 2, nome: 'Cliente Demo 2', email: 'cliente2.demo@exemplo.test', senha: bcrypt.hashSync('demo12345', 10), saldo: 50 }
] : [];


function listarClientes(req, res) {
    return res.json(clientes.filter(c => c.ativo !== false).map(publicoCliente));
}

function criarCliente(req, res, next) {
    try {
        // Nunca aceitar saldo enviado pelo visitante.
        apenasCampos(req.body, ['nome', 'email', 'celular', 'senha']);
        const nome = texto(req.body.nome, 'Nome', 100, true);
        const email = emailValido(req.body.email);
        const celularInformado = celularValido(req.body.celular);
        const senha = senhaValida(req.body.senha);
        const { encontrarPorEmail } = require('../services/usuarios.service');
        if (encontrarPorEmail(email)) throw erroHttp(409, 'Este e-mail não está disponível. Entre para continuar.');
        const novoCliente = { id: require('../services/usuarios.service').proximoId(), nome, email, acessoConta: { celularInformado }, saldo: 0, senha: bcrypt.hashSync(senha, 10) };
        clientes.push(novoCliente);
        require('../services/seguranca-conta').evento(null, novoCliente.id, 'CONTA_CRIADA', { perfil: 'CLIENTE' });
        return res.status(201).json({ mensagem: 'Cliente criado com sucesso.', cliente: { id: novoCliente.id, nome, saldo: 0 } });
    } catch (erro) { next(erro); }
}

function atualizarCliente(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        if (req.usuario.id !== id) throw erroHttp(403, 'Você só pode alterar sua própria conta.');
        apenasCampos(req.body, ['nome']);
        const nome = texto(req.body.nome, 'Nome', 100, true);
        const cliente = clientes.find(c => c.id === id);
        if (!cliente) throw erroHttp(404, 'Cliente não encontrado.');
        cliente.nome = nome;
        return res.json({ mensagem: 'Cliente atualizado com sucesso.', cliente: publicoCliente(cliente) });
    } catch (erro) { next(erro); }
}

function deletarCliente(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const index = clientes.findIndex(c => c.id === id);
        if (index < 0 || clientes[index].ativo === false) throw erroHttp(404, 'Cliente não encontrado.');
        if (clientes[index].saldo !== 0) throw erroHttp(409, 'Cliente possui saldo; resolva-o antes de desativar a conta.');
        const { consultas } = require('./consultas.controller');
        const profissional = require('../services/usuarios.service').profissionalDoCliente(id);
        if (consultas.some(c => (c.idCliente === id || c.idTarologo === profissional?.id) && ['AGENDADO', 'EM_ANDAMENTO'].includes(c.status))) {
            throw erroHttp(409, 'Cliente possui consultas ativas.');
        }
        clientes[index].ativo = false;
        require('../services/auditoria-admin.service').registrarAcao(req.usuario, id, 'CLIENTE', { alterado: true, anterior: 'ATIVO', atual: 'INATIVO' });
        return res.json({ mensagem: `Cliente com ID ${id} desativado (histórico preservado).` });
    } catch (erro) { next(erro); }
}

function verSaldo(req, res, next) {
    try {
        const cliente = clientes.find(c => c.id === req.usuario.id);
        if (!cliente) throw erroHttp(404, 'Cliente não encontrado.');
        return res.json({ cliente: cliente.nome, saldo: cliente.saldo });
    } catch (erro) { next(erro); }
}

function adicionarSaldo(req, res) {
    // Retirada proposital da recarga livre: somente webhook autenticado do gateway poderá creditar saldo.
    return res.status(503).json({
        mensagem: 'Recargas temporariamente indisponíveis até a integração de pagamentos verificados.'
    });
}

module.exports = { listarClientes, criarCliente, atualizarCliente, deletarCliente, verSaldo, adicionarSaldo, clientes };
