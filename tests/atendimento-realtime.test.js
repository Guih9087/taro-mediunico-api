'use strict';
process.env.DATABASE_MODE = 'memory'; process.env.NODE_ENV = 'test'; process.env.DEMO_MODE = 'true';
process.env.JWT_SECRET = 'FICTICIO_REALTIME_ATENDIMENTO_331_123456789';
process.env.DEMO_ADMIN_EMAIL = 'admin.sala@example.test'; process.env.DEMO_ADMIN_PASSWORD = 'Ficticio-admin-331';
const { test } = require('node:test'), assert = require('node:assert/strict'), jwt = require('jsonwebtoken');
const { conectarSocket } = require('./fixtures/socket-realtime.cjs');
test('Sala Socket.IO real sobre WebSocket: autorização, mensagens, histórico, encerramento e bloqueio em memory', async t => {
    const { server, io } = require('../server');
    const { consultas } = require('../src/controllers/consultas.controller');
    for (const id of [1,3,4]) consultas.push({ id, idCliente: 1, idTarologo: 1, dataHora: new Date(Date.now()-60000).toISOString(), duracaoMinutos: 30, valorTotal: 90, status: 'AGENDADO' });
    await new Promise(r => server.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + server.address().port;
    const api = async (path, body, token, method = body ? 'POST' : 'GET') => {
        const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type':'application/json' } : {}), ...(token ? { authorization:'Bearer '+token } : {}) }, ...(body ? { body:JSON.stringify(body) } : {}) });
        return { status:r.status, body:await r.json() };
    };
    const login = async (email, senha='demo12345') => (await api('/auth/login',{email,senha})).body;
    const sockets = []; const abrir = async token => { const s = await conectarSocket(base,token); sockets.push(s); return s; };
    try {
        const c = await login('cliente.demo@exemplo.test'), p = await login('astra@taro.com'), terceiro = await login('cliente2.demo@exemplo.test');
        const admin = await login(process.env.DEMO_ADMIN_EMAIL,process.env.DEMO_ADMIN_PASSWORD);
        let cliente, prof, intruso, administrador;
        await t.test('Handshake sem JWT/inválido é recusado; participantes entram e terceiros/admin não', async () => {
            await assert.rejects(conectarSocket(base)); await assert.rejects(conectarSocket(base,'jwt-invalido'));
            cliente = await abrir(c.token); prof = await abrir(p.token); intruso = await abrir(terceiro.token); administrador = await abrir(admin.token);
            assert.equal((await intruso.emitir('entrar_sala',1)).ok,false);
            assert.equal((await administrador.emitir('entrar_sala',1)).ok,false);
            assert.equal((await intruso.emitir('enviar_mensagem',{idConsulta:1,mensagem:'Terceiro recusado'})).ok,false);
            assert.equal((await cliente.emitir('enviar_mensagem',{idConsulta:1,mensagem:'Antes de entrar'})).ok,false);
            assert.equal((await cliente.emitir('entrar_sala',1)).ok,true); assert.deepEqual(await cliente.esperar('historico_mensagens'),[]);
            assert.equal((await prof.emitir('entrar_sala',1)).ok,true); assert.deepEqual(await prof.esperar('historico_mensagens'),[]);
        });
        let primeira, segunda;
        await t.test('Troca bidirecional tem ID estável e autoria real, sem vazar a terceiros', async () => {
            assert.equal((await cliente.emitir('enviar_mensagem',{idConsulta:1,mensagem:' '})).ok,false);
            assert.equal((await cliente.emitir('enviar_mensagem',{idConsulta:1,mensagem:'x'.repeat(2001)})).ok,false);
            await new Promise(r=>setTimeout(r,320));
            const a = await cliente.emitir('enviar_mensagem',{idConsulta:1,mensagem:'<img src=x onerror=alert(1)>',idEmissor:99,tipoEmissor:'ADMIN'});
            assert.equal(a.ok,true); primeira=a.mensagem; assert.equal(primeira.idEmissor,1); assert.equal(primeira.tipoEmissor,'CLIENTE');
            assert.deepEqual(await prof.esperar('receber_mensagem'),primeira); assert.deepEqual(await cliente.esperar('receber_mensagem'),primeira);
            const b = await prof.emitir('enviar_mensagem',{idConsulta:1,mensagem:'Bem-vindo à consulta.'}); segunda=b.mensagem;
            assert.equal(b.ok,true); assert.equal(segunda.tipoEmissor,'TAROLOGO'); assert.notEqual(segunda.id,primeira.id);
            assert.deepEqual(await cliente.esperar('receber_mensagem'),segunda);
            assert.equal(intruso.recebidos.some(e=>['receber_mensagem','historico_mensagens'].includes(e.nome)),false);
            assert.equal(administrador.recebidos.some(e=>['receber_mensagem','historico_mensagens'].includes(e.nome)),false);
        });
        await t.test('Reconexão recupera histórico com os mesmos IDs', async () => {
            cliente.fechar(); cliente=await abrir(c.token);
            assert.equal((await cliente.emitir('entrar_sala',1)).ok,true);
            const hist=await cliente.esperar('historico_mensagens'); assert.deepEqual(hist.map(m=>m.id),[primeira.id,segunda.id]);
        });
        await t.test('Estado real é notificado; finalização remove salas e recusa novos envios/entradas', async () => {
            assert.equal((await api('/consultas/1/status',{status:'EM_ANDAMENTO'},p.token,'PATCH')).status,200);
            assert.equal((await cliente.esperar('consulta_atualizada')).status,'EM_ANDAMENTO');
            assert.equal((await api('/consultas/1/status',{status:'FINALIZADO'},p.token,'PATCH')).status,200);
            assert.equal((await cliente.esperar('consulta_atualizada')).status,'FINALIZADO');
            assert.equal(io.sockets.adapter.rooms.has('consulta_1'),false);
            assert.equal((await cliente.emitir('enviar_mensagem',{idConsulta:1,mensagem:'Não permitido'})).ok,false);
            assert.equal((await cliente.emitir('entrar_sala',1)).ok,false);
            const aval=await api('/avaliacoes',{idConsulta:1,nota:5,comentario:'Avaliação sintética após finalizar.'},c.token); assert.equal(aval.status,201);
            assert.equal((await api('/avaliacoes',{idConsulta:3,nota:5},c.token)).status,409);
        });
        await t.test('Histórico memory é limitado a cem mensagens recentes, sem alterar regras de horário', async t => {
            await cliente.emitir('entrar_sala',4); await cliente.esperar('historico_mensagens');
            let clock=Date.now(); t.mock.method(Date,'now',()=>{clock+=500;return clock;});
            for(let i=0;i<102;i++) assert.equal((await cliente.emitir('enviar_mensagem',{idConsulta:4,mensagem:'Sintética '+i})).ok,true);
            await prof.emitir('entrar_sala',4); const hist=await prof.esperar('historico_mensagens');
            assert.equal(hist.length,100); assert.equal(hist[0].mensagem,'Sintética 2'); assert.equal(hist[99].mensagem,'Sintética 101');
        });
        await t.test('Bloqueio administrativo desconecta socket existente e impede nova autenticação', async () => {
            assert.equal((await cliente.emitir('entrar_sala',3)).ok,true);
            assert.equal((await api('/admin/clientes/1/status',{status:'BLOQUEADO'},admin.token,'PATCH')).status,200);
            await cliente.esperar('fechado'); assert.equal(cliente.connected,false);
            await assert.rejects(conectarSocket(base,c.token)); assert.equal((await api('/clientes/saldo',null,c.token)).status,401);
            assert.equal((await api('/admin/clientes/1/status',{status:'ATIVO'},admin.token,'PATCH')).status,200);
        });
        await t.test('JWT expirado desconecta inclusive participante que só recebe mensagens', async () => {
            const curto=jwt.sign({sid:jwt.decode(c.token).sid,id:1,tipo:'CLIENTE',email:'cliente.demo@exemplo.test'},process.env.JWT_SECRET,{expiresIn:2});
            const s=await abrir(curto); assert.equal((await s.emitir('entrar_sala',3)).ok,true);
            await s.esperar('fechado',()=>true,3500); assert.equal(s.connected,false);
        });
        const tecnica=await fetch(base+'/teste-chat.html'); assert.equal(tecnica.status,200);
        const esm=await fetch(base+'/socket.io/socket.io.esm.min.js'); assert.equal(esm.status,200); assert.match(esm.headers.get('content-type'),/javascript/);
    } finally { sockets.forEach(s=>s.fechar()); await new Promise(r=>io.close(r)); }
});
