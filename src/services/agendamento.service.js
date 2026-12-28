'use strict';
const { erroHttp, idPositivo } = require('../utils/validacao');
const { dadosAgendamento, validarInicioFuturo } = require('../utils/agendamento');
const { INT_MAX } = require('../utils/limites');
const { consultaPublica } = require('../db/helpers');
const { calcularValorConsulta } = require('./carteira.service');
const { identificarOperacao, executarComIdempotencia } = require('./idempotencia.service');

async function agendar(prisma, idUsuario, body, chave) {
    idUsuario = idPositivo(idUsuario, 'ID do cliente');
    // Estrutura antes do replay; prazo/disponibilidade só para uma operação nova.
    const { id, inicio, fim, minutos } = dadosAgendamento(body, { exigirFuturo: false });
    if (id === idUsuario) throw erroHttp(409, 'Você não pode agendar uma consulta consigo.');
    const identidade = identificarOperacao(idUsuario, chave, { id, inicio, minutos });
    return executarComIdempotencia(prisma, identidade, async tx => {
        validarInicioFuturo(inicio);
        const tarologo = await tx.usuario.findFirst({ where: { id, ativo: true }, include: { perfilTarologo: true } });
        if (!tarologo?.perfilTarologo || !['CLIENTE','TAROLOGO'].includes(tarologo.tipo)) throw erroHttp(404, 'Tarólogo não encontrado.');
        const perfil = tarologo.perfilTarologo;
        if (perfil?.status !== 'APROVADO' || !perfil.disponivel || perfil.valorMinutoCentavos < 1) {
            throw erroHttp(400, 'Este tarólogo não está disponível para consultas.');
        }
        require('./agenda').conferir(perfil.agenda,inicio,fim);
        const valorCentavos = calcularValorConsulta(perfil.valorMinutoCentavos, minutos);
        const conflito = await tx.consulta.findFirst({ where: {
            status: { in: ['AGENDADO', 'EM_ANDAMENTO'] },
            OR: [{ idCliente: idUsuario }, { idTarologo: id }, { idCliente: id }, { idTarologo: idUsuario }],
            dataHora: { lt: fim }, fimPrevisto: { gt: inicio }
        } });
        if (conflito) throw Object.assign(erroHttp(409, 'Já existe uma consulta neste intervalo de horário.'), { codigo: 'HORARIO_INDISPONIVEL' });
        const desconto = await tx.usuario.updateMany({ where: {
            id: idUsuario, tipo: 'CLIENTE', ativo: true, saldoCentavos: { gte: valorCentavos, lte: INT_MAX }
        }, data: { saldoCentavos: { decrement: valorCentavos } } });
        if (desconto.count !== 1) {
            const cliente = await tx.usuario.findUnique({ where: { id: idUsuario } });
            if (!cliente?.ativo || cliente.tipo !== 'CLIENTE') throw erroHttp(404, 'Cliente não encontrado.');
            throw erroHttp(400, `Saldo insuficiente. Saldo: R$ ${(cliente.saldoCentavos / 100).toFixed(2)}, consulta: R$ ${(valorCentavos / 100).toFixed(2)}.`);
        }
        const consulta = await tx.consulta.create({ data: {
            idCliente: idUsuario, idTarologo: id, dataHora: inicio, fimPrevisto: fim,
            duracaoMinutos: minutos, valorCentavos, valorMinutoCentavosAplicado: perfil.valorMinutoCentavos, status: 'AGENDADO',
            // Mesmo relógio UTC em milissegundos usado pelo registro da política.
            criadoEm: new Date(Date.now())
        } });
        await tx.movimentoCarteira.create({ data: {
            idUsuario, idConsulta: consulta.id, tipo: 'DEBITO_CONSULTA', valorCentavos: -valorCentavos,
            chaveIdempotencia: `consulta:${consulta.id}:debito`
        } });
        // A política nasce no mesmo commit do débito e do resultado idempotente.
        const protegido = require('./atendimento/runtime').obterAtendimento();
        if (protegido) await protegido.registrarNovaEmTransacao(tx, consulta);
        await require('./notificacoes').consulta(tx,consulta,'AGENDADO');
        const saldo = await tx.usuario.findUnique({ where: { id: idUsuario }, select: { saldoCentavos: true } });
        // A primeira resposta e o snapshot usam a mesma representação JSON.
        return { statusHttp: 201, resposta: JSON.parse(JSON.stringify({
            mensagem: 'Consulta agendada com sucesso!', consulta: consultaPublica(consulta), saldoRestante: saldo.saldoCentavos / 100
        })) };
    });
}

module.exports = { agendar };
