'use strict';
const router = require('express').Router();
const { usandoMySQL } = require('../db/client');
const cliente = usandoMySQL ? require('../controllers/mysql/cliente.controller') : require('../controllers/cliente.controller');
const { autenticar, apenasAdmin, permitirPerfis } = require('../middlewares/auth.middlewares');
router.post('/', cliente.criarCliente);
router.get('/', autenticar, apenasAdmin, cliente.listarClientes);
const favoritos = require('../services/favoritos');
const { prisma } = require('../db/client');
const { idPositivo } = require('../utils/validacao');
router.use('/favoritos',autenticar,permitirPerfis('CLIENTE'),(req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    next();
});
router.get('/favoritos',async (req,res)=>res.json(await favoritos.listar(prisma,req.usuario.id)));
for (const metodo of ['put','delete']) router[metodo]('/favoritos/:id',async (req,res)=>{
    await favoritos.alterar(prisma,req.usuario.id,idPositivo(req.params.id),metodo==='put');
    res.json({ok:true});
});
router.get('/saldo', autenticar, permitirPerfis('CLIENTE'), cliente.verSaldo);
router.post('/saldo/recarga', autenticar, permitirPerfis('CLIENTE'), cliente.adicionarSaldo);
router.put('/:id', autenticar, permitirPerfis('CLIENTE'), cliente.atualizarCliente);
router.delete('/:id', autenticar, apenasAdmin, cliente.deletarCliente);
module.exports = router;
