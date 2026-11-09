'use strict';

// Em modo memory não importamos o Prisma (os testes e o app antigos continuam funcionando).
const modo = process.env.DATABASE_MODE || 'memory';
if (!['memory', 'mysql'].includes(modo)) throw new Error('DATABASE_MODE inválido: use mysql ou memory.');
if (process.env.NODE_ENV === 'production' && modo !== 'mysql') throw new Error('Use DATABASE_MODE=mysql em produção.');
const usandoMySQL = modo === 'mysql';
let prisma = null;
if (usandoMySQL) {
    if (!process.env.DATABASE_URL) throw new Error('Configure DATABASE_URL antes de iniciar em DATABASE_MODE=mysql.');
    const { PrismaClient } = require('@prisma/client');
    prisma = new PrismaClient();
}

async function encerrarBanco() {
    if (prisma) await prisma.$disconnect();
}

module.exports = { usandoMySQL, prisma, encerrarBanco };
