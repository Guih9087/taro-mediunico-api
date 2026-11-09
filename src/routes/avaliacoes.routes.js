'use strict';
const router = require('express').Router();
const { usandoMySQL } = require('../db/client');
const avaliacoes = usandoMySQL ? require('../controllers/mysql/avaliacoes.controller') : require('../controllers/avaliacoes.controller');
const { autenticar, permitirPerfis } = require('../middlewares/auth.middlewares');
router.post('/', autenticar, permitirPerfis('CLIENTE'), avaliacoes.criarAvaliacao);
router.get('/tarologo/:idTarologo', avaliacoes.listarAvaliacoesTarologo);
module.exports = router;
