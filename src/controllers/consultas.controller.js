'use strict';

const { tarologos } = require('./tarologos.controller');
const { clientes } = require('./cliente.controller');
const { erroHttp, idPositivo, moedaEmCentavos } = require('../utils/validacao');
const { dadosAgendamento } = require('../utils/agendamento');
const { identificarOperacao, chaveDaRequisicao } = require('../services/idempotencia.service');

const consultas = [];
// Apenas modo memory; no MySQL a reserva e o resultado sao persistidos na transacao.
const operacoes = new Map();
let proximoId = 1;

function agendarConsulta(req, res, next) {
    try {
        const { id, inicio, fim, minutos } = dadosAgendamento(req.body, { exigirFuturo: false });
        const identidade = identificarOperacao(req.usuario.id, chaveDaRequisicao(req), { id, inicio, minutos });
        const chave = identidade && `${identidade.idUsuario}:${identidade.escopo}:${identidade.chaveHash}`;
        const anterior = chave && operacoes.get(chave);
        if (anterior) {
            if (anterior.payloadHash !== identidade.payloadHash) throw erroHttp(409, 'Idempotency-Key já utilizada com outro agendamento.');
            return res.status(201).json(structuredClone(anterior.resposta));
        }
        if (inicio <= new Date()) {
            throw erroHttp(400, 'A data e hora devem ser válidas e futuras.');
        }
        const tarologo = tarologos.find(t => t.id === id && t.ativo !== false);
        if (!tarologo) throw erroHttp(404, 'Tarólogo não encontrado.');
        if (tarologo.clienteId === req.usuario.id) throw erroHttp(409, 'Você não pode agendar uma consulta consigo.');
        if (tarologo.status !== 'APROVADO' || !tarologo.disponivel) {
            throw erroHttp(400, 'Este tarólogo não está disponível para consultas.');
        }
        const agenda = require('../services/agenda');
        agenda.conferir(agenda.memoria.get(id),inicio,fim);
        const tarifa = moedaEmCentavos(tarologo.valorMinuto, { maximo: 1000 });
        const valorCentavos = tarifa * minutos;
        const cliente = clientes.find(c => c.id === req.usuario.id && c.ativo !== false);
        if (!cliente) throw erroHttp(404, 'Cliente não encontrado.');
        const conflito = consultas.some(c => {
            if (!['AGENDADO', 'EM_ANDAMENTO'].includes(c.status)) return false;
            if (c.idTarologo !== id && c.idCliente !== cliente.id && c.idCliente !== tarologo.clienteId &&
                !tarologos.some(t => t.id === c.idTarologo && t.clienteId === cliente.id)) return false;
            const cInicio = new Date(c.dataHora);
            const cFim = new Date(cInicio.getTime() + c.duracaoMinutos * 60_000);
            return inicio < cFim && fim > cInicio;
        });
        if (conflito) throw Object.assign(erroHttp(409, 'Já existe uma consulta neste intervalo de horário.'), { codigo: 'HORARIO_INDISPONIVEL' });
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
        require('../services/notificacoes').consulta(null,consulta,'AGENDADO');
        const resposta = JSON.parse(JSON.stringify({ mensagem: 'Consulta agendada com sucesso!', consulta, saldoRestante: cliente.saldo }));
        if (chave) operacoes.set(chave, { payloadHash: identidade.payloadHash, resposta: structuredClone(resposta) });
        return res.status(201).json(resposta);
    } catch (erro) { next(erro); }
}

function listarMinhasConsultas(req, res) {
    const usuario = req.usuario;
    const lista = consultas.filter(c => usuario.tipo === 'CLIENTE' ? c.idCliente === usuario.id : c.idTarologo === usuario.id);
    const janela=req.janelaConsultas;
    const parte=janela ? lista.filter(c=>janela.estados.includes(c.status))
        .sort((a,b)=>(Date.parse(a.dataHora)-Date.parse(b.dataHora))*(janela.historico?-1:1))
        .slice(janela.skip,janela.skip+janela.take+1) : lista;
    const dados=parte.map(c => ({ ...c, nomeCliente: clientes.find(u => u.id === c.idCliente)?.nome ?? null,
        nomeTarologo: tarologos.find(u => u.id === c.idTarologo)?.nome ?? null }));
    res.json(janela ? {dados:dados.slice(0,janela.take),mais:dados.length>janela.take} : dados);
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
        require('../services/notificacoes').consulta(null,consulta,status);
        require('../services/consulta-eventos.service').publicarEstadoConsulta(consulta);
        return res.json({ mensagem: `Status da consulta #${id} atualizado para ${consulta.status}.`, consulta,
            ...(status === 'CANCELADO' ? { valorEstornado: consulta.valorTotal } : {}) });
    } catch (erro) { next(erro); }
}

module.exports = { agendarConsulta, listarMinhasConsultas, alterarStatusConsulta, consultas };
