'use strict';
const { prisma } = require('../../db/client');
const { erroHttp, idPositivo } = require('../../utils/validacao');
const { consultaPublica, transacaoSegura, excecaoBanco } = require('../../db/helpers');
const { dadosAgendamento } = require('../../utils/agendamento');
const { agendar } = require('../../services/agendamento.service');
const { chaveDaRequisicao } = require('../../services/idempotencia.service');
const { estornarConsulta } = require('../../services/carteira.service');

function criarAgendamentoController(banco = prisma) {
    return async function agendarConsulta(req, res, next) {
        try {
            const resultado = await agendar(banco, req.usuario.id, req.body, chaveDaRequisicao(req));
            res.status(resultado.statusHttp).json(resultado.resposta);
        } catch (e) { next(excecaoBanco(e)); }
    };
}
const agendarConsulta = criarAgendamentoController();

async function listarMinhasConsultas(req, res, next) {
    try {
        const where = req.usuario.tipo === 'CLIENTE' ? { idCliente: req.usuario.id } : { idTarologo: req.usuario.id };
        const lista = await prisma.consulta.findMany({ where, orderBy: { id: 'desc' },
            include: { cliente: { select: { nome: true } }, tarologo: { select: { nome: true } } } });
        res.json(lista.map(c => ({ ...consultaPublica(c), nomeCliente: c.cliente.nome, nomeTarologo: c.tarologo.nome })));
    } catch (e) { next(e); }
}

async function alterarStatusConsulta(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const { status } = req.body || {};
        const atualizada = await transacaoSegura(prisma, async tx => {
            const consulta = await tx.consulta.findUnique({ where: { id } });
            if (!consulta) throw erroHttp(404, 'Consulta não encontrada.');
            const cliente = req.usuario.tipo === 'CLIENTE' && req.usuario.id === consulta.idCliente;
            const tarologo = req.usuario.tipo === 'TAROLOGO' && req.usuario.id === consulta.idTarologo;
            if (!cliente && !tarologo) throw erroHttp(403, 'Você não participa desta consulta.');
            if (status === 'CANCELADO' && consulta.status === 'AGENDADO') {
                const atualizacao = await tx.consulta.updateMany({ where: { id, status: 'AGENDADO' }, data: { status: 'CANCELADO' } });
                if (!atualizacao.count) throw erroHttp(409, 'Consulta já alterada.');
                await estornarConsulta(tx, consulta);
            } else if (status === 'EM_ANDAMENTO' && consulta.status === 'AGENDADO' && tarologo) {
                const perfil = await tx.perfilTarologo.findUnique({ where: { usuarioId: req.usuario.id } });
                if (perfil?.status !== 'APROVADO') throw erroHttp(403, 'Tarólogo indisponível.');
                if (Date.now() < consulta.dataHora.getTime()) throw erroHttp(409, 'Aguarde o horário agendado.');
                const atualizado = await tx.consulta.updateMany({ where: { id, status: 'AGENDADO' }, data: { status: 'EM_ANDAMENTO' } });
                if (!atualizado.count) throw erroHttp(409, 'Consulta já alterada.');
            } else if (status === 'FINALIZADO' && consulta.status === 'EM_ANDAMENTO' && tarologo) {
                const atualizado = await tx.consulta.updateMany({ where: { id, status: 'EM_ANDAMENTO' }, data: { status: 'FINALIZADO' } });
                if (!atualizado.count) throw erroHttp(409, 'Consulta já alterada.');
            } else {
                throw erroHttp(409, 'Transição de status não permitida para seu perfil ou estado atual.');
            }
            return tx.consulta.findUnique({ where: { id } });
        });
        require('../../services/consulta-eventos.service').publicarEstadoConsulta(atualizada);
        res.json({ mensagem: `Status da consulta #${id} atualizado para ${atualizada.status}.`, consulta: consultaPublica(atualizada),
            ...(status === 'CANCELADO' ? { valorEstornado: atualizada.valorCentavos / 100 } : {}) });
    } catch (e) { next(excecaoBanco(e)); }
}
module.exports = { agendarConsulta, criarAgendamentoController, listarMinhasConsultas, alterarStatusConsulta, dadosAgendamento };
