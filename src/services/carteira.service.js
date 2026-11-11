'use strict';
const { erroHttp } = require('../utils/validacao');
const { INT_MAX, TARIFA_MINUTO_MAX, CONSULTA_MAX, DURACAO_MIN, DURACAO_MAX } = require('../utils/limites');

function calcularValorConsulta(tarifa, minutos) {
    if (!Number.isInteger(tarifa) || tarifa < 1 || tarifa > TARIFA_MINUTO_MAX ||
        !Number.isInteger(minutos) || minutos < DURACAO_MIN || minutos > DURACAO_MAX) {
        throw erroHttp(400, 'Tarifa ou duração inválida.');
    }
    const valor = tarifa * minutos;
    if (!Number.isSafeInteger(valor) || valor < 1 || valor > CONSULTA_MAX) throw erroHttp(400, 'Valor de consulta fora dos limites.');
    return valor;
}

async function estornarConsulta(tx, consulta) {
    const valor = calcularValorConsulta(consulta.valorMinutoCentavosAplicado, consulta.duracaoMinutos);
    if (valor !== consulta.valorCentavos) throw erroHttp(409, 'Valor da consulta inconsistente para estorno.');
    const debito = await tx.movimentoCarteira.findUnique({ where: {
        idConsulta_tipo: { idConsulta: consulta.id, tipo: 'DEBITO_CONSULTA' }
    } });
    if (!debito || debito.idUsuario !== consulta.idCliente || debito.valorCentavos !== -valor) {
        throw erroHttp(409, 'Débito original inconsistente para estorno.');
    }
    // O incremento também é condicionado: não confiar em saldo lido antes da escrita.
    const credito = await tx.usuario.updateMany({ where: {
        id: consulta.idCliente, tipo: 'CLIENTE', saldoCentavos: { gte: 0, lte: INT_MAX - valor }
    }, data: { saldoCentavos: { increment: valor } } });
    if (credito.count !== 1) throw erroHttp(409, 'Não foi possível estornar dentro do limite da carteira.');
    await tx.movimentoCarteira.create({ data: {
        idUsuario: consulta.idCliente, idConsulta: consulta.id, tipo: 'ESTORNO_CONSULTA',
        valorCentavos: valor, chaveIdempotencia: `consulta:${consulta.id}:estorno`
    } });
}

module.exports = { calcularValorConsulta, estornarConsulta };
