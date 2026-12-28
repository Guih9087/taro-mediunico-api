'use strict';
const { isDeepStrictEqual } = require('node:util');
const { erroHttp } = require('../../utils/validacao');
const { tipos } = require('./arquivos');
const { sistemas } = require('../mesa-astral/biblioteca');

const campos = { nomeCompleto: 150, nomeProfissional: 100, apresentacao: 2000, experiencia: 2000, baralhos: 400 };
const permitidos = [...Object.keys(campos), 'especialidade', 'valorMinuto', 'valorConsulta', ...tipos];
const decisoes = ['CORRECAO', 'RECUSADO', 'APROVADO'];
const selecao = {
    envios: { orderBy: { revisao: 'asc' } },
    eventos: { where: { acao: { in: decisoes } }, orderBy: { id: 'asc' }, include: { orientacao: true } }
};

function itensSolicitados(body) {
    const itens = Object.hasOwn(body, 'itens') ? body.itens : [body.item];
    if (!Array.isArray(itens) || !itens.length || itens.length > permitidos.length || itens.some(i => !permitidos.includes(i)))
        throw erroHttp(422, 'Selecione os itens para correção.');
    return [...new Set(itens)];
}
function orientacao(c) {
    if (!['CORRECAO', 'RECUSADO'].includes(c.estado)) return { itens: [], motivo: null };
    return c.eventos.at(-1)?.orientacao ?? { itens: c.item ? [c.item] : [], motivo: c.motivo };
}
function versao(c, revisao, enviadoEm) {
    const { usuarioId, nomeProfissional, apresentacao, experiencia, baralhos, assinaturaId } = c;
    const { especialidade, valorMinutoCentavos, valorConsultaCentavos } = c.usuario.perfilTarologo;
    const textos = c.assinaturas.find(a => a.id === assinaturaId)?.comprovante?.textos;
    return { usuarioId, revisao, enviadoEm,
        perfil: { ...(c.usuario.perfilTarologo.oferta && { oferta:c.usuario.perfilTarologo.oferta }), nomeProfissional, apresentacao, experiencia, baralhos, especialidade, valorMinutoCentavos, valorConsultaCentavos },
        arquivos: Object.fromEntries(c.arquivos.map(a => [a.tipo, a.hash])),
        assinaturaId, versaoTermos: textos?.termos.versao ?? null, versaoAviso: textos?.aviso.versao ?? null };
}
// A última submissão antiga está bloqueada para edição enquanto ENVIADO.
// Não atribuir a ela uma data inferida nem reconstruir aprovações antigas.
function ultimo(c) {
    if (c.estado === 'ENVIADO' && !c.envios.length) return versao(c, c.revisao, null);
    return c.envios.at(-1);
}
function conferirEnvio(c) {
    const envio = ultimo(c);
    const { expurgadoEm, ...gravado } = envio;
    if (expurgadoEm || !isDeepStrictEqual(gravado, versao(c, c.revisao, envio.enviadoEm)))
        throw erroHttp(409, 'O conteúdo diverge da revisão enviada. Reabra a ficha.');
    return envio;
}
function nomePrivado(c, envio) {
    if (envio.expurgadoEm) return null;
    return c.assinaturas.find(a => a.id === envio.assinaturaId)?.comprovante?.nomeCompleto ?? null;
}
const normalizar = s => (s ?? '').normalize('NFC').trim().replace(/\s+/gu, ' ');
const aliases = new Map();
for (const { id, nome } of sistemas) {
    const outros = id === 'petit-lenormand' ? ['cigano', 'baralho cigano', 'petit lenormand'] : ['marselha'];
    for (const valor of [id, nome, ...outros]) aliases.set(valor.toLowerCase(), id);
}
function selecoes(valor, baralhos) {
    const lista = [valor].flat().flatMap(v => (v || '').split(/[,;\n]/))
        .map(v => normalizar(v).toLowerCase()).filter(Boolean)
        .map(v => baralhos ? aliases.get(v) || v : v);
    return [...new Set(lista)].sort();
}
function mudou(item, atual, original) {
    if (tipos.includes(item)) return Boolean(atual.arquivos[item]) && atual.arquivos[item] !== original.arquivos[item];
    if (item === 'valorMinuto' || item === 'valorConsulta')
        return atual.perfil[item + 'Centavos'] !== original.perfil[item + 'Centavos'];
    if (item === 'baralhos' || item === 'especialidade') {
        const ler = v => selecoes(v.perfil[item], item === 'baralhos');
        return !isDeepStrictEqual(ler(atual), ler(original));
    }
    const ler = v => normalizar(item === 'nomeCompleto' ? v.nomeCompleto : v.perfil[item]);
    return ler(atual) !== ler(original);
}
function pendentes(c) {
    if (c.estado !== 'CORRECAO') return [];
    const base = ultimo(c);
    // Correções abertas antes da migração exigem conferência manual no reenvio.
    if (!base) return [];
    const original = { ...base, nomeCompleto: nomePrivado(c, base) };
    const atual = { ...versao(c, c.revisao, null), nomeCompleto: c.nomeCompleto };
    return orientacao(c).itens.filter(item => !mudou(item, atual, original));
}
function historico(c, admin = false) {
    const envios = new Map(c.envios.map(e => [e.revisao, e]));
    const eventos = new Map(c.eventos.map(e => [e.revisao, e]));
    const revisoes = [...new Set([...envios.keys(), ...eventos.keys()])].sort((a, b) => a - b);
    return revisoes.map((revisao, i) => {
        const envio = envios.get(revisao), evento = eventos.get(revisao);
        const pedido = evento?.orientacao ?? (evento && evento === c.eventos.at(-1) ? orientacao(c) : null);
        const seguinte = envios.get(revisoes[i + 1]);
        // O expurgo de um abandono encerra o ciclo antes de um eventual novo cadastro.
        const abandonada = envio?.perfil === null && seguinte?.enviadoEm > envio.expurgadoEm;
        const proxima = evento?.acao === 'CORRECAO' && !abandonada ? seguinte : null;
        return { revisao, enviadoEm: envio?.enviadoEm ?? null, legado: !envio?.enviadoEm,
            ...(admin && { consultavel: Boolean(envio?.perfil), revisorId: evento?.revisorId ?? null }),
            decisao: evento?.acao ?? null, decididoEm: evento?.criadoEm ?? null,
            itens: pedido?.itens ?? [], motivo: pedido?.motivo ?? null,
            ...(evento?.acao === 'CORRECAO' && {
                situacao: proxima ? 'REENVIADA' : c.estado === 'CORRECAO' && i === revisoes.length - 1 ? 'PENDENTE' : 'SEM_REGISTRO',
                reenviadoEm: proxima?.enviadoEm ?? null, revisaoReenvio: proxima?.revisao ?? null,
                resultado: proxima ? eventos.get(proxima.revisao)?.acao ?? 'ENVIADO' : null
            }) };
    });
}
function ficha(c, docs, revisao) {
    if (c.estado === 'RASCUNHO') throw erroHttp(403, 'Aguarde o envio para revisão.');
    const atual = ultimo(c);
    const envio = revisao === undefined || revisao === atual?.revisao ? atual : c.envios.find(e => e.revisao === revisao);
    const comum = { usuarioId: c.usuarioId, estado: c.estado, historico: historico(c, true), ...orientacao(c) };
    if (!envio?.perfil) {
        if (revisao !== undefined) throw erroHttp(404, 'Revisão indisponível.');
        return { ...comum, legado: true, semFicha: true, revisao: null };
    }
    const { valorMinutoCentavos, valorConsultaCentavos, ...perfil } = envio.perfil;
    const assinatura = c.assinaturas.find(a => a.id === envio.assinaturaId);
    const arquivos = Object.keys(envio.arquivos);
    const indisponiveis = arquivos.filter(t => !envio.arquivos[t] || envio.arquivos[t] !== atual.arquivos[t]);
    return { ...comum, ...perfil, revisao: envio.revisao, enviadoEm: envio.enviadoEm, legado: !envio.enviadoEm,
        atual: envio === atual, valorMinuto: valorMinutoCentavos / 100, valorConsulta: valorConsultaCentavos / 100,
        nomeCompleto: nomePrivado(c, envio), arquivos, indisponiveis,
        comprovanteDisponivel: Boolean(assinatura?.comprovante),
        assinaturaValida: Boolean(assinatura?.comprovante?.aceite && assinatura.comprovante.ciencia &&
            assinatura.comprovante.textos.versao === docs.versao),
        assinadoEm: assinatura?.assinadoEm ?? null, comprovanteId: envio.assinaturaId,
        versaoTermos: envio.versaoTermos, versaoAviso: envio.versaoAviso };
}
module.exports = { campos, selecao, itensSolicitados, orientacao, versao, conferirEnvio, mudou, pendentes, historico, ficha };
