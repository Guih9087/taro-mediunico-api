'use strict';
// Execução explícita com o iniciador já rodando em 3103. Não imprime credenciais.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto'), { conectarSocket } = require('./fixtures/socket-realtime.cjs');
const base = 'http://127.0.0.1:3103', pausa = () => new Promise(r => setTimeout(r, 120));
async function main() {
    const acesso = fs.readFileSync(path.join(process.env.LOCALAPPDATA, 'TaroMediunico/mesa-demo/acesso-local.txt'), 'utf8');
    const perfis = [...acesso.matchAll(/E-mail: ([^\r\n]+)\r?\nSenha: ([^\r\n]+)/g)]; assert.equal(perfis.length, 2);
    const health = await (await fetch(base + '/health')).json(); assert.equal(health.persistencia, 'memory');
    const api = async (rota, token, body, method = body ? 'POST' : 'GET') => {
        const r = await fetch(base + rota, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type':'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
        assert.equal(r.status, 200); return r.json();
    };
    const [c, t] = await Promise.all(perfis.map(p => api('/auth/login', null, { email: p[1], senha: p[2] })));
    const cs = await conectarSocket(base, c.token), ts = await conectarSocket(base, t.token); let reconectado;
    try {
        for (const s of [cs, ts]) assert.equal((await s.emitir('entrar_sala', 7)).ok, true);
        let mesa = (await ts.emitir('mesa_obter', { idConsulta: 7 })).mesa;
        const consulta = (await api('/consultas/minhas', t.token)).find(c => c.id === 7);
        if (consulta.status === 'AGENDADO') await api('/consultas/7/status', t.token, { status:'EM_ANDAMENTO' }, 'PATCH');
        const agir = async (acao, extra = {}) => {
            await pausa(); const r = await ts.emitir('mesa_comando', { idConsulta:7, instancia:mesa.instancia, revisao:mesa.revisao, operacaoId:randomUUID(), acao,...extra });
            assert.equal(r.ok, true); mesa = r.mesa; return mesa;
        };
        if (['EMBARALHADA','DISTRIBUIDA'].includes(mesa.fase)) await agir('encerrar');
        await agir('selecionar', { sistema:'petit-lenormand',metodo:'linha-tres' }); await agir('embaralhar'); await agir('distribuir');
        assert.ok(mesa.cartas.every(c => !c.carta));
        for (const posicao of [0,1,2]) await agir('revelar', { posicao });
        assert.deepEqual(await cs.esperar('mesa_atualizada', e => e.revisao === mesa.revisao), mesa);
        assert.equal(new Set(mesa.cartas.map(c => c.carta.id)).size,3);
        cs.fechar(); reconectado = await conectarSocket(base,c.token); await reconectado.emitir('entrar_sala',7);
        assert.deepEqual((await reconectado.emitir('mesa_obter',{idConsulta:7})).mesa,mesa);
        console.log(JSON.stringify({resultado:'OK',endereco:base+'/#/atendimento/7',perfisAutenticados:2,inicioConsulta:'CONFIRMADO',tiragemTresCartas:'SINCRONIZADA',reconexao:'ESTADO_RECUPERADO',persistencia:'MEMORIA - reinicio apaga a mesa',credenciais:'SOMENTE_ARQUIVO_LOCAL'}));
    } finally { cs.fechar(); ts.fechar(); reconectado?.fechar(); }
}
main().catch(e => { console.error(JSON.stringify({resultado:'FALHA',codigo:e.code || 'FALHA_ACESSO_DEMO'}));process.exitCode=1; });
