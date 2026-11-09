'use strict';
const { prisma } = require('../../db/client');
const { erroHttp, idPositivo } = require('../../utils/validacao');
const { tarologoPublico, excecaoBanco } = require('../../db/helpers');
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
async function alterarStatusTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const { status } = req.body || {};
        if (!['APROVADO', 'BLOQUEADO', 'PENDENTE'].includes(status)) throw erroHttp(400, 'Status inválido. Use APROVADO, BLOQUEADO ou PENDENTE.');
        const usuario = await prisma.usuario.findFirst({ where: { id, tipo: 'TAROLOGO', ativo: true } });
        if (!usuario) throw erroHttp(404, 'Tarólogo não encontrado.');
        await prisma.perfilTarologo.update({ where: { usuarioId: id }, data: { status } });
        const t = await prisma.usuario.findUnique({ where: { id }, include: { perfilTarologo: true } });
        res.json({ mensagem: `Status do tarólogo ${t.nome} alterado para ${status}.`, tarologo: tarologoPublico(t, true) });
    } catch (e) { next(excecaoBanco(e)); }
}
module.exports = { painelAdmin, listarTodosTarologos, alterarStatusTarologo, deletarTarologo: removerTarologo };
