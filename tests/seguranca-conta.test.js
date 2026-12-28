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
test('Indicadores e paginação preservam o isolamento e os limites', async () => {
    const { painel } = require('../src/services/painel-seguranca');
    for (let i=0;i<30;i++) await seg.evento(null,2,'LOGIN_FALHOU',{
        perfil:'CLIENTE',resultado:'NEGADO',categoria:'ACESSO',gravidade:'ATENCAO'});
    const q = {resultado:'NEGADO',dias:'1',categoria:'ACESSO'};
    const a = await painel(null,2,'CLIENTE',null,q,true);
    assert.equal(a.falhas,20);
    assert.equal(a.alertas[0].tipo,'LOGIN_FALHOU');
    const b = await painel(null,2,'CLIENTE',null,{...q,antes:String(a.antes)},true);
    assert.equal(new Set([...a.eventos,...b.eventos].map(e=>e.id)).size,20);
    assert.equal(b.antes,null);
    await assert.rejects(painel(null,2,'CLIENTE',null,{categoria:'ADMIN'},false));
});
test('Titular encerra outras sessões durante consulta sem desconectar profissional', async () => {
    const { server,io } = require('../server');
    const { conectarSocket } = require('./fixtures/socket-realtime.cjs');
    const { consultas } = require('../src/controllers/consultas.controller');
    consultas.push({id:77,idCliente:1,idTarologo:1,status:'EM_ANDAMENTO'});
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const base = 'http://127.0.0.1:'+server.address().port;
    async function api(path,token,body,status=200) {
        const r = await fetch(base+'/auth/'+path,{method:body?'POST':'GET',headers:{
            'Content-Type':'application/json',...(token && {Authorization:'Bearer '+token})},body:JSON.stringify(body)});
        assert.equal(r.status,status);
        return r.json();
    }
    const login = async email => (await api('login',null,{email,senha:'demo12345'})).token;
    const sockets=[];
    try {
        const c=await login('cliente.demo@exemplo.test'), outro=await login('cliente.demo@exemplo.test');
        const p=await login('astra@taro.com');
        for (const token of [outro,p]) {
            const s=await conectarSocket(base,token);
            sockets.push(s);
            assert.ok((await s.emitir('entrar_sala',77)).ok);
        }
        const revogar = alvo => api('seguranca/revogar',c,{alvo});
        assert.equal((await revogar(jwt.decode(p).sid)).quantidade,0);
        assert.equal((await revogar('outras')).quantidade,1);
        await sockets[0].esperar('fechado');
        await assert.rejects(conectarSocket(base,outro));
        assert.equal(sockets[1].connected,true);
        assert.equal(consultas.at(-1).status,'EM_ANDAMENTO');
        await api('sessao',outro,undefined,401);
        await api('seguranca/sair',c,{});
        await api('sessao',c,undefined,401);
    } finally { sockets.forEach(s=>s.fechar()); await new Promise(r=>io.close(r)); }
});
