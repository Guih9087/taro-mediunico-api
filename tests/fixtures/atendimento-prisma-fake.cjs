'use strict';
// Driver Prisma SIMULADO, sem qualquer import/conexão de banco. Fila não prova locks MySQL.
const assert = require('node:assert/strict');
function criarPrismaAtendimentoFake() {
    const inicio = Date.UTC(2026, 10, 13, 12);
    let estado = { consulta: [{ id: 7, idCliente: 1, idTarologo: 2, status: 'AGENDADO', criadoEm: new Date(inicio - 10000),
        dataHora: new Date(inicio), fimPrevisto: new Date(inicio + 600000), duracaoMinutos: 10,
        valorCentavos: 3000, valorMinutoCentavosAplicado: 300 }],
        usuario: [{ id: 1, tipo: 'CLIENTE', ativo: true, saldoCentavos: 7000 },
            { id: 2, tipo: 'TAROLOGO', ativo: true, perfilTarologo: { status: 'APROVADO' } }],
        movimentoCarteira: [{ id: 1, idUsuario: 1, idConsulta: 7, tipo: 'DEBITO_CONSULTA', valorCentavos: -3000, chaveIdempotencia: 'consulta:7:debito' }],
        atendimentoConsulta: [], presencaAtendimento: [], intervaloAtendimento: [], eventoAtendimento: [], mensagem: [], operacaoIdempotente: [] };
    let fila = Promise.resolve();
    const controle = { falharEm: null, p2034: 0, respostaPerdida: false, transacoes: 0, locks: 0, agora: Date.now };
    const duplicado = () => Object.assign(new Error('Unique simulada'), { code: 'P2002' });
    function combina(row, where = {}) {
        return Object.entries(where).every(([k, v]) => {
            if (k === 'OR') return v.some(w => combina(row, w));
            if (k === 'idConsulta_tipo') return row.idConsulta === v.idConsulta && row.tipo === v.tipo;
            if (k === 'idUsuario_escopo_chaveHash') return ['idUsuario', 'escopo', 'chaveHash'].every(c => row[c] === v[c]);
            if (v && typeof v === 'object' && !(v instanceof Date)) {
                return (v.gte === undefined || row[k] >= v.gte) && (v.lte === undefined || row[k] <= v.lte) && (v.gt === undefined || row[k] > v.gt) &&
                    (v.lt === undefined || row[k] < v.lt) && (v.in === undefined || v.in.includes(row[k])) && (v.not === undefined || row[k] !== v.not);
            }
            return row[k] === v;
        });
    }
    function delegates(obter) {
        const tx = {};
        for (const tabela of Object.keys(estado)) {
            const rows = () => obter()[tabela];
            function falhar(metodo) {
                if (controle.falharEm === `${tabela}.${metodo}`) { controle.falharEm = null; throw new Error('FALHA_PRIVADA_SIMULADA'); }
            }
            function retorno(row, incluir) {
                if (!row) return null;
                const r = structuredClone(row);
                if (tabela === 'atendimentoConsulta' && incluir) {
                    r.presencas = structuredClone(obter().presencaAtendimento.filter(p => p.idConsulta === row.idConsulta));
                    r.intervalos = structuredClone(obter().intervaloAtendimento.filter(p => p.idConsulta === row.idConsulta).sort((a,b) => a.ordem - b.ordem));
                    r.eventos = structuredClone(obter().eventoAtendimento.filter(p => p.idConsulta === row.idConsulta).sort((a,b) => Number(a.sequencia - b.sequencia)));
                }
                if (tabela === 'consulta' && incluir) {
                    r.cliente = structuredClone(obter().usuario.find(u => u.id === r.idCliente));
                    r.tarologo = structuredClone(obter().usuario.find(u => u.id === r.idTarologo));
                }
                if (tabela === 'mensagem' && incluir) r.emissor = structuredClone(obter().usuario.find(u => u.id === r.idEmissor));
                return r;
            }
            function atualizar(row, data) {
                for (const [k, v] of Object.entries(data)) row[k] = v && typeof v === 'object' && 'increment' in v ? row[k] + v.increment :
                    v && typeof v === 'object' && 'decrement' in v ? row[k] - v.decrement : structuredClone(v);
            }
            tx[tabela] = {
                async findUnique({ where, include }) { return retorno(rows().find(row => combina(row, where)), include); },
                async findFirst({ where, include }) { return retorno(rows().find(row => combina(row, where)), include); },
                async findMany({ where, take, select, include, orderBy } = {}) {
                    const lista = rows().filter(row => combina(row, where));
                    if (orderBy) { const [k, dir] = Object.entries(orderBy)[0]; lista.sort((a,b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (dir === 'desc' ? -1 : 1)); }
                    return lista.slice(0, take).map(row => select ?
                        Object.fromEntries(Object.keys(select).map(k => [k, row[k]])) : retorno(row, include));
                },
                async create({ data }) {
                    const r = structuredClone(data);
                    if (rows().some(a => (r.id !== undefined && a.id === r.id) ||
                        (tabela === 'atendimentoConsulta' && a.idConsulta === r.idConsulta) ||
                        (tabela === 'intervaloAtendimento' && a.idConsulta === r.idConsulta && a.ordem === r.ordem) ||
                        (tabela === 'eventoAtendimento' && ((a.idConsulta === r.idConsulta && a.sequencia === r.sequencia) || a.chaveEvento === r.chaveEvento)) ||
                        (tabela === 'movimentoCarteira' && ((a.idConsulta === r.idConsulta && a.tipo === r.tipo) || a.chaveIdempotencia === r.chaveIdempotencia)))) throw duplicado();
                    if (r.id === undefined && tabela !== 'atendimentoConsulta') r.id = rows().length + 1;
                    if (['consulta', 'mensagem'].includes(tabela) && !r.criadoEm) r.criadoEm = new Date(controle.agora());
                    if (tabela === 'atendimentoConsulta') Object.assign(r, { liquidadoEm: null, idMovimentoEstorno: null });
                    if (tabela === 'eventoAtendimento') r.publicadoEm = null;
                    if (tabela === 'operacaoIdempotente') r.estado ??= 'PROCESSANDO';
                    rows().push(r); falhar('create'); return structuredClone(r);
                },
                async updateMany({ where, data }) {
                    const lista = rows().filter(row => combina(row, where)); lista.forEach(row => atualizar(row, data));
                    falhar('updateMany'); return { count: lista.length };
                },
                async update({ where, data }) {
                    const row = rows().find(r => combina(r, where)); if (!row) throw new Error('Registro simulado ausente');
                    atualizar(row, data); falhar('update'); return retorno(row);
                }
            };
        }
        tx.$queryRaw = async (strings, ...params) => {
            assert.equal(strings.join('?'), 'SELECT id FROM Consulta WHERE id = ? FOR UPDATE');
            assert.equal(params.length, 1); assert.equal(typeof params[0], 'number'); controle.locks++;
            return obter().consulta.filter(c => c.id === params[0]).map(c => ({ id: c.id }));
        };
        return tx;
    }
    const prisma = delegates(() => estado);
    prisma.$transaction = (fn, opcoes) => {
        assert.equal(opcoes.isolationLevel, 'Serializable'); controle.transacoes++;
        const p = fila.then(async () => {
            const copia = structuredClone(estado); const r = await fn(delegates(() => copia));
            if (controle.p2034 > 0) { controle.p2034--; throw Object.assign(new Error('deadlock simulado'), { code: 'P2034' }); }
            estado = copia;
            if (controle.respostaPerdida) { controle.respostaPerdida = false; throw Object.assign(new Error('COMMIT_PRIVADO_SIMULADO'), { code: 'P1017' }); }
            return r;
        });
        fila = p.catch(() => {}); return p;
    };
    return { prisma, inicio, controle, ler: () => structuredClone(estado), adulterar(fn) { fn(estado); } };
}
module.exports = { criarPrismaAtendimentoFake };
