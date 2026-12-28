'use strict';
const { validarApi, destino } = require('../src/db/destinos');
const { createHash } = require('node:crypto');

function configuracaoTeste(cfg) {
    if (cfg.DATABASE_MODE !== 'mysql') throw new Error('CONFIGURACAO_RECUSADA');
    validarApi(cfg);
    return Object.freeze({ DATABASE_MODE: 'mysql', DATABASE_URL: cfg.DATABASE_URL });
}
async function identidade(db, conta) {
    const [r] = await db.$queryRaw`SELECT VERSION() AS versao, @@port AS porta, @@bind_address AS host,
        CURRENT_USER() AS conta, DATABASE() AS banco`;
    if (r?.versao !== '8.4.13' || Number(r.porta) !== 3307 || r.host !== '127.0.0.1' ||
        r.conta !== conta + '@127.0.0.1' || r.banco !== 'taromediunico_dev') throw new Error('IDENTIDADE_RECUSADA');
    return r;
}
function validarLimpeza(url) { return destino(url, 'taro_migrate', 'taromediunico_dev'); }

// Raízes exclusivas: UUID da execução e emails exatos, conferidos ausentes antes
// da criação. Nunca apagar por prefixo/LIKE ou tocar dependências externas.
async function limparProprios(db, emails, prefixo, { mesa = false } = {}) {
    if (!/^e(?:27|331e1)-[a-f0-9-]{36}$/.test(prefixo) || !Array.isArray(emails) || !emails.length ||
        new Set(emails).size !== emails.length || emails.some(e => typeof e !== 'string' ||
            !e.startsWith(prefixo + '-') || !e.endsWith('@example.test'))) throw new Error('ESCOPO_RECUSADO');
    return db.$transaction(async tx => {
        await identidade(tx, 'taro_migrate');
        const usuarios = await tx.usuario.findMany({ where: { email: { in: emails } }, select: { id: true, email: true, nome: true, tipo: true } });
        if (usuarios.some(u => u.nome !== prefixo || !emails.includes(u.email) || !['CLIENTE', 'TAROLOGO'].includes(u.tipo))) throw new Error('IDENTIDADE_DE_TESTE_DIVERGENTE');
        const ids = usuarios.map(u => u.id);
        if (!ids.length) return 0;
        const consultas = await tx.consulta.findMany({ where: { OR: [{ idCliente: { in: ids } }, { idTarologo: { in: ids } }] } });
        if (consultas.some(c => !ids.includes(c.idCliente) || !ids.includes(c.idTarologo))) throw new Error('RELACAO_EXTERNA_RECUSADA');
        const cids = consultas.map(c => c.id), pertence = id => cids.includes(id);
        const mensagens = await tx.mensagem.findMany({ where: { OR: [{ idConsulta: { in: cids } }, { idEmissor: { in: ids } }] } });
        const avaliacoes = await tx.avaliacao.findMany({ where: { OR: [{ idConsulta: { in: cids } }, { idCliente: { in: ids } }, { idTarologo: { in: ids } }] } });
        if (mensagens.some(m => !pertence(m.idConsulta) || !ids.includes(m.idEmissor)) ||
            avaliacoes.some(a => !consultas.some(c => c.id === a.idConsulta && c.idCliente === a.idCliente && c.idTarologo === a.idTarologo))) throw new Error('DEPENDENCIA_EXTERNA_RECUSADA');
        const movimentos = await tx.movimentoCarteira.findMany({ where: { OR: [{ idUsuario: { in: ids } }, { idConsulta: { in: cids } }] } });
        if (movimentos.some(m => !ids.includes(m.idUsuario) || (m.idConsulta !== null && !pertence(m.idConsulta)) ||
            !(m.chaveIdempotencia.startsWith(prefixo + ':') || pertence(m.idConsulta) &&
                [`consulta:${m.idConsulta}:debito`, `consulta:${m.idConsulta}:estorno`].includes(m.chaveIdempotencia)))) throw new Error('MOVIMENTO_EXTERNO_RECUSADO');
        const mids = movimentos.map(m => m.id);
        const operacoes = await tx.operacaoIdempotente.findMany({ where: { OR: [{ idUsuario: { in: ids } }, { idConsulta: { in: cids } }] } });
        if (operacoes.some(o => !ids.includes(o.idUsuario) || o.idConsulta !== null && !pertence(o.idConsulta))) throw new Error('OPERACAO_EXTERNA_RECUSADA');
        const [estrutura] = await tx.$queryRaw`SELECT COUNT(*) AS quantidade FROM information_schema.TABLES WHERE TABLE_SCHEMA='taromediunico_dev' AND TABLE_NAME IN ('AtendimentoConsulta','PresencaAtendimento','IntervaloAtendimento','EventoAtendimento')`;
        const quantidade = Number(estrutura?.quantidade);
        if (![0, 4].includes(quantidade)) throw new Error('ESTRUTURA_PARCIAL_RECUSADA');
        let atendimentos = [], presencas = [], intervalos = [], eventos = [];
        if (quantidade === 4) {
            if (!['atendimentoConsulta', 'presencaAtendimento', 'intervaloAtendimento', 'eventoAtendimento'].every(n => tx[n])) throw new Error('CLIENT_LIMPEZA_INCOMPATIVEL');
            atendimentos = await tx.atendimentoConsulta.findMany({ where: { OR: [{ idConsulta: { in: cids } }, { idMovimentoEstorno: { in: mids } }] } });
            presencas = await tx.presencaAtendimento.findMany({ where: { OR: [{ idConsulta: { in: cids } }, { idUsuario: { in: ids } }] } });
            intervalos = await tx.intervaloAtendimento.findMany({ where: { idConsulta: { in: cids } } });
            eventos = await tx.eventoAtendimento.findMany({ where: { OR: [{ idConsulta: { in: cids } }, { idAtor: { in: ids } }] } });
            if (atendimentos.some(a => !pertence(a.idConsulta) || a.idMovimentoEstorno !== null && !movimentos.some(m => m.id === a.idMovimentoEstorno && m.idConsulta === a.idConsulta && m.tipo === 'ESTORNO_CONSULTA')) ||
                presencas.some(p => !consultas.some(c => c.id === p.idConsulta && p.idUsuario === (p.papel === 'CLIENTE' ? c.idCliente : p.papel === 'TAROLOGO' ? c.idTarologo : null))) ||
                intervalos.some(i => !pertence(i.idConsulta)) || eventos.some(e => !pertence(e.idConsulta) || e.idAtor !== null && !ids.includes(e.idAtor) ||
                    e.chaveEvento !== createHash('sha256').update(`${e.idConsulta}:${e.sequencia}:TEMPO_V1`).digest('hex'))) throw new Error('ATENDIMENTO_EXTERNO_RECUSADO');
        }
        // PKs exatas e escopo parental. Count divergente reverte toda a limpeza.
        async function remover(modelo, rows, escopo, chave = 'id') {
            if (!rows.length) return;
            const r = await tx[modelo].deleteMany({ where: { [chave]: { in: rows.map(r => r[chave]) }, ...escopo } });
            if (r.count !== rows.length) throw new Error('LIMPEZA_PARCIAL_RECUSADA');
        }
        const contas = { usuarioId: { in: ids } };
        const avisos = tx.notificacao ? await tx.notificacao.findMany({where:contas}) : [];
        const sessoes = tx.sessaoConta ? await tx.sessaoConta.findMany({ where: contas }) : [];
        const historico = tx.eventoSeguranca ? await tx.eventoSeguranca.findMany({ where: contas }) : [];
        if (historico.some(e => e.administradorId !== null) ||
            [...sessoes, ...historico, ...avisos].some(e => !ids.includes(e.usuarioId))) throw Error('SEGURANCA_EXTERNA_RECUSADA');
        const consultasEscopo = { idConsulta: { in: cids } };
        if (mesa) {
            const tiragens = await tx.tiragemAstral.findMany({ where: consultasEscopo });
            const tids = tiragens.map(t => t.id);
            const operacoesMesa = await tx.operacaoMesaAstral.findMany({ where: { OR: [consultasEscopo, { idAtor: { in: ids } }] } });
            if (operacoesMesa.some(o => !pertence(o.idConsulta) || o.idAtor !== null && !ids.includes(o.idAtor))) throw new Error('MESA_EXTERNA_RECUSADA');
            const mesas = await tx.mesaAstral.findMany({ where: consultasEscopo });
            if (mesas.some(m => m.tiragemAtualId !== null && !tids.includes(m.tiragemAtualId))) throw new Error('TIRAGEM_EXTERNA_RECUSADA');
            await tx.mesaAstral.updateMany({ where: consultasEscopo, data: { tiragemAtualId: null } });
            await tx.posicaoMesaAstral.deleteMany({ where: { idTiragem: { in: tids } } });
            await tx.cartaTiragemAstral.deleteMany({ where: { idTiragem: { in: tids } } });
            await tx.operacaoMesaAstral.deleteMany({ where: consultasEscopo });
            await tx.tiragemAstral.deleteMany({ where: { id: { in: tids } } });
            await tx.mesaAstral.deleteMany({ where: consultasEscopo });
        }
        await remover('eventoAtendimento', eventos, consultasEscopo);
        await remover('presencaAtendimento', presencas, consultasEscopo);
        await remover('intervaloAtendimento', intervalos, consultasEscopo);
        await remover('mensagem', mensagens, consultasEscopo);
        await remover('avaliacao', avaliacoes, consultasEscopo);
        await remover('operacaoIdempotente', operacoes, { idUsuario: { in: ids } });
        await remover('atendimentoConsulta', atendimentos, {}, 'idConsulta');
        await remover('movimentoCarteira', movimentos, { idUsuario: { in: ids } });
        await remover('consulta', consultas, { idCliente: { in: ids }, idTarologo: { in: ids } });
        const perfis = await tx.perfilTarologo.findMany({ where: { usuarioId: { in: ids } } });
        await remover('notificacao', avisos, contas);
        await remover('sessaoConta', sessoes, contas);
        await remover('eventoSeguranca', historico, { ...contas, administradorId: null });
        await remover('perfilTarologo', perfis, {}, 'usuarioId');
        await remover('usuario', usuarios, { email: { in: emails } });
        return usuarios.length;
    }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
}
module.exports = { configuracaoTeste, identidade, validarLimpeza, limparProprios };
