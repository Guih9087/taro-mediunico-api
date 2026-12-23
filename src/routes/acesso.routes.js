'use strict';
const { Router } = require('express');
const { autenticar } = require('../middlewares/auth.middlewares');
const { apenasCampos, erroHttp } = require('../utils/validacao');
const { criarServico } = require('../services/acesso.service');
const { enviarTeste, simulacao } = require('../services/entrega.service');
const { prisma, usandoMySQL } = require('../db/client');

const generica = 'Se o contato estiver confirmado em uma conta ativa, você receberá um código.';
const caminho = '/auth/recuperar/redefinir';
const identidade = req => ({ ...req.usuario, versao: req.versaoSessao });
function montar({ entregar = enviarTeste, agora = Date.now } = {}) {
    const router = Router();
    const servico = criarServico({ banco: usandoMySQL ? prisma : null, entregar, agora });
    const janela = new Map();
    const disponivel = () => entregar !== enviarTeste || simulacao();
    function exigirTransporte(req, res, next) {
        if (!disponivel()) throw erroHttp(503, 'Transporte indisponível.');
        next();
    }
    function limitar(req, res, next) {
        const t = agora();
        for (const [k,v] of janela) if (v.ate <= t) janela.delete(k);
        const k = req.ip + ':' + req.route.path;
        const entrada = janela.get(k) || { ate: t + 15 * 60000, usos: 0 };
        janela.set(k, entrada);
        if (++entrada.usos <= 20) return next();
        if (req.route.path === '/recuperar') return res.json({ mensagem: generica });
        throw erroHttp(429, 'Muitas tentativas. Aguarde quinze minutos.');
    }
    router.get('/canais', (req, res) => res.json({ simulacao: entregar === enviarTeste && simulacao() }));
    router.get('/contatos', autenticar, async (req, res) => {
        const a = usandoMySQL ? await prisma.acessoConta.findUnique({ where: { usuarioId: req.usuario.id },
            select: { emailVerificadoEm: true, celular: true, celularInformado: true, celularVerificadoEm: true } }) :
            require('../services/usuarios.service').encontrarPorIdentidade(req.usuario.tipo, req.usuario.id)?.acessoConta;
        const numero = a?.celular || a?.celularInformado;
        res.json({ emailVerificado: !!a?.emailVerificadoEm, celularVerificado: !!a?.celularVerificadoEm,
            finalCelular: numero?.slice(-4) || null });
    });
    router.post('/contatos', autenticar, limitar, exigirTransporte, async (req, res) => {
        apenasCampos(req.body, ['canal','destino','senhaAtual']);
        await servico.solicitarContato(identidade(req), req.body);
        res.json({ ok: true });
    });
    router.post('/contatos/confirmar', autenticar, limitar, exigirTransporte, async (req, res) => {
        apenasCampos(req.body, ['canal','codigo']);
        res.json(await servico.confirmarContato(identidade(req), req.body));
    });
    router.post('/senha', autenticar, limitar, async (req, res) => {
        apenasCampos(req.body, ['senhaAtual','novaSenha','confirmacao']);
        await servico.alterar(identidade(req), req.body);
        res.json({ ok: true });
    });
    router.post('/recuperar', limitar, async (req, res) => {
        apenasCampos(req.body, ['canal','destino']);
        // A disponibilidade do transporte e a existência da conta não mudam a resposta.
        try { if (disponivel()) await servico.solicitarRecuperacao(req.body); }
        catch { console.error('Falha no processamento da recuperação de acesso.'); }
        res.json({ mensagem: generica });
    });
    router.post('/recuperar/validar', limitar, exigirTransporte, async (req, res) => {
        apenasCampos(req.body, ['canal','destino','codigo']);
        const chave = await servico.validarRecuperacao(req.body);
        res.cookie('taro_redefinir', chave, { path: caminho, maxAge: 300000, httpOnly: true,
            secure: process.env.NODE_ENV === 'production', sameSite: 'strict' });
        res.json({ ok: true });
    });
    router.post('/recuperar/redefinir', limitar, exigirTransporte, async (req, res) => {
        apenasCampos(req.body, ['canal','destino','novaSenha','confirmacao']);
        const chave = /(?:^|;\s*)taro_redefinir=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
        await servico.redefinir(req.body, chave);
        res.clearCookie('taro_redefinir', { path: caminho });
        res.json({ ok: true });
    });
    return router;
}
module.exports = { montar };
