'use strict';
const bcrypt = require('bcryptjs');
const { randomUUID, randomInt, randomBytes, createHmac, timingSafeEqual } = require('node:crypto');
const { jwtSecret } = require('../config');
const { erroHttp, emailValido, celularValido, senhaValida } = require('../utils/validacao');
const { transacaoSegura } = require('../db/helpers');
const { projetar } = require('./perfis.service');
const { revogarSessoes } = require('./sessoes.service');

const minuto = 60000;
const invalido = () => erroHttp(422, 'Código inválido, expirado ou já usado.');
const conflito = () => erroHttp(409, 'Não foi possível confirmar esse contato.');
function normalizar(canal, valor) {
    if (canal === 'sms') return celularValido(valor);
    if (canal === 'email') return emailValido(valor);
    throw erroHttp(400, 'Canal inválido.');
}
const campoDesafio = (finalidade, canal) => finalidade === 'verificar' ? finalidade + canal : finalidade;
function mac(finalidade, d, segredo) {
    return createHmac('sha256', jwtSecret()).update(JSON.stringify([
        'acesso', process.env.NODE_ENV, finalidade, d.id, d.canal, d.destino, segredo
    ])).digest('hex');
}
function criar(a, finalidade, canal, destino, agora) {
    const historico = (a.desafios[finalidade + canal + 'Envios'] || []).filter(t => agora - t < 15 * minuto);
    if (historico.length >= 3 || agora - historico.at(-1) < minuto) return null;
    const codigo = String(randomInt(100000, 1000000));
    const d = { id: randomUUID(), canal, destino, expira: agora + 10 * minuto, restantes: 5 };
    d.mac = mac(finalidade, d, codigo);
    a.desafios[campoDesafio(finalidade, canal)] = d;
    a.desafios[finalidade + canal + 'Envios'] = [...historico, agora];
    return { id: d.id, canal, finalidade, destino, codigo };
}
function consumir(a, finalidade, canal, valor, agora) {
    const d = a.desafios[campoDesafio(finalidade, canal)];
    if (!d || d.canal !== canal) return null;
    if (d.expira <= agora || d.restantes <= 0) {
        delete a.desafios[campoDesafio(finalidade, canal)];
        return null;
    }
    if (typeof valor !== 'string' || !timingSafeEqual(Buffer.from(mac(finalidade, d, valor)), Buffer.from(d.mac))) {
        if (--d.restantes === 0) delete a.desafios[campoDesafio(finalidade, canal)];
        return null;
    }
    delete a.desafios[campoDesafio(finalidade, canal)];
    return d;
}

function reautenticar(u, senha) {
    if (typeof senha !== 'string' || !bcrypt.compareSync(senha, u.senha))
        throw erroHttp(422, 'Confira sua senha atual.');
}
function novaSenha(a, dados) {
    const senha = senhaValida(dados.novaSenha);
    if (senha !== dados.confirmacao)
        throw erroHttp(422, 'As senhas precisam ser iguais.');
    a.senha = bcrypt.hashSync(senha, 10);
    a.versaoSessao++;
    a.desafios = {};
}

// O bloqueio da conta serializa emissão, tentativas, confirmação e troca de senha.
// Uma tentativa incorreta precisa ser persistida antes de retornar erro HTTP.
function criarServico({ banco, entregar, agora = Date.now }) {
    async function operar(chave, executar) {
        const { sessao, canal, destino } = chave;
        const processar = u => {
            if (!u || u.ativo === false) {
                if (sessao) throw erroHttp(401, 'Sessão encerrada.');
                return null;
            }
            const a = { versaoSessao: 0, ...u.acessoConta, desafios: structuredClone(u.acessoConta?.desafios || {}) };
            if (sessao && (a.versaoSessao !== sessao.versao || u.email !== sessao.email))
                throw erroHttp(401, 'Sessão encerrada.');
            if (!sessao && (canal === 'sms' ? !a.celularVerificadoEm || a.celular !== destino :
                !a.emailVerificadoEm || u.email !== destino)) return null;
            const resultado = executar(a, u);
            const { email, senha, usuarioId, ...acesso } = a;
            const dados = {};
            if (senha) dados.senha = senha;
            if (email && email !== u.email) dados.email = email;
            const revogar = Object.keys(dados).length > 0;
            return { acesso, dados, resultado, revogar, id: u.id, tipo: u.tipo || 'CLIENTE' };
        };
        async function auditar(tx, r, anterior) {
            const { evento, encerrar } = require('./seguranca-conta');
            const registrar = tipo => evento(tx, r.id, tipo, { perfil: r.tipo });
            if (r.revogar) {
                await encerrar(tx, r.id, r.tipo, { motivo: 'CREDENCIAL' });
                await registrar(r.dados.email ? 'EMAIL_ALTERADO' : sessao ? 'SENHA_ALTERADA' : 'RECUPERACAO_CONCLUIDA');
            }
            if (chave.recuperar) await registrar('RECUPERACAO_SOLICITADA');
            if (chave.verificar && r.resultado) {
                if (chave.verificar === 'sms' && anterior?.celular !== r.acesso.celular) await registrar('CELULAR_ALTERADO');
                await registrar(chave.verificar === 'sms' ? 'CELULAR_VERIFICADO' : 'EMAIL_VERIFICADO');
            }
        }
        let salvo;
        if (banco) {
            try {
                salvo = await transacaoSegura(banco, async tx => {
                    const where = sessao ? { id: sessao.id } : canal === 'email' ? { email: destino } :
                        { acessoConta: { is: { celular: destino } } };
                    const ref = await tx.usuario.findFirst({ where, select: { id: true } });
                    if (!ref) return null;
                    const usuarioId = ref.id;
                    await tx.$queryRaw`SELECT id FROM Usuario WHERE id = ${usuarioId} FOR UPDATE`;
                    const u = await tx.usuario.findUnique({ where: { id: usuarioId }, include: {
                        acessoConta: true, perfilTarologo: !!sessao, cadastroProfissional: { select: { estado: true } } } });
                    if (sessao) projetar(u, sessao.tipo);
                    const r = processar(u);
                    if (!r) return null;
                    if (r.revogar) await tx.usuario.update({ where: { id: usuarioId }, data: r.dados });
                    await tx.acessoConta.upsert({ where: { usuarioId }, create: { usuarioId, ...r.acesso }, update: r.acesso });
                    const verificou = r.acesso.emailVerificadoEm && !u.acessoConta?.emailVerificadoEm;
                    if (u.cadastroProfissional && (r.revogar || verificou)) {
                        const dados = { desafio: require('@prisma/client').Prisma.DbNull };
                        if ((verificou || r.dados.email) && ['RASCUNHO','CORRECAO'].includes(u.cadastroProfissional.estado))
                            Object.assign(dados, { emailVerificado: r.dados.email || u.email,
                                verificadoEm: r.acesso.emailVerificadoEm, revisao: { increment: 1 }, assinaturaId: null });
                        await tx.cadastroProfissional.update({ where: { usuarioId }, data: dados });
                    }
                    await auditar(tx, r, u.acessoConta);
                    return r;
                });
            } catch (e) {
                if (e.code === 'P2002') throw conflito();
                throw e;
            }
        } else {
            const memoria = require('./usuarios.service');
            const contas = memoria.contas();
            const u = sessao ? memoria.contaDaSessao(sessao.tipo, sessao.id) :
                contas.find(c => canal === 'sms' ? c.acessoConta?.celular === destino : c.email === destino);
            salvo = processar(u);
            if (salvo) {
                if (contas.some(c => c !== u && (c.email === salvo.dados.email ||
                    (salvo.acesso.celular && c.acessoConta?.celular === salvo.acesso.celular)))) throw conflito();
                const anterior = u.acessoConta;
                Object.assign(u, salvo.dados, { acessoConta: salvo.acesso });
                await auditar(null, salvo, anterior);
            }
        }
        if (salvo?.revogar) {
            revogarSessoes(salvo.tipo, salvo.id);
            if (salvo.tipo === 'CLIENTE') {
                const profissional = banco ? salvo.id : require('./usuarios.service').profissionalDoCliente(salvo.id)?.id;
                if (profissional) revogarSessoes('TAROLOGO', profissional);
            }
        }
        return salvo?.resultado;
    }
    async function solicitarContato(sessao, { canal, destino, senhaAtual }) {
        const mensagem = await operar({ sessao }, (a, u) => {
            reautenticar(u, senhaAtual);
            const novo = normalizar(canal, destino || (canal === 'sms' ? a.celularInformado || a.celular : u.email));
            if (canal === 'email' && novo !== u.email && u.cadastroProfissional?.estado === 'ENVIADO')
                throw erroHttp(409, 'Aguarde a decisão da candidatura para trocar o e-mail.');
            if (canal === 'email' && u.cadastroProfissional && require('./cadastro/fluxo').habilitado() && !novo.endsWith('.test'))
                throw erroHttp(422, 'Use um e-mail de teste com domínio .test.');
            return criar(a, 'verificar', canal, novo, agora());
        });
        if (!mensagem) throw erroHttp(429, 'Aguarde um minuto. Limite de três envios em quinze minutos.');
        await entregar(mensagem);
    }
    async function confirmarContato(sessao, { canal, codigo }) {
        const resultado = await operar({ sessao, verificar: canal }, (a, u) => {
            if (!['email','sms'].includes(canal)) throw invalido();
            const d = consumir(a, 'verificar', canal, codigo, agora());
            if (!d) return null;
            const mudou = canal === 'email' && d.destino !== u.email;
            if (mudou && u.cadastroProfissional?.estado === 'ENVIADO') throw conflito();
            if (canal === 'sms') Object.assign(a, { celular: d.destino, celularInformado: null, celularVerificadoEm: new Date(agora()) });
            else Object.assign(a, { email: d.destino, emailVerificadoEm: new Date(agora()) });
            if (mudou) a.versaoSessao++;
            delete a.desafios.recuperar;
            delete a.desafios.redefinir;
            return { entrar: mudou };
        });
        if (!resultado) throw invalido();
        return resultado;
    }
    async function solicitarRecuperacao({ canal, destino }) {
        try { destino = normalizar(canal, destino); } catch { return; }
        const mensagem = await operar({ canal, destino, recuperar: true }, a => criar(a, 'recuperar', canal, destino, agora()));
        if (mensagem) await entregar(mensagem);
    }
    async function validarRecuperacao({ canal, destino, codigo }) {
        try { destino = normalizar(canal, destino); } catch { throw invalido(); }
        const chave = randomBytes(32).toString('hex');
        const ok = await operar({ canal, destino }, a => {
            const d = consumir(a, 'recuperar', canal, codigo, agora());
            if (!d || d.destino !== destino) return false;
            a.desafios.redefinir = { ...d, expira: agora() + 5 * minuto, mac: mac('redefinir', d, chave) };
            return true;
        });
        if (!ok) throw invalido();
        return chave;
    }
    async function redefinir(dados, chave) {
        if (!chave) throw invalido();
        const { canal } = dados;
        const destino = normalizar(canal, dados.destino);
        const ok = await operar({ canal, destino }, a => {
            const d = consumir(a, 'redefinir', canal, chave, agora());
            if (!d || d.destino !== destino) return false;
            novaSenha(a, dados);
            return true;
        });
        if (!ok) throw invalido();
    }
    async function alterar(sessao, dados) {
        await operar({ sessao }, (a, u) => {
            reautenticar(u, dados.senhaAtual);
            novaSenha(a, dados);
        });
    }
    return { solicitarContato, confirmarContato, solicitarRecuperacao, validarRecuperacao, redefinir, alterar };
}
module.exports = { criarServico };
