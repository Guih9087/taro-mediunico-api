'use strict';
const { erroHttp, idPositivo } = require('./validacao');
const { DATA_MIN, DATA_MAX, DURACAO_MIN, DURACAO_MAX } = require('./limites');

function instanteISO(valor) {
    // Precisão DATETIME(3); não aceitar datas normalizadas silenciosamente por Date.
    const partes = typeof valor === 'string' && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(valor);
    if (!partes) throw erroHttp(400, 'Informe dataHora em ISO 8601 com fuso horário e até três casas de milissegundos.');
    const [, ano, mes, dia, hora, minuto, segundo, fracao = '', fuso, sinal, horaFuso, minutoFuso] = partes;
    const [a, m, d, h, min, s] = [ano, mes, dia, hora, minuto, segundo].map(Number);
    const ultimoDia = new Date(Date.UTC(a, m, 0)).getUTCDate();
    if (a < 1000 || m < 1 || m > 12 || d < 1 || d > ultimoDia || h > 23 || min > 59 || s > 59 ||
        (fuso !== 'Z' && (Number(horaFuso) > 23 || Number(minutoFuso) > 59))) {
        throw erroHttp(400, 'Data, hora ou fuso inválido.');
    }
    const deslocamento = fuso === 'Z' ? 0 : (sinal === '+' ? 1 : -1) * (Number(horaFuso) * 60 + Number(minutoFuso)) * 60000;
    const instante = Date.UTC(a, m - 1, d, h, min, s, Number(fracao.padEnd(3, '0'))) - deslocamento;
    if (!Number.isFinite(instante) || instante < DATA_MIN || instante > DATA_MAX) {
        throw erroHttp(400, 'Data fora dos limites suportados.');
    }
    return new Date(instante);
}

function dadosAgendamento(body, { exigirFuturo = true } = {}) {
    const { idTarologo, dataHora, duracaoMinutos = 30 } = body || {};
    const id = idPositivo(idTarologo, 'ID do tarólogo');
    const minutos = Number(duracaoMinutos);
    if (!['number', 'string'].includes(typeof duracaoMinutos) || !Number.isSafeInteger(minutos) || minutos < DURACAO_MIN || minutos > DURACAO_MAX) {
        throw erroHttp(400, 'A duração deve ser de 10 a 240 minutos inteiros.');
    }
    const inicio = instanteISO(dataHora);
    const fim = new Date(inicio.getTime() + minutos * 60000);
    if (fim.getTime() > DATA_MAX) throw erroHttp(400, 'Fim da consulta fora dos limites suportados.');
    if (exigirFuturo) validarInicioFuturo(inicio);
    return { id, inicio, fim, minutos };
}

function validarInicioFuturo(inicio) {
    if (inicio.getTime() <= Date.now()) throw erroHttp(400, 'A data e hora devem ser válidas e futuras.');
}

module.exports = { dadosAgendamento, validarInicioFuturo, instanteISO };
