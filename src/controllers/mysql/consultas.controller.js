'use strict';
const { incluirNome, nomeProfissional } = require('../../services/perfis.service');
const { prisma } = require('../../db/client');
const { erroHttp, idPositivo } = require('../../utils/validacao');
const { consultaPublica, transacaoSegura, excecaoBanco } = require('../../db/helpers');
const { dadosAgendamento } = require('../../utils/agendamento');
const { agendar } = require('../../services/agendamento.service');
const { chaveDaRequisicao } = require('../../services/idempotencia.service');
const { estornarConsulta } = require('../../services/carteira.service');
const { obterAtendimento } = require('../../services/atendimento/runtime');
const { verificarToken } = require('../../middlewares/auth.middlewares');
const ator = req => ({ id: req.usuario.id, tipo: req.usuario.tipo });
const validarIdentidade = req => tx => verificarToken((req.headers.authorization || '').replace(/^Bearer\s+/i, ''), tx);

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
        const janela=req.janelaConsultas;
        if (janela) where.status={in:janela.estados};
        const lista = await prisma.consulta.findMany({ where,
            ...(janela ? {skip:janela.skip,take:janela.take+1,orderBy:[{dataHora:janela.historico?'desc':'asc'},{id:'desc'}]} : {orderBy:{id:'desc'}}),
            include: { cliente: { select: { nome: true } }, tarologo: { select: { nome: true, tipo: true, ...incluirNome } } } });
        const dados=lista.map(c => ({ ...consultaPublica(c), nomeCliente: c.cliente.nome, nomeTarologo: nomeProfissional(c.tarologo),
            ...(obterAtendimento() ? { protecaoAtendimento: true } : {}),
            mesaPersistente: !!require('../../services/mesa-astral/runtime').obterMesa() }));
        res.json(janela ? {dados:dados.slice(0,janela.take),mais:dados.length>janela.take} : dados);
    } catch (e) { next(e); }
}

async function alterarStatusConsulta(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const { status } = req.body || {};
        const protegido = obterAtendimento();
        if (protegido) {
            const atendimento = await protegido.alterarStatus(id, status, ator(req), req.body?.revisaoAtendimento, validarIdentidade(req));
            const consulta = await prisma.consulta.findUnique({ where: { id } });
            const pendente = atendimento.estadoLiquidacao === 'PENDENTE';
            return res.status(pendente ? 202 : 200).json({ mensagem: pendente ? 'Atendimento encerrado; liquidação pendente de confirmação.' : 'Atendimento atualizado.',
                consulta: { ...consultaPublica(consulta), protecaoAtendimento: true }, atendimento,
                ...(atendimento.estadoLiquidacao === 'CONCLUIDA' ? { valorEstornado: atendimento.estornoCentavos / 100 } : {}) });
        }
        const atualizada = await transacaoSegura(prisma, async tx => {
            const consulta = await tx.consulta.findUnique({ where: { id } });
            if (!consulta) throw erroHttp(404, 'Consulta não encontrada.');
            const atual = await validarIdentidade(req)(tx);
            if (atual.tipo === 'TAROLOGO' && atual.statusProfissional !== 'APROVADO') throw erroHttp(403, 'Tarólogo indisponível.');
            const cliente = atual.tipo === 'CLIENTE' && atual.id === consulta.idCliente;
            const tarologo = atual.tipo === 'TAROLOGO' && atual.id === consulta.idTarologo;
            if (!cliente && !tarologo) throw erroHttp(403, 'Você não participa desta consulta.');
            if (status === 'CANCELADO' && consulta.status === 'AGENDADO') {
                const atualizacao = await tx.consulta.updateMany({ where: { id, status: 'AGENDADO' }, data: { status: 'CANCELADO' } });
                if (!atualizacao.count) throw erroHttp(409, 'Consulta já alterada.');
                await estornarConsulta(tx, consulta);
            } else if (status === 'EM_ANDAMENTO' && consulta.status === 'AGENDADO' && tarologo) {
                if (Date.now() < consulta.dataHora.getTime()) throw erroHttp(409, 'Aguarde o horário agendado.');
                const atualizado = await tx.consulta.updateMany({ where: { id, status: 'AGENDADO' }, data: { status: 'EM_ANDAMENTO' } });
                if (!atualizado.count) throw erroHttp(409, 'Consulta já alterada.');
            } else if (status === 'FINALIZADO' && consulta.status === 'EM_ANDAMENTO' && tarologo) {
                const atualizado = await tx.consulta.updateMany({ where: { id, status: 'EM_ANDAMENTO' }, data: { status: 'FINALIZADO' } });
                if (!atualizado.count) throw erroHttp(409, 'Consulta já alterada.');
            } else {
                throw erroHttp(409, 'Transição de status não permitida para seu perfil ou estado atual.');
            }
            await require('../../services/notificacoes').consulta(tx,consulta,status);
            return tx.consulta.findUnique({ where: { id } });
        });
        require('../../services/consulta-eventos.service').publicarEstadoConsulta(atualizada);
        res.json({ mensagem: `Status da consulta #${id} atualizado para ${atualizada.status}.`, consulta: consultaPublica(atualizada),
            ...(status === 'CANCELADO' ? { valorEstornado: atualizada.valorCentavos / 100 } : {}) });
    } catch (e) { next(excecaoBanco(e)); }
}
module.exports = { agendarConsulta, criarAgendamentoController, listarMinhasConsultas, alterarStatusConsulta, dadosAgendamento };
