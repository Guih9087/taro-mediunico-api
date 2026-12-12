'use strict';
// Simula transações Prisma e constraints; NÃO demonstra locks ou DDL MySQL reais.
const assert = require('node:assert/strict');
function criarPrismaMesaFake() {
    let estado = { consulta: [{ id: 7, idCliente: 1, idTarologo: 2, status: 'EM_ANDAMENTO' }],
        usuario: [{ id: 1, tipo: 'CLIENTE', ativo: true, saldoCentavos: 7000 },
            { id: 2, tipo: 'TAROLOGO', ativo: true, perfilTarologo: { status: 'APROVADO' } },
            { id: 3, tipo: 'CLIENTE', ativo: true }, { id: 4, tipo: 'TAROLOGO', ativo: true, perfilTarologo: { status: 'APROVADO' } }, { id: 5, tipo: 'ADMIN', ativo: true }],
        atendimentoConsulta: [{ idConsulta: 7, estado: 'EM_ATENDIMENTO', tempoFaturavelMs: 5000, estadoLiquidacao: 'AGUARDANDO' }],
        movimentoCarteira: [{ id: 1, valorCentavos: -3000 }], mesaAstral: [], tiragemAstral: [], cartaTiragemAstral: [], posicaoMesaAstral: [], operacaoMesaAstral: [] };
    let fila = Promise.resolve();
    const controle = { falharEm: null, p2034: 0, perderResposta: false, locks: 0, escritas: [] };
    const erroUnique = () => Object.assign(new Error('UNIQUE simulada'), { code: 'P2002' });
    function combina(row, where = {}) {
        return Object.entries(where).every(([k, v]) => {
            if (k.includes('_') && !(k in row)) return combina(row, v);
            if (v && typeof v === 'object' && !(v instanceof Date)) return Object.entries(v).every(([op, x]) =>
                op === 'not' ? row[k] !== x : op === 'in' ? x.includes(row[k]) : op === 'gt' ? row[k] > x : op === 'lt' ? row[k] < x : false);
            return row[k] === v;
        });
    }
    function delegates(obter) {
        const tx = {};
        for (const tabela of Object.keys(estado)) {
            const rows = () => obter()[tabela];
            const falhar = metodo => {
                controle.escritas.push(`${tabela}.${metodo}`);
                if (controle.falharEm === `${tabela}.${metodo}`) { controle.falharEm = null; throw new Error('Falha privada simulada'); }
            };
            function validar(lista) {
                const chaves = {
                    mesaAstral: [['idConsulta'], ['instancia'], ['eventoId']],
                    tiragemAstral: [['id'], ['abertaParaConsulta']],
                    cartaTiragemAstral: [['idTiragem', 'ordem'], ['idTiragem', 'cartaId']],
                    posicaoMesaAstral: [['idTiragem', 'posicao'], ['idTiragem', 'cartaId']],
                    operacaoMesaAstral: [['id'], ['eventoId'], ['idConsulta', 'operacaoId'], ['idConsulta', 'revisao']]
                }[tabela] || [['id']];
                for (const chave of chaves) {
                    const values = lista.filter(r => chave.every(k => r[k] !== null && r[k] !== undefined)).map(r => JSON.stringify(chave.map(k => typeof r[k] === 'bigint' ? String(r[k]) : r[k])));
                    if (new Set(values).size !== values.length) throw erroUnique();
                }
                for (const r of lista) {
                    if (tabela === 'posicaoMesaAstral') assert.ok(obter().cartaTiragemAstral.some(c => c.idTiragem === r.idTiragem && c.cartaId === r.cartaId), 'FK da posição');
                    if (tabela === 'cartaTiragemAstral') assert.ok(obter().tiragemAstral.some(t => t.id === r.idTiragem), 'FK da carta');
                    if (tabela === 'mesaAstral' && r.tiragemAtualId) assert.ok(obter().tiragemAstral.some(t => t.id === r.tiragemAtualId && t.idConsulta === r.idConsulta), 'FK da mesa corrente');
                }
            }
            function listar({ where, orderBy, take, cursor, skip = 0 } = {}) {
                let lista = rows().filter(r => combina(r, where));
                if (orderBy) lista.sort((a, b) => {
                    for (const regra of Array.isArray(orderBy) ? orderBy : [orderBy]) {
                        const [k, dir] = Object.entries(regra)[0], n = a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0;
                        if (n) return dir === 'desc' ? -n : n;
                    } return 0;
                });
                if (cursor) lista = lista.slice(lista.findIndex(r => combina(r, cursor)));
                return structuredClone(lista.slice(skip, take === undefined ? undefined : skip + take));
            }
            tx[tabela] = {
                async findUnique({ where }) { return structuredClone(rows().find(r => combina(r, where)) || null); },
                async findFirst(args) { return listar(args)[0] || null; }, async findMany(args) { return listar(args); },
                async create({ data }) {
                    const r = structuredClone(data);
                    if (tabela === 'mesaAstral') Object.assign(r, { catalogo: r.catalogo ?? null, metodoId: r.metodoId ?? null, tiragemAtualId: r.tiragemAtualId ?? null });
                    if (tabela === 'operacaoMesaAstral') r.id = BigInt(rows().length + 1);
                    validar([...rows(), r]); rows().push(r); falhar('create'); return structuredClone(r);
                },
                async createMany({ data }) { for (const r of data) await this.create({ data: r }); falhar('createMany'); return { count: data.length }; },
                async updateMany({ where, data }) {
                    const lista = rows().filter(r => combina(r, where));
                    lista.forEach(r => Object.assign(r, structuredClone(data))); validar(rows()); falhar('updateMany'); return { count: lista.length };
                },
                async update({ where, data }) {
                    const r = rows().find(r => combina(r, where)); assert.ok(r); Object.assign(r, structuredClone(data)); validar(rows()); falhar('update'); return structuredClone(r);
                }
            };
        }
        tx.$queryRaw = async (strings, id) => {
            assert.equal(strings.join('?'), 'SELECT id FROM Consulta WHERE id = ? FOR UPDATE'); controle.locks++;
            return obter().consulta.filter(c => c.id === id).map(c => ({ id: c.id }));
        };
        return tx;
    }
    const prisma = delegates(() => estado);
    prisma.$transaction = (fn, opts) => {
        assert.equal(opts.isolationLevel, 'Serializable');
        const job = fila.then(async () => {
            const copia = structuredClone(estado), resultado = await fn(delegates(() => copia));
            if (controle.p2034 > 0) { controle.p2034--; throw Object.assign(new Error('Deadlock simulado'), { code: 'P2034' }); }
            estado = copia;
            if (controle.perderResposta) { controle.perderResposta = false; throw new Error('Resposta perdida após commit'); }
            return resultado;
        });
        fila = job.catch(() => {}); return job;
    };
    return { prisma, controle, ler: () => structuredClone(estado), adulterar(fn) { fn(estado); } };
}
module.exports = { criarPrismaMesaFake };
