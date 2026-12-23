'use strict';
const { encontrarPorEmail } = require('../services/usuarios.service');
const { criarLogin } = require('../services/perfis.service');
module.exports = { login: criarLogin(encontrarPorEmail) };
