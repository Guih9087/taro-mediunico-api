'use strict';
const router = require('express').Router();
const { usandoMySQL, prisma } = require('../db/client');
const { login } = usandoMySQL ? require('../controllers/mysql/auth.controller') : require('../controllers/auth.controller');
const { limitarLogin } = require('../middlewares/seguranca.middleware');
const { autenticar, permitirPerfis, buscarConta } = require('../middlewares/auth.middlewares');
const { projetar, emitir } = require('../services/perfis.service');
const { apenasCampos, erroHttp } = require('../utils/validacao');
const { transacaoSegura } = require('../db/helpers');

router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
router.post('/login', limitarLogin, login);
router.use('/seguranca', require('./seguranca.routes').montar());
const notificacoes = require('../services/notificacoes');
router.get('/notificacoes', autenticar, async (req,res)=>res.json(await notificacoes.listar(prisma,req.usuario,req.query)));
router.post('/notificacoes/:id/lida', autenticar, async (req,res)=>res.json(await notificacoes.ler(prisma,req.usuario,req.params.id)));
router.get('/sessao', autenticar, (req, res) => res.json(req.usuario));
router.post('/area', autenticar, permitirPerfis('CLIENTE','TAROLOGO'), async (req, res) => {
    apenasCampos(req.body, ['perfil']);
    const conta = await buscarConta(req.usuario);
    if (conta?.email !== req.usuario.email || (conta.acessoConta?.versaoSessao ?? 0) !== req.versaoSessao) throw erroHttp(403, 'Conta indisponível.');
    res.json(emitir(projetar(conta, req.body.perfil), req.expiracao, req.versaoSessao, req.sid));
});

async function candidatar(usuario, versao) {
    const { id } = usuario;
    if (!usandoMySQL) {
        require('../services/usuarios.service').candidatar(id);
        return buscarConta(usuario);
    }
    return transacaoSegura(prisma, async tx => {
        // Serializa duas abas antes de verificar ou criar os dois vínculos 1:1.
        await tx.$queryRaw`SELECT id FROM Usuario WHERE id = ${id} FOR UPDATE`;
        const conta = await buscarConta(usuario, tx);
        if (!conta?.ativo || conta.tipo !== 'CLIENTE' || conta.email !== usuario.email || (conta.acessoConta?.versaoSessao ?? 0) !== versao)
            throw erroHttp(403, 'Conta indisponível.');
        if (conta.perfilTarologo) return conta;
        if (require('../services/cadastro/fluxo').habilitado() && !conta.email.endsWith('.test'))
            throw erroHttp(422, 'Simulação local. Use uma conta fictícia com domínio .test.');
        await tx.perfilTarologo.create({ data: { usuarioId: id, bio: '' } });
        const verificadoEm = conta.acessoConta?.emailVerificadoEm;
        await tx.cadastroProfissional.create({ data: { usuarioId: id, nomeProfissional: '', apresentacao: '',
            ...(verificadoEm ? { verificadoEm, emailVerificado: conta.email } : {}) } });
        return buscarConta(usuario, tx);
    });
}
router.post('/candidatura', autenticar, permitirPerfis('CLIENTE'), async (req, res) => {
    apenasCampos(req.body ?? {}, []);
    const conta = await candidatar(req.usuario, req.versaoSessao);
    res.json(emitir(projetar(conta, 'TAROLOGO'), req.expiracao, req.versaoSessao, req.sid));
});
router.use(require('./acesso.routes').montar());
module.exports = router;
