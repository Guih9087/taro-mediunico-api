'use strict';
// Processo filho exclusivo do teste. Segredos chegam por IPC, nunca por argv/log.
const jwt = require('jsonwebtoken');
const { criarServicoPersistente } = require('../../src/services/mesa-astral/servico-persistente');
const { criarOutbox } = require('../../src/services/mesa-astral/outbox');
process.once('message', async cfg => {
    let db;
    try {
        require('../../scripts/mesa-mysql-isolado').validarUrl(cfg.url);
        const { PrismaClient, Prisma } = require(cfg.client);
        require('../../src/services/mesa-astral/preflight-candidato').verificarClientCandidato(Prisma);
        db = new PrismaClient({ datasources: { db: { url: cfg.url } }, log: [] });
        await require('../../scripts/mesa-mysql-isolado').identidade(db, 'taro_mesa_teste');
        const autenticar = async token => jwt.verify(token, cfg.jwtSecret, { algorithms: ['HS256'] });
        if (cfg.modo === 'antes-commit') {
            const proxy = new Proxy(db, { get(alvo, k) {
                if (k !== '$transaction') { const v = alvo[k]; return typeof v === 'function' ? v.bind(alvo) : v; }
                return (fn, opts) => alvo.$transaction(tx => fn(new Proxy(tx, { get(t, c) {
                    if (c !== 'operacaoMesaAstral') { const v = t[c]; return typeof v === 'function' ? v.bind(t) : v; }
                    return new Proxy(t[c], { get(d, m) { if (m !== 'create') { const v = d[m]; return typeof v === 'function' ? v.bind(d) : v; }
                        return async args => { await d.create(args); process.send({ ponto: 'TRANSACAO_ABERTA' }); await new Promise(() => {}); }; } });
                } })), opts);
            } });
            await criarServicoPersistente({ prisma: proxy, autenticar }).comandar({ token: cfg.token, salaAutorizada: () => true }, cfg.comando);
        } else if (cfg.modo === 'apos-commit') {
            await criarServicoPersistente({ prisma: db, autenticar }).comandar({ token: cfg.token, salaAutorizada: () => true }, cfg.comando);
            process.send({ ponto: 'COMMIT_SEM_ACK' }); await new Promise(() => {});
        } else if (cfg.modo === 'apos-publicar') {
            await criarOutbox({ prisma: db, publicar: async (_sala, _nome, evento) => {
                process.send({ ponto: 'PUBLICADO_SEM_MARCA', evento }); await new Promise(() => {});
            } }).processar({ limite: 1 });
        } else if (cfg.modo === 'recuperar') {
            const mesa = (await criarServicoPersistente({ prisma: db, autenticar }).obter({ token: cfg.token }, cfg.idConsulta)).mesa;
            const eventos = []; await criarOutbox({ prisma: db, publicar: async (_sala, _nome, e) => eventos.push(e) }).processar({ limite: 1000 });
            await db.$disconnect(); db = null; process.send({ ponto: 'RECUPERADO', mesa, eventos }); process.disconnect();
        } else throw new Error('MODO_INVALIDO');
    } catch (e) { process.send?.({ ponto: 'FALHA', codigo: /^P\d{4}$/.test(e.code || '') ? e.code : 'FALHA_WORKER' }); if (db) await db.$disconnect().catch(() => {}); process.disconnect?.(); }
});
