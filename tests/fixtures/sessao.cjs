'use strict';
// Projeção da relação filtrada por sessão nos adaptadores Prisma simulados.
const sid = require('node:crypto').randomUUID();
const lista = () => [{ id: sid, atividade: new Date(Date.now()), expiraEm: new Date(Date.now()+3600000) }];
module.exports = { sid, lista };
