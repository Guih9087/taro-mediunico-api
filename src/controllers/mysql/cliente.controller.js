'use strict';
const bcrypt = require('bcryptjs');
const { prisma } = require('../../db/client');
const { erroHttp, idPositivo, texto, emailValido, celularValido, senhaValida, apenasCampos } = require('../../utils/validacao');
const { clientePublico, excecaoBanco } = require('../../db/helpers');

async function listarClientes(req, res, next) {
    try {
        const lista = await prisma.usuario.findMany({ where: { tipo: 'CLIENTE', ativo: true }, orderBy: { id: 'asc' } });
        res.json(lista.map(clientePublico));
    } catch (e) { next(e); }
}
async function criarCliente(req, res, next) {
    try {
        apenasCampos(req.body, ['nome', 'email', 'celular', 'senha']);
        const nome = texto(req.body.nome, 'Nome', 100, true);
        const email = emailValido(req.body.email);
        const celularInformado = celularValido(req.body.celular);
        const senha = bcrypt.hashSync(senhaValida(req.body.senha), 10);
        const cliente = await prisma.usuario.create({ data: { nome, email, senha, eventosSeguranca: { create: require('../../services/seguranca-conta').criacao }, acessoConta: { create: { celularInformado } }, tipo: 'CLIENTE' } });
        res.status(201).json({ mensagem: 'Cliente criado com sucesso.', cliente: { id: cliente.id, nome, saldo: 0 } });
    } catch (e) {
        next(e.code === 'P2002' ? erroHttp(409, 'Este e-mail não está disponível. Entre para continuar.') : excecaoBanco(e));
    }
}
async function atualizarCliente(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        if (id !== req.usuario.id) throw erroHttp(403, 'Você só pode alterar sua própria conta.');
        apenasCampos(req.body, ['nome']);
        const nome = texto(req.body.nome, 'Nome', 100, true);
        const atualizado = await prisma.usuario.update({ where: { id, tipo: 'CLIENTE', ativo: true }, data: { nome } });
        res.json({ mensagem: 'Cliente atualizado com sucesso.', cliente: clientePublico(atualizado) });
    } catch (e) {
        next(excecaoBanco(e));
    }
}
async function deletarCliente(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const usuario = await prisma.usuario.findFirst({ where: { id, tipo: 'CLIENTE', ativo: true } });
        if (!usuario) throw erroHttp(404, 'Cliente não encontrado.');
        if (usuario.saldoCentavos !== 0) throw erroHttp(409, 'Cliente possui saldo; resolva-o antes de desativar a conta.');
        const ativas = await prisma.consulta.count({ where: { OR: [{ idCliente: id }, { idTarologo: id }], status: { in: ['AGENDADO', 'EM_ANDAMENTO'] } } });
        if (ativas) throw erroHttp(409, 'Cliente possui consultas ativas.');
        await prisma.$transaction(async tx => {
            await tx.usuario.update({ where: { id }, data: { ativo: false } });
            await require('../../services/seguranca-conta').evento(tx, id, 'DESATIVACAO_CLIENTE',
                { administradorId: req.usuario.id, gravidade: 'ATENCAO' });
        });
        require('../../services/auditoria-admin.service').registrarAcao(req.usuario, id, 'CLIENTE', { alterado: true, anterior: 'ATIVO', atual: 'INATIVO' });
        res.json({ mensagem: `Cliente com ID ${id} desativado (histórico preservado).` });
    } catch (e) { next(excecaoBanco(e)); }
}
async function verSaldo(req, res, next) {
    try {
        const u = await prisma.usuario.findFirst({ where: { id: req.usuario.id, tipo: 'CLIENTE', ativo: true } });
        if (!u) throw erroHttp(404, 'Cliente não encontrado.');
        res.json({ cliente: u.nome, saldo: u.saldoCentavos / 100 });
    } catch (e) { next(e); }
}
function adicionarSaldo(req, res) {
    res.status(503).json({ mensagem: 'Recargas temporariamente indisponíveis até a integração de pagamentos verificados.' });
}
module.exports = { listarClientes, criarCliente, atualizarCliente, deletarCliente, verSaldo, adicionarSaldo };
