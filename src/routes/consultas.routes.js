'use strict';
const router = require('express').Router();
const { usandoMySQL } = require('../db/client');
const consultas = usandoMySQL ? require('../controllers/mysql/consultas.controller') : require('../controllers/consultas.controller');
const { autenticar, permitirPerfis } = require('../middlewares/auth.middlewares');
router.use(autenticar, permitirPerfis('CLIENTE', 'TAROLOGO'));
router.use((req, res, next) => {
    if (!usandoMySQL && require('../services/atendimento/runtime').obterAtendimento()) {
        return res.status(503).json({ mensagem: 'Adaptador protegido indisponível neste modo.' });
    }
    next();
});
router.post('/', permitirPerfis('CLIENTE'), consultas.agendarConsulta);
router.get('/minhas', consultas.listarMinhasConsultas);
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
