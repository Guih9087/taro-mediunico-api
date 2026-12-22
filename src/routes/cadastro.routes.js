'use strict';
const express = require('express');
const { autenticar, permitirPerfis, apenasAdmin } = require('../middlewares/auth.middlewares');
const { erroHttp, idPositivo, apenasCampos } = require('../utils/validacao');
const { transacaoSegura, excecaoBanco } = require('../db/helpers');
const fluxo = require('../services/cadastro/fluxo');
const historico = require('../services/cadastro/historico');
const assinatura = require('../services/cadastro/assinatura');
const { documentos, hash } = require('../services/cadastro/termos');
const { expurgar, politica } = require('../services/cadastro/retencao');
const { tipos, amostra, limite } = require('../services/cadastro/arquivos');

function montar(banco, { entregar = assinatura.enviarTeste, agora = () => new Date(), textos = () => documentos(politica()) } = {}) {
    const router = express.Router();
    const candidato = express.Router(), admin = express.Router();
    const transacao = fn => transacaoSegura(banco, fn);
    const proprio = (req, fn) => transacao(async tx => fn(tx, await fluxo.obter(tx, req.usuario.id), textos()));
    const ok = res => res.json({ ok: true });
    router.use((req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        if (!fluxo.habilitado()) return res.status(404).json({ mensagem: 'Cadastro documental indisponível.' });
        next();
    });
    router.get('/textos', (req, res) => res.json(textos()));
    router.use('/meu', autenticar, permitirPerfis('TAROLOGO'), candidato);
    router.use('/revisoes', autenticar, apenasAdmin, (req, res, next) => { fluxo.revisor(req.usuario); next(); }, admin);
    candidato.get('/', async (req, res) => res.json(await proprio(req, (tx, c, docs) => ({
        ...fluxo.resumo(c, docs), textos: docs, comprovantes: c.assinaturas.map(a => a.comprovante).filter(Boolean)
    }))));
    candidato.put('/', async (req, res) => {
        await proprio(req, (tx, c) => fluxo.salvar(tx, c, req.body));
        ok(res);
    });
    candidato.post('/codigo', async (req, res) => {
        const correio = await proprio(req, (tx, c, docs) => {
            fluxo.editavel(c);
            return assinatura.desafiar(tx, c, req.usuario, docs, req.body, agora());
        });
        await entregar(correio);
        res.json({ id: correio.id });
    });
    candidato.post('/confirmar', async (req, res) => {
        const sucesso = await proprio(req, (tx, c, docs) => {
            fluxo.editavel(c);
            return assinatura.confirmar(tx, c, req.usuario, docs, req.body, agora());
        });
        if (!sucesso) throw erroHttp(422, 'Código inválido.');
        ok(res);
    });
    candidato.get('/amostra/:tipo/:variante', (req, res) => {
        res.attachment(req.params.tipo + '.png').type('png').send(amostra(req.params.tipo, req.params.variante));
    });
    candidato.put('/arquivos/:tipo', async (req, res, next) => {
        if (!tipos.includes(req.params.tipo) || !req.is('image/png')) throw erroHttp(415, 'Use uma amostra PNG.');
        // Autorizar antes de ler o corpo e repetir sob transação após recebê-lo.
        await proprio(req, (tx, c, docs) => {
            fluxo.editavel(c);
            fluxo.exigirAssinatura(c, docs);
            fluxo.conferirRevisao(c, Number(req.query.revisao));
        });
        next();
    }, express.raw({ type: 'image/png', limit: limite, inflate: false }), async (req, res) => {
        await proprio(req, (tx, c, docs) => fluxo.anexar(tx, c, docs, req.params.tipo, req.body, Number(req.query.revisao)));
        ok(res);
    });
    candidato.post('/enviar', async (req, res) => {
        apenasCampos(req.body, ['revisao']);
        await proprio(req, (tx, c, docs) => fluxo.enviar(tx, c, docs, req.body.revisao));
        ok(res);
    });
    admin.get('/', async (req, res) => {
        const { estado = 'ENVIADO', pagina = '1' } = req.query;
        if (!fluxo.estados.includes(estado) || !/^[1-9]\d{0,4}$/.test(pagina)) throw erroHttp(400, 'Filtro inválido.');
        const lista = await transacao(tx => tx.cadastroProfissional.findMany({ where: { estado, usuario: { ativo: true } },
            orderBy: estado === 'ENVIADO' ? [{ atualizadoEm: 'asc' }, { usuarioId: 'asc' }] : { usuarioId: 'asc' },
            skip: (Number(pagina) - 1) * 20, take: 21,
            select: { usuarioId: true, estado: true,
                ...(estado === 'ENVIADO' && { nomeProfissional: true, revisao: true }),
                envios: { orderBy: { revisao: 'desc' }, take: 1, select: { revisao: true, perfil: true } } } }));
        const dados = lista.slice(0, 20).map(({ usuarioId, envios, nomeProfissional, revisao }) => {
            const envio = estado === 'RASCUNHO' ? null : envios[0];
            return { usuarioId, estado, nomeProfissional: envio?.perfil?.nomeProfissional ?? nomeProfissional ?? null,
                revisao: envio?.revisao ?? revisao ?? null };
        });
        res.json({ dados, mais: lista.length > 20 });
    });
    admin.get('/:id', async (req, res) => {
        const usuarioId = idPositivo(req.params.id);
        const revisao = req.query.revisao === undefined ? undefined : idPositivo(req.query.revisao, 'Revisão');
        res.json(await transacao(async tx => historico.ficha(await fluxo.obter(tx, usuarioId), textos(), revisao)));
    });
    admin.get('/:id/arquivos/:tipo', async (req, res) => {
        const usuarioId = idPositivo(req.params.id), tipo = req.params.tipo;
        const bytes = await transacao(async tx => {
            const c = await fluxo.obter(tx, usuarioId);
            fluxo.conferirRevisao(c, Number(req.query.revisao));
            if (c.estado !== 'ENVIADO' || !tipos.includes(tipo)) throw erroHttp(403, 'Acesso indisponível.');
            const envio = historico.conferirEnvio(c);
            const a = await tx.arquivoProfissional.findUnique({ where: { usuarioId_tipo: { usuarioId, tipo } } });
            if (!a?.conteudo || a.hash !== envio.arquivos[tipo] || hash(a.conteudo) !== a.hash) throw erroHttp(404, 'Arquivo indisponível.');
            await fluxo.evento(tx, c, req.usuario, 'LER_' + tipo);
            return Buffer.from(a.conteudo);
        });
        res.type('png').send(bytes);
    });
    admin.post('/:id/decisao', async (req, res) => {
        await transacao(tx => fluxo.decidir(tx, req.usuario, idPositivo(req.params.id), req.body, textos()));
        ok(res);
    });
    router.use((err, req, res, next) => {
        if (err.type || err.message?.startsWith('Campos não permitidos')) return next(erroHttp(err.status || 400, 'Conteúdo inválido.'));
        next(excecaoBanco(err));
    });
    return router;
}

function iniciarLimpeza(banco) {
    let executando = false;
    async function executar() {
        if (executando) return;
        executando = true;
        try { await assinatura.limparCorreio(); await expurgar(banco, politica()); }
        catch { console.error('Falha na retenção de cadastros.'); }
        finally { executando = false; }
    }
    executar();
    const timer = setInterval(executar, 3600000);
    timer.unref();
    return () => clearInterval(timer);
}
module.exports = { montar, iniciarLimpeza };
