'use strict';
const { prisma } = require('../../db/client');
const { criarLogin, incluirSessao } = require('../../services/perfis.service');
const login = criarLogin(email => prisma.usuario.findUnique({ where: { email }, include: incluirSessao }));
module.exports = { login };
