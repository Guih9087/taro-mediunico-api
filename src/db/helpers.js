'use strict';
const { nomeProfissional } = require('../services/perfis.service');
const { Prisma } = require('@prisma/client');
const { erroHttp } = require('../utils/validacao');

function erroTransitorioBanco(erro) {
    // Não incluir P2028 (erro genérico da API transacional) nem erros desconhecidos.
    return ['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(erro?.code || erro?.errorCode);
}
function violacaoCheck(erro) {
    if (erro?.code === 'P2004') return true;
    if (erro?.code === 'P2010' && String(erro.meta?.code) === '3819') return true;
    // Formato observado no conector MySQL nativo do Prisma 6.19.3.
    // Nao classificar erros desconhecidos apenas pela presenca de um numero.
    return erro?.name === 'PrismaClientUnknownRequestError' && erro.clientVersion === '6.19.3' &&
        /\b(?:code|number):\s*3819\b/.test(erro.message || '') &&
        /Check constraint '[A-Za-z0-9_]+' is violated\./.test(erro.message || '');
}
function excecaoBanco(erro, { idempotencia = false, reservaIdempotente = false } = {}) {
    const codigo = erro?.code || erro?.errorCode;
    if (codigo === 'P2002') return erroHttp(409, reservaIdempotente
        ? 'Conflito na reserva do agendamento. Repita com a mesma Idempotency-Key.'
        : 'Registro já existente (e-mail, avaliação ou movimento duplicado).');
    if (violacaoCheck(erro)) return erroHttp(409, 'Operação viola uma regra de integridade.');
    if (codigo === 'P2034') return erroHttp(409, 'Conflito de escrita após as tentativas de transação. Repita a operação.');
    if (codigo === 'P2020' || codigo === 'P2000') return erroHttp(400, 'Valor fora dos limites suportados.');
    if (codigo === 'P2025') return erroHttp(404, 'Registro não encontrado.');
    if (erroTransitorioBanco(erro)) return erroHttp(503, idempotencia
        ? 'Não foi possível confirmar o agendamento. Repita com a mesma Idempotency-Key.'
        : 'Banco temporariamente indisponível.');
    return erro;
}
function clientePublico(u) {
    return { id: u.id, nome: u.nome, email: u.email, saldo: u.saldoCentavos / 100 };
}
function tarologoPublico(u, incluirEmail = false) {
    const perfil = u.perfilTarologo;
    const retorno = {
        id: u.id, nome: nomeProfissional(u),
        ...(perfil.oferta && { oferta:perfil.oferta }), especialidade: perfil.especialidade, bio: perfil.bio,
        valorConsulta: perfil.valorConsultaCentavos / 100,
        valorMinuto: perfil.valorMinutoCentavos / 100,
        disponivel: perfil.disponivel, status: perfil.status, tipo: 'TAROLOGO'
    };
    const c = u.cadastroProfissional;
    if (c?.estado === 'APROVADO') {
        retorno.experiencia = c.experiencia;
        retorno.baralhos = c.baralhos;
        if (c.arquivos?.length) retorno.foto = '/tarologos/' + u.id + '/foto';
    }
    if (incluirEmail) retorno.email = u.email;
    return retorno;
}
function consultaPublica(c) {
    return {
        id: c.id, idCliente: c.idCliente, idTarologo: c.idTarologo,
        dataHora: c.dataHora.toISOString(), duracaoMinutos: c.duracaoMinutos,
        valorTotal: c.valorCentavos / 100, status: c.status, criadoEm: c.criadoEm
    };
}
async function transacaoSegura(prisma, fn) {
    for (let tentativa = 0; tentativa < 4; tentativa++) {
        try {
            const fila = new Set();
            const avisos = require('../services/notificacoes');
            const resultado = await prisma.$transaction(tx=>{
                avisos.iniciar(tx,fila);
                return fn(tx);
            }, {
                isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
                maxWait: 5000, timeout: 10000
            });
            for (const conta of fila) {
                try { avisos.publicar(conta); } catch { console.warn('Aviso em tempo real indisponível.'); }
            }
            return resultado;
        } catch (erro) {
            if (erro?.code !== 'P2034' || tentativa === 3) throw erro;
            await new Promise(resolve => setTimeout(resolve, 25 * (tentativa + 1)));
        }
    }
}
module.exports = { excecaoBanco, erroTransitorioBanco, violacaoCheck, clientePublico, tarologoPublico, consultaPublica, transacaoSegura };
