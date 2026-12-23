'use strict';
// Adaptador SOMENTE de teste: não importa Prisma, servidor, .env ou controllers da aplicação.
const { criarMotorAtendimento } = require('../../src/services/atendimento/motor');
const { INT_MAX } = require('../../src/utils/limites');

function criarFixtureAtendimento({ tarifa = 300, minutos = 10, saldo = 7000, deslocamento = 0 } = {}) {
    const inicio = Date.UTC(2026, 10, 12, 12), cliente = Object.freeze({ id: 1, tipo: 'CLIENTE' });
    const tarologo = Object.freeze({ id: 1, tipo: 'TAROLOGO' }); // IDs iguais entre papéis são válidos em memory.
    let instante = inicio + deslocamento, idSessao = 0;
    const consulta = { id: 7, idCliente: cliente.id, idTarologo: tarologo.id, status: 'AGENDADO',
        dataHora: new Date(inicio).toISOString(), fimPrevisto: new Date(inicio + minutos * 60000).toISOString(),
        duracaoMinutos: minutos, valorMinutoCentavosAplicado: tarifa, valorCentavos: tarifa * minutos };
    const debito = { idUsuario: cliente.id, idConsulta: consulta.id, tipo: 'DEBITO_CONSULTA',
        valorCentavos: -consulta.valorCentavos, chaveIdempotencia: `consulta:${consulta.id}:debito` };
    const motor = criarMotorAtendimento({ consulta, debitoOriginalCentavos: -debito.valorCentavos,
        agora: () => instante, criarSessao: () => 'sessao-sintetica-' + (++idSessao) });
    let banco = { saldoCentavos: saldo, movimentos: [debito], liquidacao: null }, fila = Promise.resolve(), falha = null;
    const serializar = fn => { const p = fila.then(fn); fila = p.catch(() => {}); return p; };
    const falhar = ponto => { if (falha === ponto) { falha = null; throw new Error('Falha sintética: ' + ponto); } };
    function liquidar() {
        const r = motor.snapshot().encerramento;
        if (!r) throw new Error('Contagem ainda não encerrada.');
        if (banco.liquidacao) return structuredClone(banco.liquidacao);
        // Simula uma única transação de carteira + movimento + resultado (commit só no fim).
        const tx = structuredClone(banco), original = tx.movimentos.find(m => m.tipo === 'DEBITO_CONSULTA');
        if (!original || original.idUsuario !== cliente.id || original.idConsulta !== consulta.id ||
            original.valorCentavos !== -r.debitoOriginalCentavos) throw new Error('Débito original inconsistente.');
        const existente = tx.movimentos.find(m => m.idConsulta === consulta.id && m.tipo === 'ESTORNO_CONSULTA');
        if (existente || tx.movimentos.some(m => m.chaveIdempotencia === r.chaveEstorno)) throw new Error('Estorno sem liquidação correspondente; requer reconciliação.');
        if (!Number.isSafeInteger(tx.saldoCentavos) || tx.saldoCentavos < 0 || tx.saldoCentavos > INT_MAX - r.estornoCentavos) {
            throw new Error('Limite da carteira.');
        }
        tx.saldoCentavos += r.estornoCentavos; falhar('apos-saldo');
        if (r.estornoCentavos > 0) tx.movimentos.push({ idUsuario: cliente.id, idConsulta: consulta.id,
            tipo: 'ESTORNO_CONSULTA', valorCentavos: r.estornoCentavos, chaveIdempotencia: r.chaveEstorno });
        falhar('apos-movimento');
        tx.liquidacao = { ...r, estadoLiquidacao: 'CONCLUIDA' }; falhar('antes-commit');
        banco = tx; falhar('resposta-perdida'); return structuredClone(tx.liquidacao);
    }
    return { inicio, consulta, cliente, tarologo, motor,
        em(ms) { instante = inicio + ms; },
        banco: () => structuredClone(banco),
        injetarFalha(ponto) { falha = ponto; },
        encerrarELiquidar(ator, comando) { return serializar(() => { motor.finalizar(ator, comando); return liquidar(); }); },
        cancelarELiquidar(ator, comando) { return serializar(() => { motor.cancelar(ator, comando); return liquidar(); }); },
        liquidar: () => serializar(liquidar),
        // Corrupção deliberada exclusivamente para testar recusa antes de qualquer crédito.
        corromperDebito() { banco.movimentos[0].valorCentavos++; }
    };
}
module.exports = { criarFixtureAtendimento };
