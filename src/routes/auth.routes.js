'use strict';
const router = require('express').Router();
const { usandoMySQL } = require('../db/client');
const { login } = usandoMySQL ? require('../controllers/mysql/auth.controller') : require('../controllers/auth.controller');
const { limitarLogin } = require('../middlewares/seguranca.middleware');
router.post('/login', limitarLogin, login);
module.exports = router;
