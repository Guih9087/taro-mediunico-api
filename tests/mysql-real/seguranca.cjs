'use strict';
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { decode } = require('jsonwebtoken');
if (require.main === module) {
    // Novo processo e novo cliente, exclusivamente no socket privado do executor.
    const url = new URL(process.env.DATABASE_URL);
    assert.equal(url.hostname,'localhost');
    assert.match(url.searchParams.get('socket'), /\/taro-cadastro-[^/]+\/mysql\.sock$/);
    const db = new (require('@prisma/client').PrismaClient)();
    (async () => {
        try {
            assert.ok(await db.eventoSeguranca.count({where:{usuarioId:2,tipo:'LOGIN'}}));
            assert.ok(await db.sessaoConta.count({where:{usuarioId:2,encerradaEm:null}}));
        } finally { await db.$disconnect(); }
    })();
}
module.exports = async ({db,tc}) => {
    const where = { usuarioId: 2 };
    assert.equal(await db.eventoSeguranca.count({ where: { ...where, tipo:'CONTA_CRIADA' } }),0);
    assert.ok(await db.sessaoConta.findFirst({where:{...where,id:decode(tc).sid}}));
    execFileSync(process.execPath,[__filename],{timeout:15000,stdio:'inherit'});
    console.log('OK sessão e histórico recuperados em outro processo, sem inventar criação legada');
};
