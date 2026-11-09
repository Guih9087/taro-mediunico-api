'use strict';
const { prisma } = require('../../db/client');
const { erroHttp, idPositivo } = require('../../utils/validacao');
const { consultaPublica, transacaoSegura, excecaoBanco } = require('../../db/helpers');

function dadosAgendamento(body) {
    const { idTarologo, dataHora, duracaoMinutos = 30 } = body || {};
    const id = idPositivo(idTarologo, 'ID do tarólogo');
    if (typeof dataHora !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(dataHora)) {
        throw erroHttp(400, 'Informe dataHora em ISO 8601 com fuso horário.');
    }
    const minutos = Number(duracaoMinutos);
    if (!Number.isSafeInteger(minutos) || minutos < 10 || minutos > 240) {
        throw erroHttp(400, 'A duração deve ser de 10 a 240 minutos inteiros.');
    }
    const inicio = new Date(dataHora);
    if (Number.isNaN(inicio.getTime()) || inicio <= new Date()) {
        throw erroHttp(400, 'A data e hora devem ser válidas e futuras.');
    }
    const fim = new Date(inicio.getTime() + minutos * 60000);
    return { id, inicio, fim, minutos };
}

async function agendarConsulta(req, res, next) {
    try {
        const { id, inicio, fim, minutos } = dadosAgendamento(req.body);
        const resultado = await transacaoSegura(prisma, async tx => {
            const tarologo = await tx.usuario.findFirst({ where: { id, tipo: 'TAROLOGO', ativo: true }, include: { perfilTarologo: true } });
            if (!tarologo) throw erroHttp(404, 'Tarólogo não encontrado.');
            const perfil = tarologo.perfilTarologo;
            if (perfil?.status !== 'APROVADO' || !perfil.disponivel || perfil.valorMinutoCentavos < 1) {
                throw erroHttp(400, 'Este tarólogo não está disponível para consultas.');
            }
            const valorCentavos = perfil.valorMinutoCentavos * minutos;
            if (!Number.isSafeInteger(valorCentavos) || valorCentavos <= 0) throw erroHttp(400, 'Tarifa inválida.');
            const conflito = await tx.consulta.findFirst({ where: {
                status: { in: ['AGENDADO', 'EM_ANDAMENTO'] },
                OR: [{ idCliente: req.usuario.id }, { idTarologo: id }],
                dataHora: { lt: fim }, fimPrevisto: { gt: inicio }
            } });
            if (conflito) throw erroHttp(409, 'Já existe uma consulta neste intervalo de horário.');
            const desconto = await tx.usuario.updateMany({ where: {
                id: req.usuario.id, tipo: 'CLIENTE', ativo: true, saldoCentavos: { gte: valorCentavos }
            }, data: { saldoCentavos: { decrement: valorCentavos } } });
            if (!desconto.count) {
                const cliente = await tx.usuario.findUnique({ where: { id: req.usuario.id } });
                if (!cliente?.ativo) throw erroHttp(404, 'Cliente não encontrado.');
                throw erroHttp(400, `Saldo insuficiente. Saldo: R$ ${(cliente.saldoCentavos / 100).toFixed(2)}, consulta: R$ ${(valorCentavos / 100).toFixed(2)}.`);
            }
            const consulta = await tx.consulta.create({ data: {
                idCliente: req.usuario.id, idTarologo: id, dataHora: inicio, fimPrevisto: fim,
                duracaoMinutos: minutos, valorCentavos, status: 'AGENDADO'
            } });
            await tx.movimentoCarteira.create({ data: {
                idUsuario: req.usuario.id, idConsulta: consulta.id, tipo: 'DEBITO_CONSULTA',
                valorCentavos: -valorCentavos, chaveIdempotencia: `consulta:${consulta.id}:debito`
            } });
            const saldoAtualizado = await tx.usuario.findUnique({ where: { id: req.usuario.id }, select: { saldoCentavos: true } });
            return { consulta, saldoRestante: saldoAtualizado.saldoCentavos / 100 };
        });
        res.status(201).json({ mensagem: 'Consulta agendada com sucesso!', consulta: consultaPublica(resultado.consulta), saldoRestante: resultado.saldoRestante });
    } catch (e) { next(excecaoBanco(e)); }
}

async function listarMinhasConsultas(req, res, next) {
    try {
        const where = req.usuario.tipo === 'CLIENTE' ? { idCliente: req.usuario.id } : { idTarologo: req.usuario.id };
        const lista = await prisma.consulta.findMany({ where, orderBy: { id: 'desc' } });
        res.json(lista.map(consultaPublica));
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
                await tx.usuario.update({ where: { id: consulta.idCliente }, data: { saldoCentavos: { increment: consulta.valorCentavos } } });
                await tx.movimentoCarteira.create({ data: {
                    idUsuario: consulta.idCliente, idConsulta: id, tipo: 'ESTORNO_CONSULTA',
                    valorCentavos: consulta.valorCentavos, chaveIdempotencia: `consulta:${id}:estorno`
                } });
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
        res.json({ mensagem: `Status da consulta #${id} atualizado para ${atualizada.status}.`, consulta: consultaPublica(atualizada) });
    } catch (e) { next(excecaoBanco(e)); }
}
module.exports = { agendarConsulta, listarMinhasConsultas, alterarStatusConsulta, dadosAgendamento };
