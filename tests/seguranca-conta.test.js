'use strict';
process.env.NODE_ENV = 'test';
process.env.DATABASE_MODE = 'memory';
process.env.DEMO_MODE = 'true';
process.env.JWT_SECRET = require('node:crypto').randomBytes(48).toString('hex');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { verificarToken } = require('../src/middlewares/auth.middlewares');
const seg = require('../src/services/seguranca-conta');
const { encontrarPorIdentidade } = require('../src/services/usuarios.service');
test('Migração exige novo login e separa IDs sobrepostos da demonstração', async () => {
    const u = encontrarPorIdentidade('CLIENTE',1);
    const legado = jwt.sign({ id: 1, email:u.email, tipo:u.tipo, versao:0 },process.env.JWT_SECRET,{expiresIn:300});
    await assert.rejects(verificarToken(legado));
    const { sid } = await seg.abrir(null,u,'Linux Chrome/123 dado-privado');
    const m = seg.local(1,u.tipo);
    assert.ok(m.sessoes.some(s=>s.id===sid));
    assert.ok(!seg.local(1,'TAROLOGO').sessoes.some(s=>s.id===sid));
    assert.doesNotMatch(JSON.stringify(m), /dado-privado|@|senha|token/i);
    const s = m.sessoes.find(s=>s.id===sid);
    s.expiraEm = new Date(Date.now()-10000);
    const token = jwt.sign({sid,id:u.id,tipo:u.tipo,email:u.email},process.env.JWT_SECRET,{expiresIn:-10});
    await assert.rejects(verificarToken(token));
    await assert.rejects(verificarToken(token));
    assert.equal(m.eventos.filter(e=>e.tipo==='EXPIRACAO').length,1);
});
test('Retenção só remove eventos anteriores ao período configurado', async () => {
    const m = seg.local(2,'CLIENTE');
    await seg.evento(null,2,'LOGIN',{perfil:'CLIENTE'});
    m.eventos[0].criadoEm = new Date(0);
    await seg.reter(null);
    assert.equal(m.eventos.length,1);
    process.env.SEGURANCA_RETENCAO_DIAS = '7';
    try { await seg.reter(null); assert.equal(m.eventos.length,0); }
    finally { delete process.env.SEGURANCA_RETENCAO_DIAS; }
});
