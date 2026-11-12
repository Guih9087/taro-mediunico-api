'use strict';
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

async function executarFluxos({ db, api, emRollback, limpar, comCommit, somenteCommit = false }) {
    const prefixo = 'e27-' + randomUUID(), emails = [], resultados = [];
    let sequencia = 0;
    let diagnosticoSql;
    const senha = 'Senha-Sintetica-2.7-!';
    const email = async (papel, tx) => {
        const e = `${prefixo}-${++sequencia}-${papel}@example.test`;
        assert.equal(await tx.usuario.count({ where: { email: e } }), 0);
        emails.push(e); return e;
    };
    async function caso(nome, fn, rollback = true) {
        diagnosticoSql = undefined;
        try {
            if (rollback) await emRollback(fn); else await fn(db);
            if (rollback) assert.equal(await db.usuario.count({ where: { email: { in: emails } } }), 0);
            resultados.push({ nome, resultado: 'APROVADO', realMySQL: true, rollback,
                ...(diagnosticoSql ? { constraintRejeitou: diagnosticoSql.constraint } : {}) });
        } catch (e) {
            resultados.push({ nome, resultado: 'FALHOU', realMySQL: true, rollback,
                codigo: /^(P\d{4}|ERR_ASSERTION)$/.test(e.code || '') ? e.code : 'ERRO_TESTE',
                ...(typeof e.actual === 'number' && typeof e.expected === 'number' ? { obtido: e.actual, esperado: e.expected } : {}),
                ...(diagnosticoSql ? { diagnosticoSql } : {}) });
        }
    }
    async function par(tx, saldo = 10000) {
        const cliente = await tx.usuario.create({ data: { nome: prefixo, email: await email('cliente', tx), senha: 'hash-sintetico-nao-utilizado', tipo: 'CLIENTE', saldoCentavos: saldo } });
        const tarologo = await tx.usuario.create({ data: { nome: prefixo, email: await email('tarologo', tx), senha: 'hash-sintetico-nao-utilizado', tipo: 'TAROLOGO',
            perfilTarologo: { create: { bio: 'Integracao sintetica', especialidade: 'Teste', status: 'APROVADO', disponivel: true,
                valorConsultaCentavos: 99999, valorMinutoCentavos: 100 } } } });
        await tx.movimentoCarteira.create({ data: { idUsuario: cliente.id, tipo: 'CREDITO_DEMO', valorCentavos: saldo,
            chaveIdempotencia: `${prefixo}:${cliente.id}:credito` } });
        return { cliente, tarologo };
    }
    const pedido = (p, horas = 0) => ({ idTarologo: p.tarologo.id, duracaoMinutos: 10,
        dataHora: new Date(Date.now() + 7 * 86400000 + horas * 3600000).toISOString() });
    const token = usuario => require('jsonwebtoken').sign({ id: usuario.id, email: usuario.email, tipo: usuario.tipo }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
    const post = (p, body, chave) => api('/consultas', 'POST', body, token(p.cliente), chave);
    const { agendar } = require('../../src/services/agendamento.service');

    if (!comCommit && !somenteCommit) {
    await caso('HTTP real: cadastro, login, autorizacao e persistencia de perfil', async tx => {
        const ce = await email('cadastro', tx), te = await email('cadastro-taro', tx);
        let r = await api('/clientes', 'POST', { nome: prefixo, email: ce, senha });
        assert.equal(r.status, 201); assert.equal(r.dados.cliente.senha, undefined);
        const cliente = await tx.usuario.findUnique({ where: { email: ce } });
        assert.ok(require('bcryptjs').compareSync(senha, cliente.senha));
        r = await api('/auth/login', 'POST', { email: ce, senha });
        assert.equal(r.status, 200); const acesso = r.dados.token;
        assert.equal((await api('/clientes/saldo', 'GET', undefined, acesso)).status, 200);
        assert.equal((await api('/clientes/saldo')).status, 401);
        assert.equal((await api('/admin/dashboard', 'GET', undefined, acesso)).status, 403);
        assert.equal((await api('/auth/login', 'POST', { email: ce, senha: 'Incorreta' })).status, 401);
        assert.equal((await api('/clientes', 'POST', { nome: prefixo, email: ce, senha })).status, 409);
        r = await api('/tarologos', 'POST', { nome: prefixo, email: te, senha, bio: 'Sintetico', valorConsulta: 90, valorMinuto: 2.5 });
        assert.equal(r.status, 201);
        const t = await tx.usuario.findUnique({ where: { email: te }, include: { perfilTarologo: true } });
        assert.equal(t.perfilTarologo.valorMinutoCentavos, 250);
        assert.equal(t.perfilTarologo.status, 'PENDENTE');
        await tx.perfilTarologo.update({ where: { usuarioId: t.id }, data: { status: 'APROVADO' } });
        const perfil = await api('/tarologos/' + t.id);
        assert.equal(perfil.status, 200); assert.equal(perfil.dados.valorMinuto, 2.5);
        assert.equal(perfil.dados.email, undefined); assert.equal(perfil.dados.senha, undefined);
    });

    await caso('HTTP real: agendamento, tarifa aplicada, debito, replay e estorno unico', async tx => {
        const p = await par(tx), body = pedido(p), chave = prefixo + ':replay';
        const primeira = await post(p, body, chave); assert.equal(primeira.status, 201);
        assert.equal(primeira.dados.consulta.valorTotal, 10);
        const id = primeira.dados.consulta.id;
        assert.equal((await tx.usuario.findUnique({ where: { id: p.cliente.id } })).saldoCentavos, 9000);
        assert.equal((await tx.consulta.findUnique({ where: { id } })).valorMinutoCentavosAplicado, 100);
        assert.equal((await tx.movimentoCarteira.findFirst({ where: { idConsulta: id, tipo: 'DEBITO_CONSULTA' } })).valorCentavos, -1000);
        await tx.perfilTarologo.update({ where: { usuarioId: p.tarologo.id }, data: { valorMinutoCentavos: 200 } });
        assert.deepEqual(await post(p, body, chave), primeira);
        assert.equal((await post(p, { ...body, duracaoMinutos: 20 }, chave)).status, 409);
        const acesso = token(p.cliente);
        assert.equal((await api(`/consultas/${id}/status`, 'PATCH', { status: 'CANCELADO' }, acesso)).status, 200);
        assert.equal((await api(`/consultas/${id}/status`, 'PATCH', { status: 'CANCELADO' }, acesso)).status, 409);
        assert.equal(await tx.movimentoCarteira.count({ where: { idConsulta: id, tipo: 'ESTORNO_CONSULTA' } }), 1);
        assert.equal((await tx.usuario.findUnique({ where: { id: p.cliente.id } })).saldoCentavos, 10000);
        const minhas = await api('/consultas/minhas', 'GET', undefined, acesso);
        assert.equal(minhas.dados.length, 1);
    });

    await caso('HTTP real: saldo insuficiente nao deixa consulta, debito ou reserva', async tx => {
        const p = await par(tx, 500);
        assert.equal((await post(p, pedido(p), prefixo + ':sem-saldo')).status, 400);
        assert.equal(await tx.consulta.count({ where: { idCliente: p.cliente.id } }), 0);
        assert.equal(await tx.movimentoCarteira.count({ where: { idUsuario: p.cliente.id, tipo: 'DEBITO_CONSULTA' } }), 0);
        assert.equal((await tx.usuario.findUnique({ where: { id: p.cliente.id } })).saldoCentavos, 500);
    });

    const violacoes = [
        ['saldo negativo', (tx, p) => tx.usuario.update({ where: { id: p.cliente.id }, data: { saldoCentavos: -1 } })],
        ['tarifa consulta negativa', (tx, p) => tx.perfilTarologo.update({ where: { usuarioId: p.tarologo.id }, data: { valorConsultaCentavos: -1 } })],
        ['tarifa minuto negativa', (tx, p) => tx.perfilTarologo.update({ where: { usuarioId: p.tarologo.id }, data: { valorMinutoCentavos: -1 } })],
        ['consulta valor zero', (tx, _p, c) => tx.consulta.update({ where: { id: c.id }, data: { valorCentavos: 0 } })],
        ['duracao invalida', (tx, _p, c) => tx.consulta.update({ where: { id: c.id }, data: { duracaoMinutos: 9, fimPrevisto: new Date(c.dataHora.getTime() + 9 * 60000), valorCentavos: 900 } })],
        ['fim anterior ao inicio', (tx, _p, c) => tx.consulta.update({ where: { id: c.id }, data: { fimPrevisto: c.dataHora } })],
        ['intervalo inexato', (tx, _p, c) => tx.consulta.update({ where: { id: c.id }, data: { fimPrevisto: new Date(c.fimPrevisto.getTime() + 1000) } })],
        ['tarifa aplicada negativa', (tx, _p, c) => tx.consulta.update({ where: { id: c.id }, data: { valorMinutoCentavosAplicado: -1 } })],
        ['calculo divergente', (tx, _p, c) => tx.consulta.update({ where: { id: c.id }, data: { valorCentavos: 1001 } })],
        ['movimento zero', (tx, p) => tx.movimentoCarteira.create({ data: { idUsuario: p.cliente.id, tipo: 'CREDITO_DEMO', valorCentavos: 0, chaveIdempotencia: prefixo + ':zero' } })],
        ['magnitude financeira INT_MIN', (tx, p, c) => tx.movimentoCarteira.create({ data: { idUsuario: p.cliente.id, idConsulta: c.id,
            tipo: 'DEBITO_CONSULTA', valorCentavos: -2147483648, chaveIdempotencia: prefixo + ':int-min' } })],
        ['credito negativo', (tx, p) => tx.movimentoCarteira.create({ data: { idUsuario: p.cliente.id, tipo: 'CREDITO_DEMO', valorCentavos: -1, chaveIdempotencia: prefixo + ':negativo' } })],
        ['chave vazia', (tx, p) => tx.movimentoCarteira.create({ data: { idUsuario: p.cliente.id, tipo: 'CREDITO_DEMO', valorCentavos: 1, chaveIdempotencia: '   ' } })],
        ['nota fora do intervalo', (tx, p, c) => tx.avaliacao.create({ data: { idConsulta: c.id, idCliente: p.cliente.id, idTarologo: p.tarologo.id, nota: 6, comentario: 'Sintetico' } })],
        ['operacao concluida sem resposta', (tx, p) => tx.operacaoIdempotente.create({ data: { idUsuario: p.cliente.id, escopo: 'TESTE_E27', chaveHash: 'a'.repeat(64), payloadHash: 'b'.repeat(64), estado: 'CONCLUIDA' } })]
    ];
    for (const [nome, executar] of violacoes) await caso('CHECK real: ' + nome, async tx => {
        const p = await par(tx);
        const inicio = new Date(Date.now() + 7 * 86400000);
        const c = await tx.consulta.create({ data: { idCliente: p.cliente.id, idTarologo: p.tarologo.id, dataHora: inicio,
            fimPrevisto: new Date(inicio.getTime() + 600000), duracaoMinutos: 10, valorCentavos: 1000, valorMinutoCentavosAplicado: 100 } });
        await assert.rejects(executar(tx, p, c), e => {
            diagnosticoSql = { classe: /^PrismaClient\w+Error$/.test(e.name) ? e.name : 'ERRO_SQL',
                codigo: /^P\d{4}$/.test(e.code || '') ? e.code : null,
                mysql3819: /\b3819\b/.test(e.message || ''), codigoNativo: /\b(?:code|number):\s*3819\b/.test(e.message || ''),
                versao6193: e.clientVersion === '6.19.3', constraint: (e.message || '').match(/[A-Za-z][A-Za-z0-9_]*_chk/)?.[0] || null };
            return require('../../src/db/helpers').violacaoCheck(e) && require('../../src/db/helpers').excecaoBanco(e).status === 409;
        });
    });

    await caso('HTTP real: tarifa acima do limite retorna 400 antes de persistir', async tx => {
        const te = await email('check-http', tx);
        const r = await api('/tarologos', 'POST', { nome: prefixo, email: te, senha, valorConsulta: 100001, valorMinuto: 1 });
        assert.equal(r.status, 400);
        assert.equal(await tx.usuario.count({ where: { email: te } }), 0);
    });

    await caso('Unique e FK reais: email, chave de movimento, vinculos e ausencia de orfaos', async tx => {
        const p = await par(tx);
        await assert.rejects(tx.usuario.create({ data: { nome: prefixo, email: p.cliente.email, senha: 'hash-teste', tipo: 'CLIENTE' } }), e => e.code === 'P2002');
        await assert.rejects(tx.movimentoCarteira.create({ data: { idUsuario: p.cliente.id, tipo: 'CREDITO_DEMO', valorCentavos: 1,
            chaveIdempotencia: `${prefixo}:${p.cliente.id}:credito` } }), e => e.code === 'P2002');
        // Confirmar ausencia antes de tentar uma FK invalida, sem vincular dados preexistentes.
        let ausente = -1;
        while (await tx.usuario.count({ where: { id: ausente } })) {
            ausente--; assert.ok(ausente > -100, 'Nao foi encontrado ID ausente para o teste');
        }
        await assert.rejects(tx.perfilTarologo.create({ data: { usuarioId: ausente, bio: 'Sintetico' } }), e => e.code === 'P2003');
    });

    await caso('Rollback real: falha depois de gravacoes reverte usuarios, perfil, consulta e carteira', async () => {
        const falha = new Error('ROLLBACK_PROPOSITAL_E27');
        await assert.rejects(emRollback(async tx => {
            const p = await par(tx);
            await agendar({ $transaction: fn => fn(tx) }, p.cliente.id, pedido(p), prefixo + ':rollback');
            throw falha;
        }), e => e === falha);
        assert.equal(await db.usuario.count({ where: { email: { in: emails } } }), 0);
    }, false);

    }
    if (!comCommit) {
        for (const nome of ['concorrencia mesma chave', 'concorrencia saldo/agenda', 'cancelamentos concorrentes', 'rollback da transacao do servico', 'resposta de commit perdida']) {
            resultados.push({ nome, resultado: 'BLOQUEADO', motivo: 'Conta API sem DELETE; falta credencial protegida para limpeza de dados confirmados.' });
        }
    } else {
        try {
            await caso('HTTP concorrente real: mesma chave produz uma consulta e um debito', async tx => {
                const p = await par(tx), body = pedido(p), chave = prefixo + ':concorrente';
                const r = await Promise.all([post(p, body, chave), post(p, body, chave)]);
                assert.equal(r[0].status, 201); assert.deepEqual(r[0], r[1]);
                assert.equal(await tx.consulta.count({ where: { idCliente: p.cliente.id } }), 1);
                assert.equal(await tx.movimentoCarteira.count({ where: { idUsuario: p.cliente.id, tipo: 'DEBITO_CONSULTA' } }), 1);
            }, false);
            await caso('HTTP concorrente real: saldo limitado e agenda sem cobranca dupla', async tx => {
                const p = await par(tx, 1000), body = pedido(p);
                const r = await Promise.all([post(p, body, prefixo + ':a'), post(p, body, prefixo + ':b')]);
                assert.equal(r.filter(r => r.status === 201).length, 1);
                assert.ok(r.some(r => [400, 409].includes(r.status)));
                assert.equal((await tx.usuario.findUnique({ where: { id: p.cliente.id } })).saldoCentavos, 0);
            }, false);
            await caso('HTTP concorrente real: dois cancelamentos estornam uma unica vez', async tx => {
                const p = await par(tx), r = await post(p, pedido(p), prefixo + ':cancelar'); assert.equal(r.status, 201);
                const id = r.dados.consulta.id;
                const respostas = await Promise.all([1, 2].map(() => api(`/consultas/${id}/status`, 'PATCH', { status: 'CANCELADO' }, token(p.cliente))));
                assert.equal(respostas.filter(r => r.status === 200).length, 1);
                assert.equal(await tx.movimentoCarteira.count({ where: { idConsulta: id, tipo: 'ESTORNO_CONSULTA' } }), 1);
                assert.equal((await tx.usuario.findUnique({ where: { id: p.cliente.id } })).saldoCentavos, 10000);
            }, false);
            await caso('Rollback real do servico: falha injetada apos movimento gravado', async tx => {
                const p = await par(tx);
                const banco = { $transaction: (fn, opts) => db.$transaction(t => fn(new Proxy(t, { get(alvo, campo) {
                    if (campo === 'movimentoCarteira') return { ...alvo.movimentoCarteira, create: async args => { await alvo.movimentoCarteira.create(args); throw new Error('FALHA_INJETADA_E27'); } };
                    return alvo[campo];
                } })), opts) };
                await assert.rejects(agendar(banco, p.cliente.id, pedido(p), prefixo + ':falhar'));
                assert.equal((await tx.usuario.findUnique({ where: { id: p.cliente.id } })).saldoCentavos, 10000);
                assert.equal(await tx.consulta.count({ where: { idCliente: p.cliente.id } }), 0);
                assert.equal(await tx.operacaoIdempotente.count({ where: { idUsuario: p.cliente.id } }), 0);
            }, false);
            await caso('Commit real com resposta perdida injetada: recuperacao sem novo debito', async tx => {
                const p = await par(tx); let perder = true;
                const banco = { $transaction: async (fn, opts) => { const r = await db.$transaction(fn, opts);
                    if (perder) { perder = false; throw Object.assign(new Error('RESPOSTA_PERDIDA_E27'), { code: 'P1001' }); } return r; } };
                const r = await agendar(banco, p.cliente.id, pedido(p), prefixo + ':perdida'); assert.equal(r.statusHttp, 201);
                assert.equal(await tx.consulta.count({ where: { idCliente: p.cliente.id } }), 1);
                assert.equal((await tx.usuario.findUnique({ where: { id: p.cliente.id } })).saldoCentavos, 9000);
            }, false);
        } finally {
            try { await limpar(emails, prefixo); resultados.push({ nome: 'Limpeza restrita dos commits', resultado: 'APROVADO', realMySQL: true }); }
            catch { resultados.push({ nome: 'Limpeza restrita dos commits', resultado: 'FALHOU', codigo: 'LIMPEZA_BLOQUEADA' }); }
        }
    }
    const remanescentes = await db.usuario.findMany({ where: { email: { in: emails } }, select: { id: true, email: true } });
    return { prefixo, resultados, remanescentes };
}

module.exports = { executarFluxos };
