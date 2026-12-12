'use strict';
// Suíte explícita MySQL REAL. Nunca descoberta por npm test; client já guardado.
const assert = require('node:assert/strict'), jwt = require('jsonwebtoken');
const { randomUUID, createHash } = require('node:crypto'), { fork } = require('node:child_process'), path = require('node:path');
const { criarServicoPersistente: criarMesa } = require('../../src/services/mesa-astral/servico-persistente');
const { criarServicoPersistente: criarFinanceiro } = require('../../src/services/atendimento/servico-persistente');
const { criarOutbox } = require('../../src/services/mesa-astral/outbox');
const { agendar } = require('../../src/services/agendamento.service');
const { violacaoCheck } = require('../../src/db/helpers');
const pausa = ms => new Promise(r => setTimeout(r, ms));
const serializar = v => JSON.stringify(v, (_k, x) => typeof x === 'bigint' ? x.toString() : x);
const hash = v => createHash('sha256').update(serializar(v)).digest('hex');
async function executarCenarios(db, { criarConexao, client, url }) {
    const prefixo = 'mesa332c-' + randomUUID(), emails = [], resultados = [], filhos = new Set(), constraintsNegativas = [];
    const segredo = randomUUID() + randomUUID(); let numero = 0, limpeza = 'NAO_EXECUTADA';
    const marcador = await db.usuario.create({ data: { nome: prefixo, email: 'mesa332c-exclusao@example.test', senha: 'sem-login-sintetico', tipo: 'CLIENTE', ativo: false } });
    emails.push(marcador.email);
    const autenticar = async token => jwt.verify(token, segredo, { algorithms: ['HS256'] });
    const servico = (prisma = db) => criarMesa({ prisma, autenticar });
    async function caso(nome, fn) {
        try { await fn(); resultados.push({ nome, resultado: 'APROVADO' }); }
        catch (e) { resultados.push({ nome, resultado: 'FALHOU', codigo: e.codigo || (/^(P\d{4}|ERR_ASSERTION)$/.test(e.code || '') ? e.code : 'FALHA_TESTE') }); }
    }
    async function fixture() {
        const inicio = Date.now() + 3600000, geracao = randomUUID(); let relogio = inicio - 1000;
        const ce = `${prefixo}-${++numero}-c@example.test`, te = `${prefixo}-${++numero}-t@example.test`; emails.push(ce, te);
        const c = await db.usuario.create({ data: { nome: prefixo, email: ce, senha: 'sem-login-sintetico', tipo: 'CLIENTE', saldoCentavos: 10000 } });
        const t = await db.usuario.create({ data: { nome: prefixo, email: te, senha: 'sem-login-sintetico', tipo: 'TAROLOGO', perfilTarologo: { create: { bio: 'Sintético Mesa', status: 'APROVADO', disponivel: true, valorMinutoCentavos: 300 } } } });
        await db.movimentoCarteira.create({ data: { idUsuario: c.id, tipo: 'CREDITO_DEMO', valorCentavos: 10000, chaveIdempotencia: `${prefixo}:${c.id}:credito` } });
        const ag = await agendar(db, c.id, { idTarologo: t.id, dataHora: new Date(inicio).toISOString(), duracaoMinutos: 10 }, `${prefixo}:${numero}`);
        const id = ag.resposta.consulta.id;
        const financeiro = (prisma = db) => criarFinanceiro({ prisma, habilitado: true, inicioPolitica: new Date(inicio - 86400000), geracaoProcesso: geracao, agora: () => relogio });
        const f = financeiro(); await db.$transaction(async tx => f.registrarNovaEmTransacao(tx, await tx.consulta.findUnique({ where: { id } })), { isolationLevel: 'Serializable' });
        const atorC = { id: c.id, tipo: 'CLIENTE' }, atorT = { id: t.id, tipo: 'TAROLOGO' };
        const cs = (await f.comandar({ idConsulta: id, tipo: 'ABRIR', ator: atorC })).sessaoId;
        const ts = (await f.comandar({ idConsulta: id, tipo: 'ABRIR', ator: atorT })).sessaoId;
        for (const [ator, sessaoId] of [[atorC, cs], [atorT, ts]]) await f.comandar({ idConsulta: id, tipo: 'PRONTO', ator, comando: { sessaoId, sequencia: 1, pronto: true } });
        relogio = inicio; await f.comandar({ idConsulta: id, tipo: 'INICIAR', ator: atorT, comando: { revisao: Number((await db.atendimentoConsulta.findUnique({ where: { idConsulta: id } })).revisao) } });
        const tokenT = jwt.sign(atorT, segredo, { expiresIn: '1h' }), tokenC = jwt.sign(atorC, segredo, { expiresIn: '1h' });
        const ctx = { token: tokenT, salaAutorizada: consulta => consulta === id }, cliente = { token: tokenC };
        const mesa = servico(); let estado = (await mesa.obter(ctx, id)).mesa;
        const comando = (acao, extra = {}) => ({ idConsulta: id, instancia: estado.instancia, revisao: estado.revisao, operacaoId: randomUUID(), acao, ...extra });
        const agir = async (acao, extra) => { const r = await mesa.comandar(ctx, comando(acao, extra)); estado = r.mesa; return r; };
        const distribuir = async () => { await agir('selecionar', { sistema: 'petit-lenormand', metodo: 'linha-tres', edicao: 'svg-inicial' }); await agir('embaralhar'); await agir('distribuir'); };
        return { id, c, t, ctx, cliente, tokenC, tokenT, mesa, comando, agir, distribuir, financeiro, f, atorT, cs, ts,
            get estado() { return estado; }, em(ms) { relogio = inicio + ms; },
            async atender() { relogio = inicio + 5000; await f.comandar({ idConsulta: id, tipo: 'CHECKPOINT_PRESENCAS', confirmacoes: [
                { ator: atorC, comando: { sessaoId: cs, sequencia: 2 } }, { ator: atorT, comando: { sessaoId: ts, sequencia: 2 } }] }); } };
    }
    async function financeiroSnapshot(x) {
        return hash({ c: await db.consulta.findUnique({ where: { id: x.id } }), usuarios: await db.usuario.findMany({ where: { id: { in: [x.c.id, x.t.id] } }, orderBy: { id: 'asc' } }),
            a: await db.atendimentoConsulta.findUnique({ where: { idConsulta: x.id } }), m: await db.movimentoCarteira.findMany({ where: { idConsulta: x.id }, orderBy: { id: 'asc' } }),
            p: await db.presencaAtendimento.findMany({ where: { idConsulta: x.id }, orderBy: { id: 'asc' } }), eventos: await db.eventoAtendimento.findMany({ where: { idConsulta: x.id }, orderBy: { id: 'asc' } }) });
    }
    async function negativo(fn, codigo, rotulo = codigo) {
        const aborto = Symbol('rollback'); let reconhecido = false, observado = null;
        try { await db.$transaction(async tx => { try { await fn(tx); } catch (e) {
            observado = { prisma: e.code || e.errorCode || e.name, mysql: e.meta?.code ? String(e.meta.code) : null };
            reconhecido = e.code === 'P2010' && String(e.meta?.code) === codigo || codigo === '3819' && violacaoCheck(e) || ['1451','1452'].includes(codigo) && e.code === 'P2003' || codigo === '1062' && e.code === 'P2002';
        } throw aborto; }); } catch (e) { if (e !== aborto) throw e; }
        constraintsNegativas.push({ rotulo, esperado: codigo, observado, rejeitadoComoEsperado: reconhecido });
        assert.equal(reconhecido, true, `Constraint MySQL ${rotulo}`);
    }
    function comFalha(alvo, ponto, depoisCommit = false) {
        let falhou = false;
        return new Proxy(alvo, { get(a, k) {
            if (k !== '$transaction') { const v = a[k]; return typeof v === 'function' ? v.bind(a) : v; }
            return async (fn, opts) => {
                const r = await a.$transaction(tx => fn(new Proxy(tx, { get(t, c) {
                    const v = t[c]; if (c !== ponto?.split('.')[0]) return typeof v === 'function' ? v.bind(t) : v;
                    return new Proxy(v, { get(d, m) { const f = d[m]; if (m !== ponto.split('.')[1]) return typeof f === 'function' ? f.bind(d) : f;
                        return async (...args) => { const valor = await f.apply(d, args); if (!falhou) { falhou = true; throw new Error('FALHA_INJETADA'); } return valor; }; } });
                } })), opts);
                if (depoisCommit && !falhou) { falhou = true; throw new Error('RESPOSTA_PERDIDA_APOS_COMMIT'); } return r;
            };
        } });
    }
    function worker(cfg, ponto) {
        const g = require('../../scripts/mesa-mysql-isolado');
        const filho = fork(path.join(__dirname, 'mesa-worker.cjs'), [], { env: g.ambienteLimpo(), stdio: ['ignore','ignore','ignore','ipc'], windowsHide: true }); filhos.add(filho);
        const resultado = new Promise((resolve, reject) => {
            let resolvido = false;
            const prazo = setTimeout(() => reject(new Error('TIMEOUT_WORKER')), 15000);
            filho.on('message', m => { if (m.ponto === ponto) { resolvido = true; clearTimeout(prazo); resolve(m); } else if (m.ponto === 'FALHA') { resolvido = true; clearTimeout(prazo); reject(new Error(m.codigo)); } });
            filho.once('error', () => { clearTimeout(prazo); reject(new Error('FALHA_PROCESSO')); });
            filho.once('exit', () => { filhos.delete(filho); clearTimeout(prazo); if (!resolvido) reject(new Error('WORKER_ENCERROU_SEM_RESULTADO')); });
        });
        filho.send({ ...cfg, client, url, jwtSecret: segredo });
        return { filho, resultado, async matar() { if (filho.exitCode === null) { const saiu = new Promise(r => filho.once('exit', r)); filho.kill('SIGKILL'); await saiu; } } };
    }
    try {
        await caso('Criação, seleção, permutação criptográfica e distribuição vinculadas à consulta real', async () => {
            const x = await fixture(), antes = await financeiroSnapshot(x);
            for (const extra of [{ sistema: 'tarot', metodo: 'linha-tres' }, { sistema: 'petit-lenormand', metodo: 'cruz-celta' }, { sistema: 'petit-lenormand', metodo: 'linha-tres', edicao: 'inexistente' }])
                await assert.rejects(x.agir('selecionar', extra), { codigo: 'SISTEMA_INVALIDO' });
            await x.distribuir();
            assert.equal(x.estado.edicao, 'svg-inicial');
            const ordem = await db.cartaTiragemAstral.findMany({ where: { idTiragem: x.estado.tiragemId }, orderBy: { ordem: 'asc' } });
            const pos = await db.posicaoMesaAstral.findMany({ where: { idTiragem: x.estado.tiragemId }, orderBy: { posicao: 'asc' } });
            assert.equal(new Set(ordem.map(c => c.cartaId)).size, 36); assert.equal(new Set(pos.map(p => p.cartaId)).size, 3);
            assert.deepEqual(pos.map(p => p.cartaId), ordem.slice(0, 3).map(c => c.cartaId));
            assert.ok(x.estado.cartas.every(c => c.carta === undefined));
            await x.agir('revelar', { posicao: 1 }); const dto = (await x.mesa.obter(x.cliente, x.id)).mesa;
            assert.equal(dto.cartas.filter(c => c.carta).length, 1); assert.equal(dto.cartas[1].carta.id, pos[1].cartaId);
            assert.equal(await financeiroSnapshot(x), antes);
            await assert.rejects(x.agir('selecionar', { sistema: 'tarot', metodo: 'cruz-celta' }));
        });
        await caso('Idempotência durável, colisão de UUID, revisões e resposta perdida após commit MySQL', async () => {
            const x = await fixture(); await x.distribuir(); const cmd = x.comando('revelar', { posicao: 0 });
            await assert.rejects(servico(comFalha(db, null, true)).comandar(x.ctx, cmd), /RESPOSTA_PERDIDA/);
            const recuperado = await servico().comandar(x.ctx, cmd); assert.equal(recuperado.alterou, false);
            assert.equal(await db.operacaoMesaAstral.count({ where: { idConsulta: x.id } }), 4);
            await assert.rejects(x.mesa.comandar(x.ctx, { ...cmd, posicao: 2 }), { codigo: 'OPERACAO_REUTILIZADA' });
            await assert.rejects(x.mesa.comandar(x.ctx, { ...cmd, operacaoId: randomUUID() }), { codigo: 'REVISAO_DESATUALIZADA' });
        });
        await caso('Concorrência MySQL real: conexões independentes, bloqueio observado e revisão disputada', async () => {
            const x = await fixture(); await x.distribuir(); const a = await criarConexao(), b = await criarConexao();
            try {
                const [ca] = await a.$queryRaw`SELECT CONNECTION_ID() AS id`, [cb] = await b.$queryRaw`SELECT CONNECTION_ID() AS id`; assert.notEqual(ca.id, cb.id);
                let liberar, adquirido; const pronto = new Promise(r => { adquirido = r; }), liberado = new Promise(r => { liberar = r; });
                const lock = a.$transaction(async tx => { await tx.$queryRaw`SELECT id FROM Consulta WHERE id=${x.id} FOR UPDATE`; adquirido(); await liberado; }, { timeout: 5000 });
                await pronto; let terminou = false; const pendente = servico(b).comandar(x.ctx, x.comando('revelar', { posicao: 0 })).finally(() => { terminou = true; });
                await pausa(180); assert.equal(terminou, false, 'Comando deve aguardar o bloqueio real'); liberar(); await lock; await pendente;
                const atual = (await x.mesa.obter(x.ctx, x.id)).mesa;
                const cmds = [1, 2].map(posicao => ({ ...x.comando('revelar', { posicao }), revisao: atual.revisao }));
                const rs = await Promise.allSettled([servico(a).comandar(x.ctx, cmds[0]), servico(b).comandar(x.ctx, cmds[1])]);
                assert.equal(rs.filter(r => r.status === 'fulfilled').length, 1); assert.equal(rs.find(r => r.status === 'rejected').reason.codigo, 'REVISAO_DESATUALIZADA');
            } finally { await a.$disconnect(); await b.$disconnect(); }
        });
        await caso('Rollback MySQL real após posição, revisão e operação: nenhum estado/outbox parcial', async () => {
            const x = await fixture(); await x.distribuir();
            for (const ponto of ['posicaoMesaAstral.update', 'mesaAstral.updateMany', 'operacaoMesaAstral.create']) {
                const antes = (await x.mesa.obter(x.ctx, x.id)).mesa;
                await assert.rejects(servico(comFalha(db, ponto)).comandar(x.ctx, x.comando('revelar', { posicao: 0 })));
                assert.deepEqual((await x.mesa.obter(x.ctx, x.id)).mesa, antes); assert.equal(await db.operacaoMesaAstral.count({ where: { idConsulta: x.id } }), 3);
            }
        });
        await caso('CHECKs, unique e FKs efetivos no MySQL 8.4, sem commits dos testes negativos', async () => {
            const x = await fixture(); await x.distribuir(); const id = x.estado.tiragemId;
            const cartas = await db.cartaTiragemAstral.findMany({ where: { idTiragem: id }, orderBy: { ordem: 'asc' } });
            await negativo(tx => tx.$executeRaw`UPDATE MesaAstral SET revisao=-1 WHERE idConsulta=${x.id}`, '3819');
            await negativo(tx => tx.$executeRaw`UPDATE OperacaoMesaAstral SET revisao=0 WHERE idConsulta=${x.id} AND revisao=1`, '3819');
            await negativo(tx => tx.$executeRaw`UPDATE CartaTiragemAstral SET ordem=-1 WHERE idTiragem=${id} AND ordem=1`, '3819');
            await negativo(tx => tx.$executeRaw`UPDATE PosicaoMesaAstral SET posicao=-1 WHERE idTiragem=${id} AND posicao=1`, '3819');
            await negativo(tx => tx.$executeRaw`UPDATE TiragemAstral SET catalogoVersao=0 WHERE id=${id}`, '3819');
            await negativo(tx => tx.$executeRaw`UPDATE TiragemAstral SET abertaParaConsulta=NULL WHERE id=${id}`, '3819');
            // Usar cartas não distribuídas para isolar UNIQUE. Alterar uma carta
            // já posicionada é barrado antes pela FK RESTRICT, corretamente.
            await negativo(tx => tx.$executeRaw`UPDATE CartaTiragemAstral SET cartaId=${cartas[3].cartaId} WHERE idTiragem=${id} AND ordem=4`, '1062', 'CartaTiragem_identidade_unica');
            await negativo(tx => tx.$executeRaw`UPDATE CartaTiragemAstral SET cartaId='nova-identidade' WHERE idTiragem=${id} AND ordem=1`, '1451', 'CartaTiragem_em_uso_RESTRICT');
            await negativo(tx => tx.$executeRaw`UPDATE PosicaoMesaAstral SET cartaId=${cartas[0].cartaId} WHERE idTiragem=${id} AND posicao=1`, '1062');
            await negativo(tx => tx.$executeRaw`UPDATE PosicaoMesaAstral SET cartaId='carta-inexistente' WHERE idTiragem=${id} AND posicao=1`, '1452');
            const ops = await db.operacaoMesaAstral.findMany({ where: { idConsulta: x.id }, orderBy: { revisao: 'asc' } });
            await negativo(tx => tx.$executeRaw`UPDATE OperacaoMesaAstral SET operacaoId=${ops[0].operacaoId} WHERE id=${ops[1].id}`, '1062', 'Operacao_UUID_unico');
            await negativo(tx => tx.$executeRaw`UPDATE OperacaoMesaAstral SET revisao=1 WHERE id=${ops[1].id}`, '1062', 'Operacao_revisao_unica');
            const anterior = await db.tiragemAstral.findUnique({ where: { id } });
            await negativo(tx => tx.tiragemAstral.create({ data: { ...anterior, id: randomUUID() } }), '1062', 'Uma_tiragem_aberta_por_consulta');
        });
        await caso('Permissões reais: JWT, cliente, terceiro, conta revogada e sala ausente', async () => {
            const x = await fixture(), y = await fixture(); await x.distribuir();
            for (const ctx of [x.cliente, y.cliente, y.ctx, { token: 'invalido' }, { token: x.tokenT, salaAutorizada: () => false }]) await assert.rejects(x.mesa.comandar(ctx, x.comando('revelar', { posicao: 0 })));
            await assert.rejects(x.mesa.obter(y.cliente, x.id)); await assert.rejects(x.mesa.historico(y.ctx, x.id));
            await db.usuario.update({ where: { id: x.t.id }, data: { ativo: false } }); await assert.rejects(x.mesa.obter(x.ctx, x.id));
            await db.usuario.update({ where: { id: x.t.id }, data: { ativo: true } });
        });
        await caso('Outbox real: somente commits, reprocessamento, duplicação segura e ordem de revisões', async () => {
            const x = await fixture(); await x.distribuir(); const enviados = [];
            // Drenar outros fixtures primeiro; publicação continua sem expor conteúdo nos relatórios.
            await criarOutbox({ prisma: db, publicar: async () => {} }).processar({ limite: 1000 });
            const antes = x.estado;
            await x.agir('revelar', { posicao: 0 });
            const publicar = async (_s, _e, m) => { if (m.idConsulta === x.id) enviados.push(m); };
            await assert.rejects(criarOutbox({ prisma: comFalha(db, 'operacaoMesaAstral.updateMany'), publicar }).processar());
            await criarOutbox({ prisma: db, publicar }).processar();
            assert.equal(enviados.length, 2); assert.equal(enviados[0].eventoId, enviados[1].eventoId); assert.equal(enviados[0].cartas.filter(c => c.carta).length, 1);
            const { aceitarMesa } = await import('../../public/js/celestial/mesa-astral.mjs'); let atual = antes; let aplicados = 0;
            for (const e of enviados) if (aceitarMesa(atual, e, x.id)) { atual = e; aplicados++; } assert.equal(aplicados, 1);
        });
        await caso('Processos reais interrompidos: rollback antes do commit, recuperação após commit e outbox pendente', async () => {
            const x = await fixture(); await x.distribuir(); await criarOutbox({ prisma: db, publicar: async () => {} }).processar({ limite: 1000 });
            const antes = (await x.mesa.obter(x.ctx, x.id)).mesa, cmd = x.comando('revelar', { posicao: 1 });
            const a = worker({ modo: 'antes-commit', comando: cmd, token: x.tokenT }, 'TRANSACAO_ABERTA'); await a.resultado; await a.matar();
            assert.deepEqual((await x.mesa.obter(x.ctx, x.id)).mesa, antes);
            const b = worker({ modo: 'apos-commit', comando: cmd, token: x.tokenT }, 'COMMIT_SEM_ACK'); await b.resultado; await b.matar();
            assert.equal((await servico().comandar(x.ctx, cmd)).alterou, false);
            const c = worker({ modo: 'apos-publicar' }, 'PUBLICADO_SEM_MARCA'); const emitido = await c.resultado; await c.matar();
            const d = worker({ modo: 'recuperar', idConsulta: x.id, token: x.tokenC }, 'RECUPERADO'); const recuperado = await d.resultado;
            assert.equal(recuperado.mesa.cartas.filter(c => c.carta).length, 1); assert.equal(recuperado.eventos[0].eventoId, emitido.evento.eventoId);
            assert.ok(recuperado.eventos.every(e => e.cartas.every(c => c.revelada || !c.carta)));
        });
        await caso('Socket.IO com MySQL real: duas sessões, outbox duplicado, projeção segura e reconexão', async () => {
            const { Server } = require('socket.io'), { createServer } = require('node:http');
            const { registrarMesaPersistente } = require('../../src/services/mesa-astral/socket-persistente');
            const { conectarSocket } = require('../fixtures/socket-realtime.cjs');
            const x = await fixture(), mesa = servico();
            await criarOutbox({ prisma: db, publicar: async () => {} }).processar({ limite: 1000 });
            const http = createServer(), io = new Server(http);
            io.use(async (s, next) => { try { await autenticar(s.handshake.auth?.token); s.token = s.handshake.auth.token; next(); } catch { next(new Error('JWT recusado')); } });
            io.on('connection', s => {
                registrarMesaPersistente(s, { servico: mesa, exigirPronto: () => {} });
                s.on('entrar_sala', async (id, ack) => { try { const r = await mesa.obter({ token: s.token }, id); if (!r.mesa || r.mesa.somenteLeitura) throw new Error('Sala indisponível'); await s.join(`consulta_${id}`); ack({ ok: true }); } catch { ack({ ok: false }); } });
            });
            await new Promise(r => http.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${http.address().port}`;
            const sockets = []; let estado = x.estado;
            try {
                await assert.rejects(conectarSocket(base, 'invalido'));
                const cliente = await conectarSocket(base, x.tokenC), prof = await conectarSocket(base, x.tokenT); sockets.push(cliente, prof);
                for (const s of sockets) assert.equal((await s.emitir('entrar_sala', x.id)).ok, true);
                for (const [acao, extra] of [['selecionar',{ sistema:'petit-lenormand',metodo:'linha-tres' }],['embaralhar',{}],['distribuir',{}],['revelar',{posicao:1}]]) {
                    await pausa(110); const r = await prof.emitir('mesa_comando', { idConsulta:x.id,instancia:estado.instancia,revisao:estado.revisao,operacaoId:randomUUID(),acao,...extra });
                    assert.equal(r.ok,true); estado=r.mesa;
                }
                assert.equal(cliente.recebidos.some(e=>e.nome==='mesa_atualizada'),false,'Sem broadcast inline no comando');
                const publicar = (sala, nome, payload) => { io.to(sala).emit(nome,payload); };
                await assert.rejects(criarOutbox({ prisma:comFalha(db,'operacaoMesaAstral.updateMany'),publicar }).processar());
                await criarOutbox({prisma:db,publicar}).processar();
                assert.deepEqual(await cliente.esperar('mesa_atualizada',m=>m.revisao===4),estado);
                const eventos=cliente.recebidos.filter(e=>e.nome==='mesa_atualizada').map(e=>e.dados);
                assert.deepEqual(eventos.map(e=>e.revisao),[1,1,2,3,4]);
                assert.ok(eventos.every(e=>!('ordem' in e)&&e.cartas.every(c=>c.revelada||!c.carta)));
                const {aceitarMesa}=await import('../../public/js/celestial/mesa-astral.mjs');let atual=x.estado,aceitos=0;
                for(const e of eventos)if(aceitarMesa(atual,e,x.id)){atual=e;aceitos++;}assert.equal(aceitos,4);
                cliente.fechar();const reconectado=await conectarSocket(base,x.tokenC);sockets.push(reconectado);
                await reconectado.emitir('entrar_sala',x.id);assert.deepEqual((await reconectado.emitir('mesa_obter',{idConsulta:x.id})).mesa,estado);
            } finally {for(const s of sockets)s.fechar();await new Promise(r=>io.close(r));}
        });
        await caso('Encerramento protegido real: rollback conjunto, corte de 5s, estorno único e histórico somente leitura', async () => {
            const x = await fixture(); await x.distribuir(); await x.agir('revelar', { posicao: 2 }); await x.atender();
            const comHook = alvo => new Proxy(alvo, { get(a, k) { if (k !== '$transaction') { const v = a[k]; return typeof v === 'function' ? v.bind(a) : v; }
                return (fn, opts) => a.$transaction(async tx => { const r = await fn(tx); const st = await tx.atendimentoConsulta.findUnique({ where: { idConsulta: x.id } });
                    if (st.estado === 'ENCERRADO') await x.mesa.registrarEncerramentoEmTransacao(tx, x.id); return r; }, opts); } });
            const revisao = Number((await db.atendimentoConsulta.findUnique({ where: { idConsulta: x.id } })).revisao);
            await assert.rejects(x.financeiro(comHook(comFalha(db, 'operacaoMesaAstral.create'))).comandar({ idConsulta: x.id, tipo: 'FINALIZAR', ator: x.atorT, comando: { revisao } }));
            assert.equal((await db.atendimentoConsulta.findUnique({ where: { idConsulta: x.id } })).estado, 'EM_ATENDIMENTO');
            await x.financeiro(comHook(db)).comandar({ idConsulta: x.id, tipo: 'FINALIZAR', ator: x.atorT, comando: { revisao } });
            await assert.rejects(x.agir('revelar', { posicao: 0 }), { codigo: 'CONSULTA_INATIVA' });
            const liquidacao = await x.f.liquidar(x.id); assert.equal(liquidacao.tempoFaturavelMs, 5000); assert.equal(liquidacao.estornoCentavos, 2975);
            await x.f.liquidar(x.id); assert.equal(await db.movimentoCarteira.count({ where: { idConsulta: x.id, tipo: 'ESTORNO_CONSULTA' } }), 1);
            assert.equal((await db.usuario.findUnique({ where: { id: x.c.id } })).saldoCentavos, 9975);
            const h = await x.mesa.historico(x.cliente, x.id); assert.equal(h.tiragens[0].fase, 'ENCERRADA'); assert.equal(h.tiragens[0].cartas.filter(c => c.carta).length, 1);
        });
    } finally {
        for (const filho of filhos) if (filho.exitCode === null) filho.kill('SIGKILL');
        try {
            await db.$transaction(async tx => {
                const users = await tx.usuario.findMany({ where: { email: { in: emails } } });
                assert.ok(users.every(u => u.nome === prefixo && (u.email === marcador.email ? u.id === marcador.id : u.email.startsWith(prefixo + '-')))); const ids = users.map(u => u.id);
                const cs = await tx.consulta.findMany({ where: { OR: [{ idCliente: { in: ids } }, { idTarologo: { in: ids } }] } });
                assert.ok(cs.every(c => ids.includes(c.idCliente) && ids.includes(c.idTarologo))); const cids = cs.map(c => c.id);
                assert.equal(await tx.mensagem.count({ where: { idConsulta: { in: cids } } }), 0); assert.equal(await tx.avaliacao.count({ where: { idConsulta: { in: cids } } }), 0);
                const ops = await tx.operacaoIdempotente.findMany({ where: { idUsuario: { in: ids } } }); assert.ok(ops.every(o => cids.includes(o.idConsulta) && o.escopo === 'AGENDAR_V1'));
                const mov = await tx.movimentoCarteira.findMany({ where: { idUsuario: { in: ids } } }); assert.ok(mov.every(m => m.idConsulta === null ? m.chaveIdempotencia === `${prefixo}:${m.idUsuario}:credito` : cids.includes(m.idConsulta) && [`consulta:${m.idConsulta}:debito`,`consulta:${m.idConsulta}:estorno`].includes(m.chaveIdempotencia)));
                const mesas = await tx.mesaAstral.findMany({ where: { idConsulta: { in: cids } } }); assert.ok(mesas.every(m => cids.includes(m.idConsulta)));
                const tiragens = await tx.tiragemAstral.findMany({ where: { idConsulta: { in: cids } } }), tids = tiragens.map(t => t.id);
                await tx.mesaAstral.updateMany({ where: { idConsulta: { in: cids } }, data: { tiragemAtualId: null } });
                await tx.posicaoMesaAstral.deleteMany({ where: { idTiragem: { in: tids } } }); await tx.cartaTiragemAstral.deleteMany({ where: { idTiragem: { in: tids } } });
                await tx.operacaoMesaAstral.deleteMany({ where: { idConsulta: { in: cids } } }); await tx.tiragemAstral.deleteMany({ where: { id: { in: tids } } }); await tx.mesaAstral.deleteMany({ where: { idConsulta: { in: cids } } });
                for (const nome of ['eventoAtendimento','intervaloAtendimento','presencaAtendimento','atendimentoConsulta']) await tx[nome].deleteMany({ where: { idConsulta: { in: cids } } });
                await tx.operacaoIdempotente.deleteMany({ where: { idUsuario: { in: ids } } }); await tx.movimentoCarteira.deleteMany({ where: { idUsuario: { in: ids } } });
                await tx.consulta.deleteMany({ where: { id: { in: cids } } }); await tx.perfilTarologo.deleteMany({ where: { usuarioId: { in: ids } } }); await tx.usuario.deleteMany({ where: { id: { in: ids } } });
            }, { isolationLevel: 'Serializable', timeout: 25000 });
            assert.equal(await db.usuario.count({ where: { email: { in: emails } } }), 0); limpeza = 'CONFIRMADA';
        } catch { limpeza = 'PENDENTE_REVISAO'; }
    }
    return { realMySQL: true, resultados, constraintsNegativas, aprovados: resultados.filter(r => r.resultado === 'APROVADO').length, falhos: resultados.filter(r => r.resultado !== 'APROVADO').length, limpeza,
        interrupcaoProcessoReal: resultados.find(r => r.nome.startsWith('Processos reais'))?.resultado === 'APROVADO', concorrencia: 'Conexões MySQL independentes e bloqueio de linha observado',
        limites: ['Exceções e perda de resposta injetadas sobre transações reais; não foi interrompido o serviço MySQL.', 'Demonstração visual em memória é separada desta suíte de persistência.'] };
}
module.exports = { executarCenarios };
