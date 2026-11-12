'use strict';
const { prisma } = require('../../db/client');
const { tarologoPublico } = require('../../db/helpers');
const { removerTarologo } = require('./tarologos.controller');

async function painelAdmin(req, res, next) {
    try {
        const [clientes, tarologos, consultas, faturamento] = await Promise.all([
            prisma.usuario.count({ where: { tipo: 'CLIENTE', ativo: true } }),
            prisma.usuario.count({ where: { tipo: 'TAROLOGO', ativo: true } }),
            prisma.consulta.count(),
            prisma.consulta.aggregate({ where: { status: 'FINALIZADO' }, _sum: { valorCentavos: true } })
        ]);
        res.json({ mensagem: 'Bem-vindo ao Painel Administrativo!', estatisticas: {
            statusSistema: 'Operacional', usuarioLogado: req.usuario,
            clientes, tarologos, consultas, valorConsultasFinalizadas: (faturamento._sum.valorCentavos || 0) / 100
        } });
    } catch (e) { next(e); }
}
async function listarTodosTarologos(req, res, next) {
    try {
        const lista = await prisma.usuario.findMany({ where: { tipo: 'TAROLOGO', ativo: true },
            include: { perfilTarologo: true }, orderBy: { id: 'asc' } });
        res.json(lista.map(t => tarologoPublico(t, true)));
    } catch (e) { next(e); }
}
const { criarGestao } = require('../admin-usuarios.controller');
const profissionais = criarGestao('TAROLOGO', { banco: prisma, apresentar: u => tarologoPublico(u, true) });
const clientes = criarGestao('CLIENTE', { banco: prisma });
module.exports = { painelAdmin, listarTodosTarologos, listarTarologosPaginados: profissionais.listar,
    listarClientesPaginados: clientes.listar, alterarStatusCliente: clientes.alterar,
    alterarStatusTarologo: profissionais.alterar, deletarTarologo: removerTarologo };
