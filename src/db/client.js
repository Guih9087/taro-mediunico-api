'use strict';

// Em modo memory não importamos o Prisma (os testes e o app antigos continuam funcionando).
const modo = process.env.DATABASE_MODE || 'memory';
if (!['memory', 'mysql'].includes(modo)) throw new Error('DATABASE_MODE inválido: use mysql ou memory.');
if (process.env.NODE_ENV === 'production' && modo !== 'mysql') throw new Error('Use DATABASE_MODE=mysql em produção.');
const usandoMySQL = modo === 'mysql';
let prisma = null;
if (usandoMySQL) {
    require('./destinos').validarApi();
    const { PrismaClient } = require('@prisma/client');
    // Fixar a URL já validada, independentemente do carregamento automático de .env pelo Prisma.
    prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
}

async function encerrarBanco() {
    if (prisma) await prisma.$disconnect();
}

module.exports = { usandoMySQL, prisma, encerrarBanco };
