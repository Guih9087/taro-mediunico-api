'use strict';
const { randomUUID, randomInt, createHmac, timingSafeEqual } = require('node:crypto');
const { Prisma } = require('@prisma/client');
const { erroHttp, apenasCampos } = require('../../utils/validacao');
const { jwtSecret } = require('../../config');
const { enviarTeste, limparCorreio } = require('../entrega.service');
const { hash } = require('./termos');
const validade = 10 * 60_000;
function mac(id, codigo) {
    return createHmac('sha256', jwtSecret()).update('cadastro/' + id + '/' + codigo).digest('hex');
}
function conferir(d, usuario, c, docs, dados) {
    if (d.versao !== docs.versao || (d.finalidade === 'assinar' && dados.versao !== docs.versao)) throw erroHttp(409, 'Os textos mudaram. Leia as novas versões e solicite outro código.');
    if (d.usuarioId !== usuario.id || d.email !== usuario.email || d.revisao !== c.revisao)
        throw erroHttp(409, 'Cadastro alterado. Solicite outro código.');
    if (d.finalidade === 'assinar' && (c.emailVerificado !== usuario.email || !c.verificadoEm ||
        !c.nomeCompleto || c.nomeCompleto !== dados.nomeCompleto || d.nomeHash !== hash(c.nomeCompleto) ||
        dados.aceite !== true || dados.ciencia !== true))
        throw erroHttp(422, 'Confirme o nome completo, o e-mail e as duas declarações para os textos atuais.');
}
async function desafiar(tx, c, usuario, docs, dados, agora) {
    apenasCampos(dados, ['finalidade','nomeCompleto','aceite','ciencia','versao']);
    const { finalidade } = dados;
    if (!['email','assinar'].includes(finalidade)) throw erroHttp(400, 'Finalidade inválida.');
    if (c.desafio && agora.getTime() < c.desafio.emitido + 60000) throw erroHttp(429, 'Aguarde um minuto antes de pedir outro código.');
    if (finalidade === 'email' && c.emailVerificado === usuario.email) throw erroHttp(409, 'E-mail já verificado.');
    if (finalidade === 'assinar' && assinaturaValida(c, docs)) throw erroHttp(409, 'Já assinado.');
    const id = randomUUID(), codigo = String(randomInt(100000, 1000000));
    const desafio = { id, usuarioId: usuario.id, email: usuario.email, finalidade, revisao: c.revisao,
        nomeHash: hash(c.nomeCompleto || ''), versao: docs.versao, emitido: agora.getTime(),
        expira: agora.getTime() + validade, tentativas: 0, mac: mac(id, codigo) };
    conferir(desafio, usuario, c, docs, dados);
    await tx.cadastroProfissional.update({ where: { usuarioId: usuario.id }, data: { desafio } });
    // O chamador entrega somente após o commit, mesmo em caso de retry.
    return { id, codigo, email: usuario.email, finalidade };
}
function assinaturaValida(c, docs) {
    const a = c.assinaturas.find(a => a.id === c.assinaturaId)?.comprovante;
    return Boolean(a && a.usuarioId === c.usuarioId && a.nomeCompleto === c.nomeCompleto &&
        a.email === c.emailVerificado && a.email === c.usuario.email && a.textos.versao === docs.versao &&
        a.aceite && a.ciencia);
}
async function confirmar(tx, c, usuario, docs, dados, agora) {
    apenasCampos(dados, ['id','codigo','nomeCompleto','aceite','ciencia','versao','finalidade']);
    const d = c.desafio;
    if (!d || dados.id !== d.id || dados.finalidade !== d.finalidade || agora.getTime() >= d.expira || d.tentativas >= 5)
        throw erroHttp(409, 'Código indisponível, usado ou expirado.');
    conferir(d, usuario, c, docs, dados);
    const where = { usuarioId: c.usuarioId };
    if (typeof dados.codigo !== 'string' || !/^\d{6}$/.test(dados.codigo) ||
        !timingSafeEqual(Buffer.from(mac(d.id, dados.codigo)), Buffer.from(d.mac))) {
        await tx.cadastroProfissional.update({ where, data: { desafio: { ...d, tentativas: d.tentativas + 1 } } });
        return false; // A tentativa deve ser persistida antes de devolver 422.
    }
    const data = { desafio: Prisma.DbNull, atualizadoEm: agora };
    if (d.finalidade === 'email') {
        await require('../seguranca-conta').evento(tx, usuario.id, 'EMAIL_VERIFICADO');
        data.emailVerificado = usuario.email;
        data.verificadoEm = agora;
        await tx.acessoConta.upsert({ where, create: { ...where, emailVerificadoEm: agora },
            update: { emailVerificadoEm: agora } });
    } else {
        const comprovante = { id: d.id, usuarioId: usuario.id, email: usuario.email,
            emailVerificadoEm: c.verificadoEm.toISOString(), nomeCompleto: c.nomeCompleto,
            assinadoEm: agora.toISOString(), aceite: true, ciencia: true, textos: docs };
        await tx.assinaturaProfissional.create({ data: { ...where, id: d.id, assinadoEm: agora, comprovante } });
        data.assinaturaId = d.id;
    }
    await tx.cadastroProfissional.update({ where, data });
    return true;
}
module.exports = { desafiar, confirmar, assinaturaValida, enviarTeste, limparCorreio };
