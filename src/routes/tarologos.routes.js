'use strict';
const router = require('express').Router();
const { usandoMySQL } = require('../db/client');
const tarologo = usandoMySQL ? require('../controllers/mysql/tarologos.controller') : require('../controllers/tarologos.controller');
const { autenticar, apenasAdmin, permitirPerfis } = require('../middlewares/auth.middlewares');
router.get('/', tarologo.listarTarologos);
router.get('/meu-perfil', autenticar, permitirPerfis('TAROLOGO'), tarologo.buscarMeuPerfil);
if (usandoMySQL) router.get('/:id/foto', async (req, res) => {
    const usuarioId = require('../utils/validacao').idPositivo(req.params.id);
    const foto = await require('../db/client').prisma.arquivoProfissional.findFirst({
        where: { usuarioId, tipo: 'foto', cadastro: { estado: 'APROVADO', usuario: { ativo: true,
            tipo: { in: ['CLIENTE', 'TAROLOGO'] }, perfilTarologo: { status: 'APROVADO' } } } }, select: { conteudo: true }
    });
    res.set('Cache-Control', 'no-store');
    if (!foto?.conteudo) return res.sendStatus(404);
    res.type('png').send(Buffer.from(foto.conteudo));
});
router.get('/:id', tarologo.buscarTarologo);
router.post('/', tarologo.criarTarologo);
router.put('/:id', autenticar, permitirPerfis('TAROLOGO'), tarologo.atualizarTarologo);
router.delete('/:id', autenticar, apenasAdmin, tarologo.removerTarologo);
module.exports = router;
