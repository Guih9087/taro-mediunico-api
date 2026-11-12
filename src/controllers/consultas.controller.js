'use strict';

const { tarologos } = require('./tarologos.controller');
const { clientes } = require('./cliente.controller');
const { erroHttp, idPositivo, moedaEmCentavos } = require('../utils/validacao');

const consultas = [];
let proximoId = 1;

function agendarConsulta(req, res, next) {
    try {
        const { idTarologo, dataHora, duracaoMinutos = 30 } = req.body || {};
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
        const fim = new Date(inicio.getTime() + minutos * 60_000);
        const tarologo = tarologos.find(t => t.id === id && t.ativo !== false);
        if (!tarologo) throw erroHttp(404, 'Tarólogo não encontrado.');
        if (tarologo.status !== 'APROVADO' || !tarologo.disponivel) {
            throw erroHttp(400, 'Este tarólogo não está disponível para consultas.');
        }
        const tarifa = moedaEmCentavos(tarologo.valorMinuto, { maximo: 1000 });
        const valorCentavos = tarifa * minutos;
        const cliente = clientes.find(c => c.id === req.usuario.id && c.ativo !== false);
        if (!cliente) throw erroHttp(404, 'Cliente não encontrado.');
        const conflito = consultas.some(c => {
            if (!['AGENDADO', 'EM_ANDAMENTO'].includes(c.status)) return false;
            if (c.idTarologo !== id && c.idCliente !== cliente.id) return false;
            const cInicio = new Date(c.dataHora);
            const cFim = new Date(cInicio.getTime() + c.duracaoMinutos * 60_000);
            return inicio < cFim && fim > cInicio;
        });
        if (conflito) throw erroHttp(409, 'Já existe uma consulta neste intervalo de horário.');
        const saldoCentavos = moedaEmCentavos(cliente.saldo, { permitirZero: true, maximo: 1e9 });
        if (saldoCentavos < valorCentavos) {
            throw erroHttp(400, `Saldo insuficiente. Saldo: R$ ${(saldoCentavos / 100).toFixed(2)}, consulta: R$ ${(valorCentavos / 100).toFixed(2)}.`);
        }
        const consulta = {
            id: proximoId++, idCliente: cliente.id, idTarologo: id, dataHora: inicio.toISOString(),
            duracaoMinutos: minutos, valorTotal: valorCentavos / 100, status: 'AGENDADO', criadoEm: new Date()
        };
        // Com dados em memória, estas operações são síncronas em um único processo.
        cliente.saldo = (saldoCentavos - valorCentavos) / 100;
        consultas.push(consulta);
        return res.status(201).json({ mensagem: 'Consulta agendada com sucesso!', consulta, saldoRestante: cliente.saldo });
    } catch (erro) { next(erro); }
}

function listarMinhasConsultas(req, res) {
    const usuario = req.usuario;
    const lista = consultas.filter(c => usuario.tipo === 'CLIENTE' ? c.idCliente === usuario.id : c.idTarologo === usuario.id);
    res.json(lista);
}

function alterarStatusConsulta(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const { status } = req.body || {};
        const consulta = consultas.find(c => c.id === id);
        if (!consulta) throw erroHttp(404, 'Consulta não encontrada.');
        const usuario = req.usuario;
        const dono = (usuario.tipo === 'CLIENTE' && consulta.idCliente === usuario.id);
        const profissional = (usuario.tipo === 'TAROLOGO' && consulta.idTarologo === usuario.id);
        if (!dono && !profissional) throw erroHttp(403, 'Você não participa desta consulta.');
        if (status === 'CANCELADO' && consulta.status === 'AGENDADO') {
            const cliente = clientes.find(c => c.id === consulta.idCliente);
            if (!cliente) throw erroHttp(409, 'Cliente da consulta indisponível para estorno.');
            const saldo = moedaEmCentavos(cliente.saldo, { permitirZero: true, maximo: 1e9 });
            const estorno = moedaEmCentavos(consulta.valorTotal);
            cliente.saldo = (saldo + estorno) / 100;
            consulta.status = 'CANCELADO';
        } else if (status === 'EM_ANDAMENTO' && consulta.status === 'AGENDADO' && profissional) {
            const tarologo = tarologos.find(t => t.id === usuario.id);
            if (!tarologo || tarologo.status !== 'APROVADO') throw erroHttp(403, 'Tarólogo indisponível.');
            // O atendimento só pode começar no horário marcado.
            if (Date.now() < new Date(consulta.dataHora).getTime()) throw erroHttp(409, 'Aguarde o horário agendado.');
            consulta.status = 'EM_ANDAMENTO';
        } else if (status === 'FINALIZADO' && consulta.status === 'EM_ANDAMENTO' && profissional) {
            consulta.status = 'FINALIZADO';
        } else {
            throw erroHttp(409, 'Transição de status não permitida para seu perfil ou estado atual.');
        }
        return res.json({ mensagem: `Status da consulta #${id} atualizado para ${consulta.status}.`, consulta });
    } catch (erro) { next(erro); }
}

module.exports = { agendarConsulta, listarMinhasConsultas, alterarStatusConsulta, consultas };
