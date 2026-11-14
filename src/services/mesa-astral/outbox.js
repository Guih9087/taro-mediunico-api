'use strict';
const { exigir, uuid, cartaPublica } = require('./persistencia');
function sanearSnapshot(d) {
    exigir(d && uuid(d.instancia) && uuid(d.eventoId) && Number.isSafeInteger(d.idConsulta) &&
        d.idConsulta > 0 && Number.isSafeInteger(d.revisao) && d.revisao > 0 && Array.isArray(d.cartas) &&
        ['PREPARADA', 'EMBARALHADA', 'DISTRIBUIDA', 'ENCERRADA'].includes(d.fase) &&
        ['selecionar', 'embaralhar', 'distribuir', 'revelar', 'encerrar', 'consulta_encerrada'].includes(d.acao) &&
        typeof d.sistema === 'string' && typeof d.metodo === 'string' && (d.tiragemId === null || uuid(d.tiragemId)) &&
        typeof d.edicao === 'string' && Number.isInteger(d.versaoCatalogo) && d.versaoCatalogo > 0 && typeof d.versaoArtes === 'string' &&
        ['AGENDADO', 'EM_ANDAMENTO', 'FINALIZADO', 'CANCELADO'].includes(d.statusConsulta) && typeof d.somenteLeitura === 'boolean');
    const cartas = d.cartas.map((c, i) => {
        exigir(c.posicao === i && typeof c.revelada === 'boolean' && typeof c.rotulo === 'string');
        if (!c.revelada) { exigir(c.carta === undefined); return { posicao: i, rotulo: c.rotulo, revelada: false }; }
        exigir(c.carta && typeof c.carta.id === 'string' && typeof c.carta.nome === 'string' &&
            typeof c.carta.alternativa === 'string' && require('./catalogos').metadadosCartaValidos(c.carta,d.sistema) &&
            /^\/img\/[a-zA-Z0-9/_-]+\.svg$/.test(c.carta.imagem));
        return { posicao: i, rotulo: c.rotulo, revelada: true, carta: cartaPublica(c.carta) };
    });
    if (d.metodoDetalhes !== undefined) exigir(require('./catalogos').metodoValido(d.metodoDetalhes,d.sistema === 'tarot-marselha' ? 78 : 36,d.sistema) && d.metodoDetalhes.id === d.metodo &&
        (!cartas.length || cartas.length === d.metodoDetalhes.quantidade && cartas.every((c,i) => c.rotulo === d.metodoDetalhes.posicoes[i])));
    return { idConsulta: d.idConsulta, instancia: d.instancia, revisao: d.revisao, eventoId: d.eventoId,
        ...(d.metodoDetalhes ? { metodoDetalhes: require('./biblioteca').descreverMetodo(d.metodoDetalhes) } : {}),
        acao: d.acao, fase: d.fase, sistema: d.sistema, metodo: d.metodo, tiragemId: d.tiragemId,
        expiraEm: null, edicao: d.edicao, versaoCatalogo: d.versaoCatalogo, versaoArtes: d.versaoArtes,
        statusConsulta: d.statusConsulta, somenteLeitura: d.somenteLeitura, cartas };
}
function criarOutbox({ prisma, publicar, agora = () => new Date(), validarExecucao = async () => {} }) {
    if (!prisma?.operacaoMesaAstral || typeof publicar !== 'function') throw new Error('Outbox requer client e publicador explícitos.');
    async function processar({ limite = 50 } = {}) {
        exigir(Number.isInteger(limite) && limite > 0 && limite <= 1000);
        let publicados = 0;
        for (let i = 0; i < limite; i++) {
            const proximo = await prisma.operacaoMesaAstral.findFirst({ where: { publicadoEm: null }, orderBy: [{ idConsulta: 'asc' }, { revisao: 'asc' }] });
            if (!proximo) break;
            const enviou = await prisma.$transaction(async tx => {
                // Mesma fronteira de serialização dos comandos e do atendimento.
                await tx.$queryRaw`SELECT id FROM Consulta WHERE id = ${proximo.idConsulta} FOR UPDATE`;
                await validarExecucao(tx);
                const e = await tx.operacaoMesaAstral.findFirst({ where: { idConsulta: proximo.idConsulta, publicadoEm: null }, orderBy: { revisao: 'asc' } });
                if (!e) return false;
                const c = await tx.consulta.findUnique({ where: { id: e.idConsulta } });
                const a = await tx.atendimentoConsulta.findUnique({ where: { idConsulta: e.idConsulta } });
                const publico = sanearSnapshot(e.publico);
                exigir(publico.idConsulta === e.idConsulta && publico.revisao === e.revisao && publico.eventoId === e.eventoId);
                publico.statusConsulta = c.status;
                publico.somenteLeitura = c.status !== 'EM_ANDAMENTO' || a?.estado === 'ENCERRADO';
                // O evento foi confirmado numa transação anterior. Marcar APÓS
                // publicar: falhas/queda podem duplicar, nunca perder a operação.
                await publicar(`consulta_${e.idConsulta}`, 'mesa_atualizada', publico);
                const r = await tx.operacaoMesaAstral.updateMany({ where: { id: e.id, publicadoEm: null }, data: { publicadoEm: agora() } });
                exigir(r.count === 1); return true;
            }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 10000 });
            if (enviou) publicados++;
        }
        return { publicados };
    }
    return { processar };
}
module.exports = { criarOutbox, sanearSnapshot };
