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
module.exports = async ({db,tc,adm,pedir,login,base}) => {
    const where = { usuarioId: 2 };
    assert.equal(await db.eventoSeguranca.count({ where: { ...where, tipo:'CONTA_CRIADA' } }),0);
    assert.ok(await db.sessaoConta.findFirst({where:{...where,id:decode(tc).sid}}));
    execFileSync(process.execPath,[__filename],{timeout:15000,stdio:'inherit'});
    const rota = '/admin/usuarios/2/sessoes';
    await pedir(tc,rota,undefined,403);
    const falhar = email => pedir(null, '/auth/login', {email, senha: require('node:crypto').randomUUID()}, 401);
    assert.deepEqual(await falhar('ausente@example.test'), await falhar('c@example.test'));
    assert.equal((await pedir(adm,rota)).falhas,1);
    const outro = await login('c@example.test');
    const alvo = decode(outro).sid;
    const minhas = await pedir(tc,'/auth/seguranca');
    assert.equal(minhas.sessoes.filter(s=>s.atual).length,1);
    assert.ok(minhas.sessoes.some(s=>s.id===alvo && !s.atual));
    assert.ok(minhas.eventos.every(e=>e.categoria!=='ADMIN' && !('administradorId' in e)));
    await pedir(adm,rota+'/revogar',{alvo},422);
    const socket = require('../fixtures/socket-realtime.cjs').conectarSocket;
    const conexao = await socket(base,outro);
    try {
        const revogar = () => pedir(adm,rota+'/revogar',{alvo,confirmar:true,justificativa:'RISCO_ACESSO'});
        const resultados = await Promise.all([revogar(),revogar()]);
        assert.equal(resultados.reduce((n,r)=>n+r.quantidade,0),1);
        await conexao.esperar('fechado');
        await assert.rejects(socket(base,outro));
    } finally { conexao.fechar(); }
    await pedir(outro,'/auth/sessao',undefined,401);
    await pedir(tc,'/auth/sessao');
    await pedir(adm,rota+'?dias=0',undefined,400);
    const painel = await pedir(adm,rota+'?gravidade=CRITICO&categoria=ADMIN');
    assert.equal(painel.eventos.length,1);
    assert.equal(painel.eventos[0].administradorId,decode(adm).id);
    assert.ok(painel.alertas.some(a=>a.gravidade==='CRITICO'));
    console.log('OK revogação concorrente, HTTP e Socket.IO, escopo e alertas');
    console.log('OK sessão e histórico recuperados em outro processo, sem inventar criação legada');
};
