'use strict';
const { validarApi, destino } = require('../src/db/destinos');

function configuracaoTeste(cfg) {
    if (cfg.DATABASE_MODE !== 'mysql') throw new Error('CONFIGURACAO_RECUSADA');
    validarApi(cfg);
    return Object.freeze({ DATABASE_MODE: 'mysql', DATABASE_URL: cfg.DATABASE_URL });
}
async function identidade(db, conta) {
    const [r] = await db.$queryRaw`SELECT VERSION() AS versao, @@port AS porta, @@bind_address AS host,
        CURRENT_USER() AS conta, DATABASE() AS banco`;
    if (r.versao !== '8.4.13' || Number(r.porta) !== 3307 || r.host !== '127.0.0.1' ||
        r.conta !== conta + '@127.0.0.1' || r.banco !== 'taromediunico_dev') throw new Error('IDENTIDADE_RECUSADA');
    return r;
}
function validarLimpeza(url) { return destino(url, 'taro_migrate', 'taromediunico_dev'); }

// Cada execucao conhece apenas seus emails exatos, previamente confirmados ausentes.
async function limparProprios(db, emails, prefixo) {
    if (!/^e27-[a-f0-9-]{36}$/.test(prefixo) || !emails.length ||
        emails.some(e => !e.startsWith(prefixo + '-') || !e.endsWith('@example.test'))) throw new Error('ESCOPO_RECUSADO');
    return db.$transaction(async tx => {
        const usuarios = await tx.usuario.findMany({ where: { email: { in: emails } }, select: { id: true, email: true, nome: true } });
        if (usuarios.some(u => u.nome !== prefixo)) throw new Error('IDENTIDADE_DE_TESTE_DIVERGENTE');
        const ids = usuarios.map(u => u.id);
        if (!ids.length) return 0;
        const consultas = await tx.consulta.findMany({ where: { OR: [{ idCliente: { in: ids } }, { idTarologo: { in: ids } }] },
            select: { id: true, idCliente: true, idTarologo: true } });
        if (consultas.some(c => !ids.includes(c.idCliente) || !ids.includes(c.idTarologo))) throw new Error('RELACAO_EXTERNA_RECUSADA');
        const cids = consultas.map(c => c.id);
        if (await tx.mensagem.count({ where: { OR: [{ idConsulta: { in: cids } }, { idEmissor: { in: ids } }] } }) ||
            await tx.avaliacao.count({ where: { OR: [{ idConsulta: { in: cids } }, { idCliente: { in: ids } }, { idTarologo: { in: ids } }] } })) {
            throw new Error('DEPENDENCIA_NAO_CRIADA_PELO_TESTE');
        }
        const movimentos = await tx.movimentoCarteira.findMany({ where: { OR: [{ idUsuario: { in: ids } }, { idConsulta: { in: cids } }] } });
        if (movimentos.some(m => !ids.includes(m.idUsuario) || (m.idConsulta !== null && !cids.includes(m.idConsulta)) ||
            !(m.chaveIdempotencia.startsWith(prefixo + ':') ||
                (cids.includes(m.idConsulta) && [`consulta:${m.idConsulta}:debito`, `consulta:${m.idConsulta}:estorno`].includes(m.chaveIdempotencia))))) {
            throw new Error('MOVIMENTO_EXTERNO_RECUSADO');
        }
        const operacoes = await tx.operacaoIdempotente.findMany({ where: { OR: [{ idUsuario: { in: ids } }, { idConsulta: { in: cids } }] } });
        if (operacoes.some(o => !ids.includes(o.idUsuario) || (o.idConsulta !== null && !cids.includes(o.idConsulta)))) throw new Error('OPERACAO_EXTERNA_RECUSADA');
        await tx.operacaoIdempotente.deleteMany({ where: { id: { in: operacoes.map(o => o.id) }, idUsuario: { in: ids } } });
        await tx.movimentoCarteira.deleteMany({ where: { id: { in: movimentos.map(m => m.id) }, idUsuario: { in: ids } } });
        await tx.consulta.deleteMany({ where: { id: { in: cids }, idCliente: { in: ids }, idTarologo: { in: ids } } });
        await tx.perfilTarologo.deleteMany({ where: { usuarioId: { in: ids } } });
        const removidos = await tx.usuario.deleteMany({ where: { id: { in: ids }, email: { in: emails } } });
        return removidos.count;
    }, { isolationLevel: 'Serializable', timeout: 15000 });
}
module.exports = { configuracaoTeste, identidade, validarLimpeza, limparProprios };
