'use strict';
process.env.DATABASE_MODE='memory';process.env.NODE_ENV='test';
const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const turno=()=>new Promise(r=>setImmediate(r));
class SocketFake extends EventEmitter {
    constructor(){super();this.io=new EventEmitter();this.connected=false;this.saidas=[];this.conexoes=0;this.descartes=0;}
    get volatile(){return this;}
    timeout(){return this;}
    emit(nome,dados,ack){this.saidas.push({nome,dados,ack});return this;}
    receber(nome,...args){return super.emit(nome,...args);}
    connect(){this.conexoes++;this.connected=true;this.receber('connect');}
    disconnect(){this.descartes++;this.connected=false;this.receber('disconnect','io client disconnect');}
}
const mensagem=(id,extra={})=>({id,idConsulta:7,idEmissor:1,tipoEmissor:'CLIENTE',emissor:'Cliente',mensagem:'Olá',horario:'2026-11-12T20:00:00.000Z',...extra});
const estadoProtegido = extra => ({ idConsulta: 7, estado: 'EM_ATENDIMENTO', revisao: 10, servidorEm: '2026-11-13T12:00:05Z',
    tempoFaturavelMs: 5000, tempoRestanteMs: 595000, estadoLiquidacao: 'AGUARDANDO', podeEnviar: true,
    presencas: [{ tipo: 'CLIENTE', presente: true, pronto: true }, { tipo: 'TAROLOGO', presente: true, pronto: true }], ...extra });
test('Cronômetro visual não extrapola tempo; estado atrasado ou reabertura após liquidação são recusados', async () => {
    const { aceitarEstado, tempoConfirmado } = await import('../public/js/celestial/atendimento-tempo.mjs');
    const d = estadoProtegido({});
    assert.equal(tempoConfirmado(59999), '00:59'); assert.equal(tempoConfirmado(600000), '10:00');
    assert.equal(aceitarEstado(null, d, 7), true);
    for (const alteracao of [{ idConsulta: 8 }, { revisao: 9 }, { tempoFaturavelMs: -1 }, { servidorEm: 'inválido' },
        { servidorEm: '2026-11-13T12:00:04Z' }, { presencas: [] }]) assert.equal(aceitarEstado(d, { ...d, ...alteracao }, 7), false);
    const fim = { ...d, estado: 'ENCERRADO', estadoLiquidacao: 'CONCLUIDA' };
    assert.equal(aceitarEstado(fim, { ...fim, estadoLiquidacao: 'PENDENTE' }, 7), false);
    assert.equal(aceitarEstado(fim, d, 7), false);
});
test('Sala protegida: prontidão explícita, heartbeat único com geração/sequência, pausa e liberação de timers/listeners', async t => {
    const { criarConexaoSala } = await import('../public/js/celestial/atendimento-conexao.mjs');
    t.mock.timers.enable({ apis: ['setInterval'] });
    const socket = new SocketFake(), dtos = [], estados = [];
    const c = criarConexaoSala({ socket, idConsulta: 7, verificar: async () => ({ status: 'AGENDADO' }), aoEstado: e => estados.push(e), aoConsulta() {}, aoMensagens() {}, aoAtendimento: d => dtos.push(d) });
    c.conectar(); await turno();
    socket.saidas[0].ack(null, { ok: true, idConsulta: 7, protecaoAtendimento: true, geracaoSala: 'geracao-fixture', atendimento: estadoProtegido({ podeEnviar: false }) });
    assert.equal((await c.enviar('Antes da prontidão')).ok, false);
    assert.equal(socket.saidas.filter(s => s.nome === 'atendimento_pronto').length, 0);
    assert.equal(estados.at(-1).minhaProntidao, false); // presença agregada de outra aba não confirma esta conexão.
    const pronto = c.confirmarProntidao(true), evento = socket.saidas.at(-1);
    assert.deepEqual(evento.dados, { idConsulta: 7, geracaoSala: 'geracao-fixture', sequencia: 1, pronto: true });
    evento.ack(null, { ok: true, atendimento: estadoProtegido({}) }); assert.equal((await pronto).ok, true);
    assert.equal(estados.at(-1).minhaProntidao, true);
    t.mock.timers.tick(2000); const hb = socket.saidas.at(-1); assert.equal(hb.nome, 'atendimento_presenca'); assert.equal(hb.dados.sequencia, 2);
    t.mock.timers.tick(4000); assert.equal(socket.saidas.at(-1), hb); // não empilha confirmações em trânsito.
    hb.ack(null, { ok: true, atendimento: estadoProtegido({ estado: 'PAUSADO', podeEnviar: false }) });
    assert.equal((await c.enviar('Durante pausa')).ok, false);
    c.dispose(); const n = socket.saidas.length; t.mock.timers.tick(10000);
    assert.equal(socket.saidas.length, n); assert.equal(socket.eventNames().length, 0); assert.equal(dtos.length, 3);
});
test('Sala protegida: perda de ACK de presença exige reentrada, nova geração e nova prontidão', async t => {
    const { criarConexaoSala } = await import('../public/js/celestial/atendimento-conexao.mjs');
    t.mock.timers.enable({ apis: ['setInterval'] });
    const socket = new SocketFake(), estados = [];
    const c = criarConexaoSala({ socket, idConsulta: 7, verificar: async () => ({ status: 'AGENDADO' }), aoEstado: d => estados.push(d), aoConsulta() {}, aoMensagens() {} });
    c.conectar(); await turno(); socket.saidas[0].ack(null, { ok: true, idConsulta: 7, protecaoAtendimento: true, geracaoSala: 'anterior', atendimento: estadoProtegido({}) });
    t.mock.timers.tick(2000); socket.saidas.at(-1).ack(new Error('ACK perdido'));
    assert.equal(estados.at(-1).pronta, false); const n = socket.saidas.length; t.mock.timers.tick(6000); assert.equal(socket.saidas.length, n);
    await c.reconectar(); socket.saidas.at(-1).ack(null, { ok: true, idConsulta: 7, protecaoAtendimento: true, geracaoSala: 'nova', atendimento: estadoProtegido({ podeEnviar: false }) });
    const p = c.confirmarProntidao(true); assert.equal(socket.saidas.at(-1).dados.geracaoSala, 'nova'); assert.equal(socket.saidas.at(-1).dados.sequencia, 1);
    socket.saidas.at(-1).ack(null, { ok: true, atendimento: estadoProtegido({}) }); await p;
    c.dispose();
});
test('Sala visual: histórico, evento e ACK do mesmo ID são deduplicados sem confundir papéis de IDs iguais',async()=>{
    const {criarMensagens,mensagemPropria}=await import('../public/js/celestial/atendimento-mensagens.mjs');
    const m=criarMensagens(7),a=mensagem(1),b=mensagem(2,{tipoEmissor:'TAROLOGO',emissor:'Profissional'});
    assert.equal(m.adicionar([a]),true);assert.equal(m.adicionar([a]),false);m.adicionar([b,a]);assert.equal(m.listar().length,2);
    assert.equal(mensagemPropria(a,{id:1,tipo:'TAROLOGO'}),false);assert.equal(mensagemPropria(b,{id:1,tipo:'TAROLOGO'}),true);
    assert.equal(m.adicionar([mensagem(3,{idConsulta:9}),mensagem(4,{tipoEmissor:'ADMIN'}),mensagem(5,{mensagem:' '}),mensagem(6,{horario:'errado'})]),false);
});
test('Sala visual: mensagem XSS é preservada como texto, limite de memória e fallback legado são estáveis',async()=>{
    const {criarMensagens}=await import('../public/js/celestial/atendimento-mensagens.mjs');const m=criarMensagens(7,2);
    const x=mensagem(undefined,{mensagem:'<img src=x onerror=alert(1)>'});m.adicionar([x,x]);assert.equal(m.listar().length,1);assert.equal(m.listar()[0].mensagem,x.mensagem);
    m.adicionar([mensagem(1),mensagem(2)]);assert.equal(m.listar().length,2);
});
test('Sala visual: reconexão reentra uma vez, listeners não se multiplicam e dispose limpa tudo',async()=>{
    const {criarConexaoSala}=await import('../public/js/celestial/atendimento-conexao.mjs');
    const socket=new SocketFake(),estados=[];
    const c=criarConexaoSala({socket,idConsulta:7,verificar:async()=>({id:7,status:'AGENDADO'}),aoEstado:e=>estados.push(e),aoConsulta(){},aoMensagens(){}});
    c.conectar();await turno();assert.equal(socket.saidas.length,1);socket.saidas[0].ack(null,{ok:true,idConsulta:7});assert.equal(estados.at(-1).pronta,true);
    socket.connected=false;socket.receber('disconnect','transport close');assert.equal(estados.at(-1).pronta,false);
    socket.connect();await turno();assert.equal(socket.saidas.filter(s=>s.nome==='entrar_sala').length,2);assert.equal(socket.listenerCount('connect'),1);
    socket.saidas[1].ack(null,{ok:true,idConsulta:7});c.dispose();c.dispose();
    assert.equal(socket.eventNames().length,0);assert.equal(socket.io.eventNames().length,0);assert.equal(socket.descartes,1);
});
test('Sala visual: entrada pendente não envia, envio em curso bloqueia duplicação e ACK perdido não gera retry',async()=>{
    const {criarConexaoSala}=await import('../public/js/celestial/atendimento-conexao.mjs');const socket=new SocketFake(),recebidas=[];
    const c=criarConexaoSala({socket,idConsulta:7,verificar:async()=>({status:'AGENDADO'}),aoEstado(){},aoConsulta(){},aoMensagens:m=>recebidas.push(...m)});
    c.conectar();assert.equal((await c.enviar('Antes de entrar')).ok,false);await turno();socket.saidas[0].ack(null,{ok:true,idConsulta:7});
    const primeira=c.enviar('Mensagem');assert.equal((await c.enviar('Mensagem')).ok,false);assert.equal(socket.saidas.length,2);
    socket.saidas[1].ack(new Error('ACK perdido'));assert.equal((await primeira).incerta,true);assert.equal(socket.saidas.length,2);
    const segunda=c.enviar('Outra');socket.saidas[2].ack(null,{ok:true,mensagem:mensagem(9)});assert.equal((await segunda).ok,true);assert.equal(recebidas[0].id,9);
    const interrompida=c.enviar('Rascunho');c.dispose();assert.equal((await interrompida).abandonada,true);
});
test('Sala visual: encerramento impede mensagens e ACK antigo não reabre sala',async()=>{
    const {criarConexaoSala}=await import('../public/js/celestial/atendimento-conexao.mjs');const socket=new SocketFake(),estados=[],consultas=[],recebidas=[];
    const c=criarConexaoSala({socket,idConsulta:7,verificar:async()=>({status:'AGENDADO'}),aoEstado:e=>estados.push(e),aoConsulta:x=>consultas.push(x),aoMensagens:m=>recebidas.push(...m)});
    c.conectar();await turno();const ack=socket.saidas[0].ack;
    socket.receber('consulta_atualizada',{idConsulta:8,status:'FINALIZADO'});assert.equal(socket.connected,true);
    socket.receber('consulta_atualizada',{idConsulta:7,status:'FINALIZADO'});ack(null,{ok:true,idConsulta:7});
    assert.equal(estados.at(-1).encerrada,true);assert.equal(estados.at(-1).pronta,false);assert.equal((await c.enviar('Não pode')).ok,false);
    socket.receber('receber_mensagem',mensagem(1));assert.equal(recebidas.length,0);c.dispose();
});
test('Sala visual: dispose durante validação cancela entrada e callbacks obsoletos',async()=>{
    const {criarConexaoSala}=await import('../public/js/celestial/atendimento-conexao.mjs');const socket=new SocketFake();let concluir;
    const c=criarConexaoSala({socket,idConsulta:7,verificar:()=>new Promise(r=>{concluir=r;}),aoEstado(){},aoConsulta(){throw new Error('Obsoleto');},aoMensagens(){}});
    c.conectar();c.dispose();concluir({status:'AGENDADO'});await turno();assert.equal(socket.saidas.length,0);
});
test('Sala visual: desligamento pelo servidor não reconecta automaticamente sem revalidar',async()=>{
    const {criarConexaoSala}=await import('../public/js/celestial/atendimento-conexao.mjs');const socket=new SocketFake();let valida=true;
    const c=criarConexaoSala({socket,idConsulta:7,verificar:async()=>{if(!valida)throw new Error('Bloqueado');return{status:'AGENDADO'};},aoEstado(){},aoConsulta(){},aoMensagens(){}});
    c.conectar();await turno();socket.saidas[0].ack(null,{ok:true,idConsulta:7});valida=false;socket.connected=false;socket.receber('disconnect','io server disconnect');
    await turno();await c.reconectar();assert.equal(socket.conexoes,1);assert.equal((await c.enviar('Bloqueado')).ok,false);c.dispose();
});
test('Sala visual: rota exige participante e estados de mensagens preservam contrato existente',async()=>{
    const {acesso}=await import('../public/js/celestial/session.mjs');const{permiteMensagens}=await import('../public/js/celestial/atendimento-mensagens.mjs');
    assert.equal(acesso('/atendimento/7',null),'/entrar');assert.equal(acesso('/atendimento/7',{tipo:'ADMIN'}),'/admin');
    for(const tipo of ['CLIENTE','TAROLOGO'])assert.equal(acesso('/atendimento/7',{tipo}),'/atendimento/7');
    assert.equal(permiteMensagens('AGENDADO'),true);assert.equal(permiteMensagens('EM_ANDAMENTO'),true);assert.equal(permiteMensagens('FINALIZADO'),false);
});
