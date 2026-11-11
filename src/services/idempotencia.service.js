'use strict';
const { createHash } = require('node:crypto');
const { erroHttp } = require('../utils/validacao');
const { transacaoSegura, excecaoBanco, erroTransitorioBanco } = require('../db/helpers');

class DisputaReserva extends Error {
    constructor(original) {
        super('Disputa pela reserva idempotente.');
        this.original = original;
    }
}

function conflitoDaReserva(erro) {
    if (erro.code !== 'P2002') return false;
    const alvo = erro.meta?.target;
    // Sem meta, a confirmação exige leitura da própria chave após rollback.
    if (alvo == null) return true;
    if (Array.isArray(alvo)) return alvo.length === 3 && ['idUsuario', 'escopo', 'chaveHash'].every(c => alvo.includes(c));
    return alvo === 'OperacaoIdempotente_usuario_escopo_chave_key';
}

const ESCOPO = 'AGENDAR_V1';
function hash(texto) { return createHash('sha256').update(texto, 'utf8').digest('hex'); }

function chaveDaRequisicao(req) {
    const cabecalhos = req.rawHeaders || [];
    let ocorrencias = 0;
    for (let i = 0; i < cabecalhos.length; i += 2) {
        if (cabecalhos[i].toLowerCase() === 'idempotency-key') ocorrencias++;
    }
    if (ocorrencias > 1) throw erroHttp(400, 'Envie apenas um cabeçalho Idempotency-Key.');
    return req.headers?.['idempotency-key'];
}

function identificarOperacao(idUsuario, chave, dados) {
    if (chave === undefined) return null;
    // Não aplicar trim/lowercase a um identificador opaco.
    if (typeof chave !== 'string' || !/^[\x21-\x7e]{1,191}$/.test(chave)) {
        throw erroHttp(400, 'Idempotency-Key deve conter de 1 a 191 caracteres ASCII visíveis, sem espaços.');
    }
    return {
        idUsuario, escopo: ESCOPO, chaveHash: hash(chave),
        payloadHash: hash(JSON.stringify([ESCOPO, dados.id, dados.inicio.toISOString(), dados.minutos]))
    };
}

function whereOperacao(identidade) {
    const { idUsuario, escopo, chaveHash } = identidade;
    return { idUsuario_escopo_chaveHash: { idUsuario, escopo, chaveHash } };
}

function recuperarResultado(registro, identidade) {
    if (!registro) return null;
    if (registro.payloadHash !== identidade.payloadHash) throw erroHttp(409, 'Idempotency-Key já utilizada com outro agendamento.');
    if (registro.estado === 'PROCESSANDO') {
        throw erroHttp(409, 'Operação pendente de confirmação. Repita a tentativa com a mesma Idempotency-Key.');
    }
    if (registro.estado !== 'CONCLUIDA' || registro.statusHttp !== 201 || !registro.idConsulta ||
        !registro.resposta || typeof registro.resposta !== 'object' || registro.resposta.consulta?.id !== registro.idConsulta) {
        throw erroHttp(409, 'Resultado idempotente inconsistente; solicite verificação da operação.');
    }
    return { statusHttp: registro.statusHttp, resposta: registro.resposta };
}

async function executarComIdempotencia(prisma, identidade, executar) {
    let resultadoPreparado = false;
    try {
        return await transacaoSegura(prisma, async tx => {
            resultadoPreparado = false;
            let reserva;
            if (identidade) {
                const existente = await tx.operacaoIdempotente.findUnique({ where: whereOperacao(identidade) });
                const recuperado = recuperarResultado(existente, identidade);
                if (recuperado) { resultadoPreparado = true; return recuperado; }
                // A reserva nunca é confirmada separadamente da consulta e do débito.
                try {
                    reserva = await tx.operacaoIdempotente.create({ data: identidade });
                } catch (erro) {
                    if (conflitoDaReserva(erro)) throw new DisputaReserva(erro);
                    throw erro;
                }
            }
            const resultado = await executar(tx);
            if (identidade) {
                await tx.operacaoIdempotente.update({ where: { id: reserva.id }, data: {
                    estado: 'CONCLUIDA', idConsulta: resultado.resposta.consulta.id,
                    statusHttp: resultado.statusHttp, resposta: resultado.resposta
                } });
            }
            resultadoPreparado = true;
            return resultado;
        });
    } catch (erro) {
        if (!identidade || erro.status) throw erro;
        const disputa = erro instanceof DisputaReserva;
        const original = disputa ? erro.original : erro;
        if (!disputa && !erroTransitorioBanco(original)) {
            const classificado = excecaoBanco(original);
            // P2004 e demais falhas definitivas não são confirmação incerta.
            // P2034 já esgotou o retry do helper; P2002 fora da reserva é unique de domínio.
            if (classificado !== original) throw classificado;
            if (!resultadoPreparado) throw original;
        }
        // Só disputa, falha transitória ou erro depois do retorno do callback
        // exigem leitura de recuperação. Nunca cobrar novamente neste catch.
        try {
            const recuperado = await transacaoSegura(prisma, async tx => recuperarResultado(
                await tx.operacaoIdempotente.findUnique({ where: whereOperacao(identidade) }), identidade));
            if (recuperado) return recuperado;
        } catch (recuperacao) {
            if (recuperacao.status) throw recuperacao;
            throw excecaoBanco(recuperacao, { idempotencia: true });
        }
        // Sem resultado: conservar a categoria original, inclusive falhas desconhecidas.
        throw excecaoBanco(original, { idempotencia: true, reservaIdempotente: disputa });
    }
}

module.exports = { chaveDaRequisicao, identificarOperacao, executarComIdempotencia };
