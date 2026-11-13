'use strict';
process.env.DATABASE_MODE = 'memory'; process.env.NODE_ENV = 'test';
const { test } = require('node:test'), assert = require('node:assert/strict');
const { criarServicoPersistente } = require('../src/services/atendimento/servico-persistente');
const { criarMotorAtendimento } = require('../src/services/atendimento/motor');
const { criarFixtureAtendimento } = require('./fixtures/atendimento-memory.cjs');
const { criarPrismaAtendimentoFake } = require('./fixtures/atendimento-prisma-fake.cjs');
const geracao = '11111111-1111-4111-8111-111111111111', novaGeracao = '22222222-2222-4222-8222-222222222222';
async function ambiente({ registrar = true } = {}) {
    const f = criarPrismaAtendimentoFake(); let tempo = f.inicio - 1000;
    const criar = (g = geracao) => criarServicoPersistente({ prisma: f.prisma, habilitado: true,
        inicioPolitica: new Date(f.inicio - 20000), geracaoProcesso: g, agora: () => tempo });
    const servico = criar(), cliente = { id: 1, tipo: 'CLIENTE' }, tarologo = { id: 2, tipo: 'TAROLOGO' };
    if (registrar) await f.prisma.$transaction(tx => servico.registrarNovaEmTransacao(tx, f.ler().consulta[0]), { isolationLevel: 'Serializable' });
    const executar = (tipo, ator, comando = {}) => servico.comandar({ idConsulta: 7, tipo, ator, comando });
    const sequencias = new Map(); let c, t;
    const revisao = () => Number(f.ler().atendimentoConsulta[0].revisao);
    async function prontos() {
        c = (await executar('ABRIR', cliente)).sessaoId; t = (await executar('ABRIR', tarologo)).sessaoId;
        sequencias.set(c, 1); sequencias.set(t, 1);
        await executar('PRONTO', cliente, { sessaoId: c, sequencia: 1, pronto: true });
        await executar('PRONTO', tarologo, { sessaoId: t, sequencia: 1, pronto: true });
        return { c, t };
    }
    async function confirmar(ms) {
        tempo = f.inicio + ms;
        const confirmacoes = [[cliente, c], [tarologo, t]].map(([ator, sessaoId]) => {
            const sequencia = sequencias.get(sessaoId) + 1; sequencias.set(sessaoId, sequencia);
            return { ator, comando: { sessaoId, sequencia } };
        });
        return servico.comandar({ idConsulta: 7, tipo: 'CHECKPOINT_PRESENCAS', confirmacoes });
    }
    async function iniciar() { await prontos(); tempo = f.inicio; await executar('INICIAR', tarologo, { revisao: revisao() }); }
    async function atender(ate) { for (let ms = 5000; ms <= ate; ms += 5000) await confirmar(ms); }
    return { f, servico, criar, cliente, tarologo, executar, revisao, prontos, confirmar, iniciar, atender,
        em(ms) { tempo = f.inicio + ms; }, sessaoCliente: () => c, sessaoTarologo: () => t };
}

test('Persistência preparada: inativa por padrão, sem tocar no client ou no banco', async () => {
    const servico = criarServicoPersistente({ prisma: new Proxy({}, { get() { throw new Error('NÃO ACESSAR'); } }) });
    await assert.rejects(servico.comandar({ idConsulta: 7, tipo: 'ATUALIZAR' }), /não ativada/);
    await assert.rejects(servico.liquidar(7), /não ativada/);
    await assert.rejects(servico.recuperarPendentes(), /não ativada/);
    await assert.rejects(servico.registrarNovaEmTransacao(null, null), /não ativada/);
});

test('MySQL simulado: revogar aba recente conserva checkpoint bilateral e permite processamento posterior',async()=>{
    const a=await ambiente();await a.iniciar();a.em(1000);
    const segunda=(await a.executar('ABRIR',a.cliente)).sessaoId;
    await a.executar('PRONTO',a.cliente,{sessaoId:segunda,sequencia:1,pronto:true});
    a.em(2000);await a.executar('PRESENCA',a.tarologo,{sessaoId:a.sessaoTarologo(),sequencia:2});
    await a.servico.revogarSessao(7,segunda);a.em(2500);
    const d=(await a.executar('ATUALIZAR')).atendimento;
    assert.equal(d.estado,'EM_ATENDIMENTO');assert.equal(d.tempoFaturavelMs,1000);
    assert.equal(a.f.ler().movimentoCarteira.length,1);
});

test('MySQL simulado: cadastro da política, presença sem JWT e checkpoints sobrevivem à troca do objeto serviço', async () => {
    const a = await ambiente(); await a.iniciar(); await a.atender(10000);
    const novo = a.criar(); a.em(11000);
    const r = await novo.comandar({ idConsulta: 7, tipo: 'ATUALIZAR' });
    assert.equal(r.atendimento.tempoFaturavelMs, 10000); assert.equal(r.atendimento.estado, 'EM_ATENDIMENTO');
    const estado = a.f.ler(); assert.equal(estado.consulta[0].status, 'EM_ANDAMENTO');
    assert.ok(estado.presencaAtendimento.every(p => /^[a-f0-9]{64}$/.test(p.id) && !('token' in p)));
    assert.ok(!JSON.stringify(r).includes('sessao')); assert.ok(!('presencas' in r.atendimento));
    assert.ok(a.f.controle.locks > 0);
});

test('MySQL simulado: finalização em três minutos congela resultado e liquida exatamente 2100 centavos', async () => {
    const a = await ambiente(); await a.iniciar(); await a.atender(180000);
    await a.executar('FINALIZAR', a.tarologo, { revisao: a.revisao() });
    let s = a.f.ler(); assert.equal(s.atendimentoConsulta[0].estadoLiquidacao, 'PENDENTE');
    assert.equal(s.usuario[0].saldoCentavos, 7000); assert.equal(s.consulta[0].status, 'EM_ANDAMENTO');
    const r = await a.servico.liquidar(7); assert.equal(r.cobradoCentavos, 900); assert.equal(r.estornoCentavos, 2100);
    s = a.f.ler(); assert.equal(s.consulta[0].status, 'FINALIZADO'); assert.equal(s.consulta[0].valorCentavos, 3000);
    assert.equal(s.usuario[0].saldoCentavos, 9100); assert.equal(s.movimentoCarteira.length, 2);
    const antes = a.f.ler(); assert.deepEqual(await a.servico.liquidar(7), r); assert.deepEqual(a.f.ler(), antes);
});

test('MySQL simulado: atendimento integral mantém débito e não cria movimento zero', async () => {
    const a = await ambiente(); await a.iniciar(); await a.atender(600000);
    const r = await a.servico.liquidar(7); assert.equal(r.estornoCentavos, 0); assert.equal(r.cobradoCentavos, 3000);
    assert.equal(a.f.ler().movimentoCarteira.length, 1); assert.equal(a.f.ler().atendimentoConsulta[0].idMovimentoEstorno, null);
});

test('MySQL simulado: cancelamento da espera mantém eventos/presenças revogadas e estorno integral', async () => {
    const a = await ambiente(); await a.prontos();
    await a.executar('CANCELAR', a.cliente, { revisao: a.revisao() });
    const r = await a.servico.liquidar(7); const s = a.f.ler();
    assert.equal(r.estornoCentavos, 3000); assert.equal(s.consulta[0].status, 'CANCELADO');
    assert.equal(s.presencaAtendimento.length, 2); assert.ok(s.presencaAtendimento.every(p => p.revogadaEm));
    assert.ok(s.eventoAtendimento.some(e => e.tipo === 'ENCERRADO')); assert.equal(s.usuario[0].saldoCentavos, 10000);
});

test('MySQL simulado: ausência processada por atualização encerra e recupera liquidação pendente', async () => {
    const a = await ambiente(); a.em(300000); await a.executar('ATUALIZAR');
    const r = await a.servico.recuperarPendentes(); assert.equal(r[0].ok, true);
    assert.equal(r[0].atendimento.estornoCentavos, 3000); assert.deepEqual(await a.servico.recuperarPendentes(), []);
});

test('MySQL simulado: falhas da liquidação revertem carteira, movimento, estado e evento', async () => {
    for (const ponto of ['usuario.updateMany', 'movimentoCarteira.create', 'atendimentoConsulta.updateMany', 'eventoAtendimento.create', 'consulta.updateMany']) {
        const a = await ambiente(); await a.iniciar(); await a.atender(5000);
        await a.executar('FINALIZAR', a.tarologo, { revisao: a.revisao() }); const antes = a.f.ler();
        a.f.controle.falharEm = ponto;
        await assert.rejects(a.servico.liquidar(7), e => !e.message.includes('PRIVADA'));
        assert.deepEqual(a.f.ler(), antes);
        const r = await a.servico.recuperarPendentes(); assert.equal(r[0].ok, true); assert.equal(a.f.ler().movimentoCarteira.length, 2);
    }
});

test('MySQL simulado: P2034 repete o mesmo corte e perda de resposta recupera resultado confirmado', async () => {
    const a = await ambiente(); await a.iniciar(); await a.atender(5000);
    a.f.controle.p2034 = 1; await a.executar('FINALIZAR', a.tarologo, { revisao: a.revisao() });
    assert.equal(a.f.ler().eventoAtendimento.filter(e => e.tipo === 'ENCERRADO').length, 1);
    a.f.controle.respostaPerdida = true; const r = await a.servico.liquidar(7);
    assert.equal(r.estadoLiquidacao, 'CONCLUIDA'); assert.equal(a.f.ler().movimentoCarteira.length, 2);
    assert.equal(a.f.ler().eventoAtendimento.filter(e => e.tipo === 'LIQUIDACAO_CONCLUIDA').length, 1);
});

test('MySQL simulado: finalizações/liquidações concorrentes têm um resultado e um crédito', async () => {
    const a = await ambiente(); await a.iniciar(); await a.atender(5000); const revisao = a.revisao();
    await Promise.all(Array.from({ length: 8 }, () => a.executar('FINALIZAR', a.tarologo, { revisao })));
    const resultados = await Promise.all(Array.from({ length: 8 }, () => a.servico.liquidar(7)));
    resultados.forEach(r => assert.deepEqual(r, resultados[0]));
    assert.equal(a.f.ler().movimentoCarteira.length, 2); assert.equal(a.f.ler().usuario[0].saldoCentavos, 9975);
});

test('MySQL simulado: legado não recebe atendimento implícito e estado divergente exige revisão', async () => {
    const legado = await ambiente({ registrar: false });
    await assert.rejects(legado.executar('ATUALIZAR'), /legado/); assert.equal(legado.f.ler().atendimentoConsulta.length, 0);
    const a = await ambiente(); a.f.adulterar(s => { s.consulta[0].status = 'CANCELADO'; });
    const antes = a.f.ler(); await assert.rejects(a.executar('ATUALIZAR'), /diverge/); assert.deepEqual(a.f.ler(), antes);
});

test('MySQL simulado: débito, contrato, resultado e estorno conflitantes bloqueiam qualquer crédito', async () => {
    for (const adulterar of [s => { s.movimentoCarteira[0].valorCentavos = -1; },
        s => { s.atendimentoConsulta[0].tarifaMinutoCentavos = 1; }, s => { s.atendimentoConsulta[0].estornoCentavos = 3001; },
        s => { s.movimentoCarteira.push({ id: 2, idConsulta: 7, idUsuario: 1, tipo: 'ESTORNO_CONSULTA', valorCentavos: 3000, chaveIdempotencia: 'consulta:7:estorno' }); }]) {
        const a = await ambiente(); await a.executar('CANCELAR', a.cliente, { revisao: a.revisao() });
        a.f.adulterar(adulterar); const antes = a.f.ler(); await assert.rejects(a.servico.liquidar(7)); assert.deepEqual(a.f.ler(), antes);
    }
});

test('MySQL simulado: terceiro, cliente tentando finalizar e conta bloqueada são recusados', async () => {
    const a = await ambiente(); await a.iniciar(); const antes = a.f.ler();
    await assert.rejects(a.executar('ABRIR', { id: 9, tipo: 'CLIENTE' }), /autorizado/);
    await assert.rejects(a.executar('FINALIZAR', a.cliente, { revisao: a.revisao() }), /tarólogo/);
    assert.deepEqual(a.f.ler(), antes);
    a.f.adulterar(s => { s.usuario[0].ativo = false; }); const bloqueado = a.f.ler();
    await assert.rejects(a.executar('PRESENCA', a.cliente, { sessaoId: a.sessaoCliente(), sequencia: 99 }), /indisponível/);
    assert.deepEqual(a.f.ler(), bloqueado);
});

test('MySQL simulado: limite da carteira mantém intento pendente e recuperação informa falha sem apagar dados', async () => {
    const a = await ambiente(); await a.executar('CANCELAR', a.cliente, { revisao: a.revisao() });
    a.f.adulterar(s => { s.usuario[0].saldoCentavos = 2147483647; }); const antes = a.f.ler();
    const r = await a.servico.recuperarPendentes(); assert.equal(r[0].ok, false); assert.deepEqual(a.f.ler(), antes);
});

test('MySQL simulado: reinício invalida presenças antigas, conserva tempo confirmado e não cobra a indisponibilidade', async () => {
    const a = await ambiente(); await a.iniciar(); await a.atender(10000); const antigo = a.sessaoCliente();
    a.em(30000); const novo = a.criar(novaGeracao);
    const r = await novo.comandar({ idConsulta: 7, tipo: 'ATUALIZAR' });
    assert.equal(r.atendimento.estado, 'PAUSADO'); assert.equal(r.atendimento.tempoFaturavelMs, 10000);
    assert.ok(a.f.ler().presencaAtendimento.every(p => p.revogadaEm));
    await assert.rejects(novo.comandar({ idConsulta: 7, tipo: 'PRESENCA', ator: a.cliente, comando: { sessaoId: antigo, sequencia: 99 } }), /Sessão/);
    a.em(70000); await novo.comandar({ idConsulta: 7, tipo: 'ATUALIZAR' });
    const liquidado = await novo.liquidar(7); assert.equal(liquidado.estornoCentavos, 2950);
});

test('Checkpoint em memória: restaura estado válido e rejeita adulteração do acumulado, intervalo, eventos e política', () => {
    const f = criarFixtureAtendimento(); const c = f.motor.abrirSessao(f.cliente).sessaoId, t = f.motor.abrirSessao(f.tarologo).sessaoId;
    for (const [ator, sessaoId] of [[f.cliente,c],[f.tarologo,t]]) f.motor.confirmarProntidao(ator,{sessaoId,sequencia:1,pronto:true});
    f.motor.iniciar(f.tarologo,{revisao:f.motor.snapshot().revisao});f.em(5000);
    f.motor.confirmarPresencas([[f.cliente,c],[f.tarologo,t]].map(([ator,sessaoId])=>({ator,comando:{sessaoId,sequencia:2}})));
    const snapshot = f.motor.snapshot();
    const restaurar = checkpoint => criarMotorAtendimento({ consulta:{...f.consulta,status:'EM_ANDAMENTO'},debitoOriginalCentavos:3000,
        checkpoint,agora:()=>f.inicio+10000 });
    assert.equal(restaurar(snapshot).snapshot().tempoFaturavelMs,5000);
    for(const mudar of [s=>{s.tempoFaturavelMs++;},s=>{s.intervaloAberto.inicio--;},s=>{s.eventos.pop();},
        s=>{s.politica.versao='FALSA';},s=>{s.presencas[0].confirmadoEm=f.inicio+999999;}]){
        const s=structuredClone(snapshot);mudar(s);assert.throws(()=>restaurar(s),/inconsistente/);
    }
});

test('MySQL simulado: criação da política participa do rollback do agendamento e recusa registros anteriores ao marco', async () => {
    const a = await ambiente({ registrar: false }); const antes = a.f.ler();
    await assert.rejects(a.f.prisma.$transaction(async tx => {
        await a.servico.registrarNovaEmTransacao(tx, a.f.ler().consulta[0]); throw new Error('REVERTER');
    }, { isolationLevel:'Serializable' }), /REVERTER/);
    assert.deepEqual(a.f.ler(), antes);
    const c = { ...a.f.ler().consulta[0], criadoEm:new Date(a.f.inicio - 30000) };
    await assert.rejects(a.f.prisma.$transaction(tx=>a.servico.registrarNovaEmTransacao(tx,c), {isolationLevel:'Serializable'}), /novos agendamentos/);
    assert.deepEqual(a.f.ler(), antes);
});

test('MySQL simulado: reinício após o limite encerra no prazo original e liquidação não inventa tempo offline', async () => {
    const a = await ambiente(); await a.iniciar(); await a.atender(5000); a.em(900000);
    const novo = a.criar(novaGeracao); await novo.comandar({idConsulta:7,tipo:'ATUALIZAR'});
    const r = await novo.liquidar(7);
    assert.equal(r.tempoFaturavelMs,5000); assert.equal(r.estornoCentavos,2975);
    assert.equal(r.encerradoEm.getTime(),a.f.inicio+65000);
    assert.equal(a.f.ler().consulta[0].status,'FINALIZADO');
});

test('MySQL simulado: P2002 de estorno não é sucesso implícito e leitura final valida o movimento vinculado', async () => {
    const a = await ambiente(); await a.executar('CANCELAR',a.cliente,{revisao:a.revisao()});
    a.f.adulterar(s=>s.movimentoCarteira.push({id:2,idConsulta:99,idUsuario:1,tipo:'ESTORNO_CONSULTA',valorCentavos:1,chaveIdempotencia:'consulta:7:estorno'}));
    const antes=a.f.ler(); await assert.rejects(a.servico.liquidar(7),e=>e.status===409); assert.deepEqual(a.f.ler(),antes);
    const b=await ambiente();await b.executar('CANCELAR',b.cliente,{revisao:b.revisao()});await b.servico.liquidar(7);
    b.f.adulterar(s=>{s.movimentoCarteira[1].idUsuario=2;});const corrompido=b.f.ler();
    await assert.rejects(b.servico.liquidar(7));await assert.rejects(b.executar('CANCELAR',b.cliente,{revisao:0}));
    assert.deepEqual(b.f.ler(),corrompido);
});

test('MySQL simulado: cancelamento e finalização iniciada não produzem duas decisões financeiras', async () => {
    const a=await ambiente();await a.iniciar();await a.atender(5000);const revisao=a.revisao();
    const r=await Promise.allSettled([a.executar('CANCELAR',a.cliente,{revisao}),a.executar('FINALIZAR',a.tarologo,{revisao})]);
    assert.equal(r[0].status,'rejected');assert.equal(r[1].status,'fulfilled');
    assert.equal((await a.servico.liquidar(7)).estornoCentavos,2975);
    assert.equal(a.f.ler().eventoAtendimento.filter(e=>e.tipo==='ENCERRADO').length,1);
});

test('MySQL simulado: fila de recuperação aceita cursor para não bloquear os lotes posteriores',async()=>{
    const a=await ambiente();await a.executar('CANCELAR',a.cliente,{revisao:a.revisao()});
    assert.deepEqual(await a.servico.recuperarPendentes(50,7),[]);
    assert.equal((await a.servico.recuperarPendentes(50,6))[0].ok,true);
    await assert.rejects(a.servico.recuperarPendentes(101),/cursor/);
});

test('MySQL simulado: resposta perdida do corte mantém o mesmo resultado na repetição tardia',async()=>{
    const a=await ambiente();await a.iniciar();await a.atender(5000);const revisao=a.revisao();
    a.f.controle.respostaPerdida=true;
    await assert.rejects(a.executar('FINALIZAR',a.tarologo,{revisao}),e=>e.code==='P1017');
    const corte=a.f.ler().atendimentoConsulta[0];assert.equal(corte.estadoLiquidacao,'PENDENTE');
    a.em(90000);await a.executar('FINALIZAR',a.tarologo,{revisao});
    assert.deepEqual(a.f.ler().atendimentoConsulta[0],corte);
    assert.equal((await a.servico.liquidar(7)).estornoCentavos,2975);
    assert.equal(a.f.ler().movimentoCarteira.length,2);
});
