'use strict';
const { Prisma } = require('@prisma/client');
const { erroHttp } = require('../utils/validacao');

function excecaoBanco(erro) {
    if (erro?.code === 'P2002') return erroHttp(409, 'Registro já existente (e-mail ou avaliação duplicados).');
    if (erro?.code === 'P2025') return erroHttp(404, 'Registro não encontrado.');
    return erro;
}
function clientePublico(u) {
    return { id: u.id, nome: u.nome, email: u.email, saldo: u.saldoCentavos / 100 };
}
function tarologoPublico(u, incluirEmail = false) {
    const perfil = u.perfilTarologo;
    const retorno = {
        id: u.id, nome: u.nome,
        especialidade: perfil.especialidade, bio: perfil.bio,
        valorConsulta: perfil.valorConsultaCentavos / 100,
        valorMinuto: perfil.valorMinutoCentavos / 100,
        disponivel: perfil.disponivel, status: perfil.status, tipo: 'TAROLOGO'
    };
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
            return await prisma.$transaction(fn, {
                isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
                maxWait: 5000, timeout: 10000
            });
        } catch (erro) {
            if (erro?.code !== 'P2034' || tentativa === 3) throw erro;
            await new Promise(resolve => setTimeout(resolve, 25 * (tentativa + 1)));
        }
    }
}
module.exports = { excecaoBanco, clientePublico, tarologoPublico, consultaPublica, transacaoSegura };
