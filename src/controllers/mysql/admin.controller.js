'use strict';
const { profissionais: filtroProfissional } = require('../../services/perfis.service');
const { incluirNome, protegerRascunho } = require('../../services/admin-usuarios.service');
const { prisma } = require('../../db/client');
const { tarologoPublico } = require('../../db/helpers');
const { removerTarologo } = require('./tarologos.controller');

async function indicadores() {
    const [totalClientes, totalTarologos, faturamento] = await Promise.all([
        prisma.usuario.count({ where: { tipo: 'CLIENTE', ativo: true } }),
        prisma.usuario.count({ where: { ...filtroProfissional, ativo: true } }),
        prisma.consulta.aggregate({ where: { status: 'FINALIZADO' }, _sum: { valorCentavos: true } })
    ]);
    return { totalClientes, totalTarologos, faturamentoGlobal: (faturamento._sum.valorCentavos || 0) / 100 };
}

async function obterEstatisticas(_req, res, next) {
    try {
        res.json(await indicadores());
    } catch (e) { next(e); }
}

async function painelAdmin(req, res, next) {
    try {
        const [{ totalClientes, totalTarologos, faturamentoGlobal }, consultas] = await Promise.all([
            indicadores(), prisma.consulta.count()
        ]);
        res.json({ mensagem: 'Bem-vindo ao Painel Administrativo!', estatisticas: {
            statusSistema: 'Operacional', usuarioLogado: req.usuario,
            clientes: totalClientes, tarologos: totalTarologos, consultas, valorConsultasFinalizadas: faturamentoGlobal
        } });
    } catch (e) { next(e); }
}
async function listarTodosTarologos(req, res, next) {
    try {
        const lista = await prisma.usuario.findMany({ where: { ...filtroProfissional, ativo: true },
            include: { perfilTarologo: true, ...incluirNome }, orderBy: { id: 'asc' } });
        res.json(lista.map(t => tarologoPublico(protegerRascunho(t), true)));
    } catch (e) { next(e); }
}
const { criarGestao } = require('../admin-usuarios.controller');
const profissionais = criarGestao('TAROLOGO', { banco: prisma, apresentar: u => tarologoPublico(u, true) });
const clientes = criarGestao('CLIENTE', { banco: prisma });
module.exports = { painelAdmin, obterEstatisticas, listarTodosTarologos, listarTarologosPaginados: profissionais.listar,
    listarClientesPaginados: clientes.listar, alterarStatusCliente: clientes.alterar,
    alterarStatusTarologo: profissionais.alterar, deletarTarologo: removerTarologo };
