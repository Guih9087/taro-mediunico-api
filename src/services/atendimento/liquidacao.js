'use strict';
const { calcularValorConsulta } = require('../carteira.service');

// Entrada exclusivamente de registros e relógio do servidor, nunca do body HTTP.
function calcularLiquidacao({ tarifaMinutoCentavos, duracaoMinutos, debitoOriginalCentavos, tempoFaturavelMs }) {
    const contratado = calcularValorConsulta(tarifaMinutoCentavos, duracaoMinutos);
    if (contratado !== debitoOriginalCentavos || !Number.isSafeInteger(tempoFaturavelMs) ||
        tempoFaturavelMs < 0 || tempoFaturavelMs > duracaoMinutos * 60000) {
        throw new Error('Dados inconsistentes para liquidação do atendimento.');
    }
    // Arredondamento único, depois de acumular todos os intervalos.
    const cobradoCentavos = Number(BigInt(tarifaMinutoCentavos) * BigInt(tempoFaturavelMs) / 60000n);
    const estornoCentavos = debitoOriginalCentavos - cobradoCentavos;
    return Object.freeze({ tempoFaturavelMs, debitoOriginalCentavos, cobradoCentavos, estornoCentavos });
}

module.exports = { calcularLiquidacao };
