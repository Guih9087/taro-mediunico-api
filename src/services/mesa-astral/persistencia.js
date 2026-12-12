'use strict';
const { projetar } = require('./motor');
const { validarCatalogo } = require('./catalogos');
const { isDeepStrictEqual } = require('node:util');
const { descreverMetodo } = require('./biblioteca');
const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x);
function exigir(ok, mensagem = 'Estado persistido da mesa inconsistente.') {
    if (!ok) throw Object.assign(new Error(mensagem), { codigo: 'ESTADO_INVALIDO' });
}
function validarTiragem(t, ordem, posicoes) {
    const c = validarCatalogo(t.catalogo), metodo = c.metodos.find(m => m.id === t.metodoId);
    exigir(uuid(t.id) && metodo && t.sistemaId === c.id && t.edicaoId === c.edicao && t.catalogoVersao === c.versao &&
        t.artesVersao === c.versaoArtes && t.quantidade === metodo.quantidade);
    exigir(['EMBARALHADA', 'DISTRIBUIDA', 'ENCERRADA'].includes(t.fase));
    exigir(t.fase === 'ENCERRADA' ? t.abertaParaConsulta === null && t.encerradaEm instanceof Date :
        t.abertaParaConsulta === t.idConsulta && t.encerradaEm === null);
    exigir(ordem.length === c.quantidade && new Set(ordem.map(x => x.cartaId)).size === c.quantidade);
    ordem.forEach((x, i) => {
        const carta = c.cartas.find(k => k.id === x.cartaId);
        exigir(carta && x.idTiragem === t.id && x.ordem === i && isDeepStrictEqual(x.metadados, carta));
    });
    exigir(t.fase === 'EMBARALHADA' ? posicoes.length === 0 : t.fase === 'DISTRIBUIDA' ?
        posicoes.length === metodo.quantidade : [0, metodo.quantidade].includes(posicoes.length));
    posicoes.forEach((p, i) => exigir(p.idTiragem === t.id && p.posicao === i && p.cartaId === ordem[i].cartaId &&
        p.rotulo === metodo.posicoes[i] && typeof p.revelada === 'boolean'));
    return c;
}
function restaurar(row, tiragem = null, ordem = [], posicoes = []) {
    exigir(row && uuid(row.instancia) && uuid(row.eventoId) && Number.isSafeInteger(row.revisao) && row.revisao >= 0);
    exigir(['criar', 'selecionar', 'embaralhar', 'distribuir', 'revelar', 'encerrar', 'consulta_encerrada'].includes(row.acao));
    const catalogo = row.catalogo ? validarCatalogo(row.catalogo) : null;
    exigir(catalogo ? catalogo.metodos.some(m => m.id === row.metodoId) : row.metodoId === null);
    if (tiragem) {
        validarTiragem(tiragem, ordem, posicoes);
        exigir(tiragem.idConsulta === row.idConsulta && tiragem.id === row.tiragemAtualId && tiragem.fase === row.fase &&
            isDeepStrictEqual(tiragem.catalogo, catalogo) && tiragem.metodoId === row.metodoId);
    } else exigir(row.tiragemAtualId === null && row.fase === 'PREPARADA');
    return { idConsulta: row.idConsulta, instancia: row.instancia, revisao: row.revisao, eventoId: row.eventoId,
        acao: row.acao, fase: row.fase, sistema: catalogo?.id || null, metodo: row.metodoId, tiragemId: row.tiragemAtualId,
        ordem: row.fase === 'EMBARALHADA' ? ordem.map(c => c.cartaId) : [],
        cartas: posicoes.map(p => ({ revelada: p.revelada, ...(row.fase !== 'ENCERRADA' || p.revelada ? { id: p.cartaId } : {}) })),
        operacoes: new Map(), expiraEm: null };
}
const camposCarta = c => ({ id: c.id, numero: c.numero, nome: c.nome, imagem: c.imagem, alternativa: c.alternativa,
    ...(c.categoria === undefined ? {} : { categoria: c.categoria, naipe: c.naipe, numeracao: c.numeracao,
        referenciaVisual: structuredClone(c.referenciaVisual) }) });
function publico(m, catalogo, statusConsulta, bloqueada = false) {
    const d = projetar(m, catalogo || undefined);
    return { idConsulta: d.idConsulta, instancia: d.instancia, revisao: d.revisao, eventoId: d.eventoId,
        acao: d.acao, fase: d.fase, sistema: d.sistema, metodo: d.metodo, tiragemId: d.tiragemId, expiraEm: null,
        ...(d.metodoDetalhes ? { metodoDetalhes: d.metodoDetalhes } : {}),
        edicao: catalogo?.edicao || null, versaoCatalogo: catalogo?.versao || null, versaoArtes: catalogo?.versaoArtes || null,
        statusConsulta, somenteLeitura: bloqueada || statusConsulta !== 'EM_ANDAMENTO',
        cartas: d.cartas.map(c => ({ posicao: c.posicao, rotulo: c.rotulo, revelada: c.revelada,
            ...(c.revelada ? { carta: camposCarta(c.carta) } : {}) })) };
}
function catalogoPublico(c) {
    return { id: c.id, nome: c.nome, versao: c.versao, edicao: c.edicao, versaoArtes: c.versaoArtes,
        quantidade: c.quantidade, verso: c.verso, metodos: c.metodos.map(descreverMetodo),
        ...(c.arteTemporaria === undefined ? {} : { arteTemporaria: c.arteTemporaria }) };
}
async function carregar(tx, idConsulta) {
    const row = await tx.mesaAstral.findUnique({ where: { idConsulta } });
    if (!row) return null;
    const t = row.tiragemAtualId ? await tx.tiragemAstral.findUnique({ where: { id: row.tiragemAtualId } }) : null;
    const ordem = t ? await tx.cartaTiragemAstral.findMany({ where: { idTiragem: t.id }, orderBy: { ordem: 'asc' } }) : [];
    const posicoes = t ? await tx.posicaoMesaAstral.findMany({ where: { idTiragem: t.id }, orderBy: { posicao: 'asc' } }) : [];
    return { row, t, ordem, posicoes, motor: restaurar(row, t, ordem, posicoes) };
}
async function salvar(tx, antes, motor, catalogo, agora) {
    const t = motor.tiragemId;
    if (motor.acao === 'embaralhar') {
        const metodo = catalogo.metodos.find(m => m.id === motor.metodo);
        await tx.tiragemAstral.create({ data: { id: t, idConsulta: motor.idConsulta, abertaParaConsulta: motor.idConsulta,
            sistemaId: catalogo.id, edicaoId: catalogo.edicao, catalogoVersao: catalogo.versao, artesVersao: catalogo.versaoArtes,
            metodoId: motor.metodo, quantidade: metodo.quantidade, catalogo, fase: motor.fase, criadaEm: agora, encerradaEm: null } });
        await tx.cartaTiragemAstral.createMany({ data: motor.ordem.map((id, ordem) => ({ idTiragem: t, ordem,
            cartaId: id, metadados: catalogo.cartas.find(c => c.id === id) })) });
    } else if (motor.acao === 'distribuir') {
        await tx.posicaoMesaAstral.createMany({ data: motor.cartas.map((c, posicao) => ({ idTiragem: t, posicao,
            cartaId: c.id, rotulo: catalogo.metodos.find(m => m.id === motor.metodo).posicoes[posicao], revelada: false })) });
        await tx.tiragemAstral.update({ where: { id: t }, data: { fase: motor.fase } });
    } else if (motor.acao === 'revelar') {
        for (let i = 0; i < motor.cartas.length; i++) if (motor.cartas[i].revelada && !antes.posicoes[i].revelada)
            await tx.posicaoMesaAstral.update({ where: { idTiragem_posicao: { idTiragem: t, posicao: i } }, data: { revelada: true } });
    } else if (['encerrar', 'consulta_encerrada'].includes(motor.acao)) {
        await tx.tiragemAstral.update({ where: { id: t }, data: { fase: motor.fase, abertaParaConsulta: null, encerradaEm: agora } });
    }
    const r = await tx.mesaAstral.updateMany({ where: { idConsulta: motor.idConsulta, revisao: antes.row.revisao }, data: {
        revisao: motor.revisao, eventoId: motor.eventoId, acao: motor.acao, fase: motor.fase,
        catalogo, metodoId: motor.metodo, tiragemAtualId: t, atualizadoEm: agora } });
    exigir(r.count === 1, 'Conflito de revisão da mesa.');
}
module.exports = { uuid, exigir, carregar, salvar, restaurar, publico, catalogoPublico, validarTiragem, cartaPublica: camposCarta };
