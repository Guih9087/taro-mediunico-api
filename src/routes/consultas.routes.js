'use strict';
const router = require('express').Router();
const { usandoMySQL } = require('../db/client');
const consultas = usandoMySQL ? require('../controllers/mysql/consultas.controller') : require('../controllers/consultas.controller');
const { autenticar, permitirPerfis } = require('../middlewares/auth.middlewares');
router.use(autenticar, permitirPerfis('CLIENTE', 'TAROLOGO'));
router.use((req, res, next) => {
    if (req.usuario.tipo === 'TAROLOGO' && req.usuario.statusProfissional !== 'APROVADO')
        return res.status(403).json({ mensagem: 'Aguarde a aprovação profissional para atender.' });
    if (!usandoMySQL && require('../services/atendimento/runtime').obterAtendimento()) {
        return res.status(503).json({ mensagem: 'Adaptador protegido indisponível neste modo.' });
    }
    next();
});
router.post('/', permitirPerfis('CLIENTE'), consultas.agendarConsulta);
router.get('/minhas', (req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    if (req.query.grupo!==undefined) {
        const {pagina,opcao}=require('../services/ficha/filtros');
        const {skip,take}=pagina(req.query,['grupo']);
        const historico=opcao(req.query.grupo,['ativas','historico'])==='historico';
        req.janelaConsultas={skip,take,historico,estados:historico?['FINALIZADO','CANCELADO']:['AGENDADO','EM_ANDAMENTO']};
    }
    next();
},consultas.listarMinhasConsultas);
// Histórico não entra na sala, não registra presença e não inicia tempo faturável.
for (const [rota, historico] of [['/:id/mesa', false], ['/:id/mesa/historico', true]]) router.get(rota, async (req, res, next) => {
    try {
        const mesa = require('../services/mesa-astral/runtime').obterMesa();
        if (!mesa) return res.status(503).json({ mensagem: 'Mesa persistente indisponível.' });
        const contexto = { token: req.headers.authorization.replace(/^Bearer\s+/i, '') };
        const id = require('../utils/validacao').idPositivo(req.params.id);
        res.set('Cache-Control', 'no-store');
        res.json(historico ? await mesa.historico(contexto, id, { cursor: req.query.cursor }) : await mesa.obter(contexto, id));
    } catch (e) {
        if (e.codigo) return res.status(e.codigo === 'ACESSO_NEGADO' ? 403 : 409).json({ mensagem: e.message });
        next(e);
    }
});
router.get('/:id/atendimento', async (req, res, next) => {
    try {
        const protegido = require('../services/atendimento/runtime').obterAtendimento();
        if (!protegido) return res.json({ ativo: false });
        if (!usandoMySQL) return res.status(503).json({ mensagem: 'Adaptador protegido indisponível neste modo.' });
        const { verificarToken } = require('../middlewares/auth.middlewares');
        const atendimento = await protegido.consultar(req.params.id, { id: req.usuario.id, tipo: req.usuario.tipo },
            tx => verificarToken(req.headers.authorization.replace(/^Bearer\s+/i, ''), tx));
        res.json({ ativo: true, atendimento });
    } catch (e) { next(e); }
});
router.patch('/:id/status', consultas.alterarStatusConsulta);
module.exports = router;
