'use strict';
// Simulação em memória. Não prova locks, CHECKs ou transações reais do MySQL.
const assert = require('node:assert/strict');

function criarPrismaFake({ saldo = 100000, tarifa = 300 } = {}) {
    let estado = {
        usuarios: [
            { id: 1, tipo: 'CLIENTE', ativo: true, saldoCentavos: saldo },
            { id: 2, tipo: 'TAROLOGO', ativo: true, perfilTarologo: { status: 'APROVADO', disponivel: true, valorMinutoCentavos: tarifa } },
            { id: 3, tipo: 'CLIENTE', ativo: true, saldoCentavos: saldo }
        ], consultas: [], movimentos: [], operacoes: []
    };
    let fila = Promise.resolve();
    const controle = { transacoes: [], falharEm: null, erroInjetado: null, p2034: 0, perderRespostaCommit: false, ocultarOperacao: false, indisponivel: false };
    const duplicado = () => Object.assign(new Error('unique ficticio'), { code: 'P2002' });
    function falhar(nome) {
        if (controle.falharEm === nome) { controle.falharEm = null; throw controle.erroInjetado || new Error('falha ficticia privada'); }
    }
    function usuarioCompativel(u, where) {
        return ['id', 'tipo', 'ativo'].every(k => where[k] === undefined || u[k] === where[k]) &&
            (where.saldoCentavos?.gte === undefined || u.saldoCentavos >= where.saldoCentavos.gte) &&
            (where.saldoCentavos?.lte === undefined || u.saldoCentavos <= where.saldoCentavos.lte);
    }
    const tx = {
        usuario: {
            async findFirst({ where }) { return structuredClone(estado.usuarios.find(u => usuarioCompativel(u, where)) || null); },
            async findUnique({ where }) { return structuredClone(estado.usuarios.find(u => u.id === where.id) || null); },
            async updateMany({ where, data }) {
                const u = estado.usuarios.find(u => usuarioCompativel(u, where));
                if (!u) return { count: 0 };
                u.saldoCentavos += (data.saldoCentavos.increment || 0) - (data.saldoCentavos.decrement || 0);
                falhar('saldo');
                return { count: 1 };
            }
        },
        consulta: {
            async findFirst({ where }) {
                return structuredClone(estado.consultas.find(c => where.status.in.includes(c.status) &&
                    where.OR.some(p => (p.idCliente !== undefined && p.idCliente === c.idCliente) || (p.idTarologo !== undefined && p.idTarologo === c.idTarologo)) &&
                    c.dataHora < where.dataHora.lt && c.fimPrevisto > where.fimPrevisto.gt) || null);
            },
            async create({ data }) {
                assert.ok(Number.isInteger(data.valorMinutoCentavosAplicado), 'snapshot obrigatório');
                const c = { id: estado.consultas.length + 1, criadoEm: new Date('2026-01-01T00:00:00Z'), ...structuredClone(data) };
                estado.consultas.push(c); falhar('consulta'); return structuredClone(c);
            },
            async updateMany({ where, data }) {
                const c = estado.consultas.find(c => c.id === where.id && c.status === where.status);
                if (!c) return { count: 0 };
                Object.assign(c, data); return { count: 1 };
            }
        },
        movimentoCarteira: {
            async findUnique({ where }) {
                return structuredClone(estado.movimentos.find(m => m.idConsulta === where.idConsulta_tipo.idConsulta && m.tipo === where.idConsulta_tipo.tipo) || null);
            },
            async create({ data }) {
                assert.ok(typeof data.chaveIdempotencia === 'string' && data.chaveIdempotencia.length > 0);
                if (estado.movimentos.some(m => m.chaveIdempotencia === data.chaveIdempotencia ||
                    (data.idConsulta != null && m.idConsulta === data.idConsulta && m.tipo === data.tipo))) throw duplicado();
                const m = { id: estado.movimentos.length + 1, ...structuredClone(data) };
                estado.movimentos.push(m); falhar('movimento'); return structuredClone(m);
            }
        },
        operacaoIdempotente: {
            async findUnique({ where }) {
                if (controle.ocultarOperacao) { controle.ocultarOperacao = false; return null; }
                const chave = where.idUsuario_escopo_chaveHash;
                return structuredClone(estado.operacoes.find(o => o.idUsuario === chave.idUsuario && o.escopo === chave.escopo && o.chaveHash === chave.chaveHash) || null);
            },
            async create({ data }) {
                if (estado.operacoes.some(o => o.idUsuario === data.idUsuario && o.escopo === data.escopo && o.chaveHash === data.chaveHash)) throw duplicado();
                const o = { id: estado.operacoes.length + 1, estado: 'PROCESSANDO', idConsulta: null, resposta: null, statusHttp: null, ...structuredClone(data) };
                estado.operacoes.push(o); falhar('reserva'); return structuredClone(o);
            },
            async update({ where, data }) {
                const o = estado.operacoes.find(o => o.id === where.id);
                Object.assign(o, structuredClone(data)); falhar('resultado'); return structuredClone(o);
            }
        }
    };
    return {
        controle, get estado() { return estado; },
        async $transaction(fn, opcoes) {
            controle.transacoes.push(opcoes);
            if (controle.indisponivel) throw Object.assign(new Error('banco ficticio indisponivel'), { code: 'P1001' });
            if (controle.p2034 > 0) { controle.p2034--; throw Object.assign(new Error('deadlock ficticio'), { code: 'P2034' }); }
            let liberar;
            const anterior = fila;
            fila = new Promise(resolve => { liberar = resolve; });
            await anterior;
            const backup = structuredClone(estado);
            let confirmado = false;
            try {
                const resultado = await fn(tx);
                confirmado = true;
                if (controle.perderRespostaCommit) { controle.perderRespostaCommit = false; throw new Error('resposta de commit perdida'); }
                return resultado;
            } catch (erro) {
                if (!confirmado) estado = backup;
                throw erro;
            } finally { liberar(); }
        }
    };
}
module.exports = { criarPrismaFake };
