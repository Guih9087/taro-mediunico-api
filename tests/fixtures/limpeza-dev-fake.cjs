'use strict';
const { createHash } = require('node:crypto');
const prefixo = 'e27-12345678-1234-1234-1234-123456789abc';
function criarLimpezaFake({ novas = true } = {}) {
    const emails = [prefixo + '-1@example.test', prefixo + '-2@example.test'];
    let dados = {
        usuario: [{ id: 1, nome: prefixo, email: emails[0], tipo: 'CLIENTE' }, { id: 2, nome: prefixo, email: emails[1], tipo: 'TAROLOGO' },
            { id: 99, nome: 'Preexistente', email: 'preexistente@example.test', tipo: 'CLIENTE' }],
        perfilTarologo: [{ usuarioId: 2 }], consulta: [{ id: 10, idCliente: 1, idTarologo: 2 }],
        mensagem: novas ? [{ id: 11, idConsulta: 10, idEmissor: 1 }] : [],
        avaliacao: novas ? [{ id: 12, idConsulta: 10, idCliente: 1, idTarologo: 2 }] : [],
        movimentoCarteira: [{ id: 20, idConsulta: 10, idUsuario: 1, tipo: 'DEBITO_CONSULTA', chaveIdempotencia: 'consulta:10:debito' },
            ...(novas ? [{ id: 21, idConsulta: 10, idUsuario: 1, tipo: 'ESTORNO_CONSULTA', chaveIdempotencia: 'consulta:10:estorno' }] : [])],
        operacaoIdempotente: [{ id: 30, idUsuario: 1, idConsulta: 10 }],
        atendimentoConsulta: novas ? [{ idConsulta: 10, idMovimentoEstorno: 21 }] : [],
        presencaAtendimento: novas ? [{ id: 'a'.repeat(64), idConsulta: 10, idUsuario: 1, papel: 'CLIENTE' }] : [],
        intervaloAtendimento: novas ? [{ id: 1n, idConsulta: 10 }] : [],
        eventoAtendimento: novas ? [{ id: 1n, idConsulta: 10, idAtor: 2, sequencia: 1n,
            chaveEvento: createHash('sha256').update('10:1:TEMPO_V1').digest('hex') }] : []
    };
    const controle = { deletes: [], quantidade: novas ? 4 : 0, falharEm: null, countDivergente: null,
        identidade: { versao: '8.4.13', porta: 3307, host: '127.0.0.1', conta: 'taro_migrate@127.0.0.1', banco: 'taromediunico_dev' } };
    const combina = (r, w) => Object.entries(w).every(([k,v]) => k === 'OR' ? v.some(x => combina(r,x)) : v && typeof v === 'object' ? v.in.includes(r[k]) : r[k] === v);
    const fks = [ ['perfilTarologo','usuarioId','usuario','id'], ['consulta','idCliente','usuario','id'], ['consulta','idTarologo','usuario','id'],
        ['mensagem','idConsulta','consulta','id'], ['mensagem','idEmissor','usuario','id'], ['avaliacao','idConsulta','consulta','id'],
        ['movimentoCarteira','idConsulta','consulta','id'], ['movimentoCarteira','idUsuario','usuario','id'],
        ['operacaoIdempotente','idConsulta','consulta','id'], ['operacaoIdempotente','idUsuario','usuario','id'],
        ['atendimentoConsulta','idConsulta','consulta','id'], ['atendimentoConsulta','idMovimentoEstorno','movimentoCarteira','id'],
        ['presencaAtendimento','idConsulta','atendimentoConsulta','idConsulta'], ['presencaAtendimento','idUsuario','usuario','id'],
        ['intervaloAtendimento','idConsulta','atendimentoConsulta','idConsulta'], ['eventoAtendimento','idConsulta','atendimentoConsulta','idConsulta'],
        ['eventoAtendimento','idAtor','usuario','id'] ];
    const db = { async $transaction(fn) {
        const copia = structuredClone(dados), tx = { $queryRaw: async s => s.join('').includes('information_schema') ?
            [{ quantidade: controle.quantidade }] : [controle.identidade] };
        for (const modelo of Object.keys(copia)) tx[modelo] = {
            findMany: async ({ where }) => structuredClone(copia[modelo].filter(r => combina(r, where))),
            async deleteMany({ where }) {
                const alvo = copia[modelo].filter(r => combina(r, where));
                for (const [origem, campo, destino, chave] of fks.filter(f => f[2] === modelo)) {
                    if (copia[origem].some(c => alvo.some(r => c[campo] === r[chave]))) throw Error('FK_SIMULADA');
                }
                controle.deletes.push(modelo); copia[modelo] = copia[modelo].filter(r => !alvo.includes(r));
                if (controle.falharEm === modelo) throw Error('FALHA_DELETE');
                return { count: controle.countDivergente === modelo ? 0 : alvo.length };
            }
        };
        const r = await fn(tx); dados = copia; return r;
    } };
    return { db, controle, prefixo, emails, ler: () => structuredClone(dados), alterar: fn => fn(dados) };
}
module.exports = { criarLimpezaFake, prefixo };
