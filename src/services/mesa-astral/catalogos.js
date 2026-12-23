'use strict';
const { obterSistema, lenormandAnterior } = require('./biblioteca');
// Arte é uma edição visual; as identidades das cartas pertencem ao sistema.
// Novas artes devem usar URLs versionadas, sem sobrescrever arquivos históricos.
function selecionarCatalogo(sistema, edicao) {
    if (sistema === 'tarot-marselha' && edicao === 'temporaria-v1') return structuredClone(require('./tarot-marselha'));
    const s = sistema === lenormandAnterior.id && edicao === 'svg-inicial' ? lenormandAnterior : obterSistema(sistema);
    const atual = s?.edicao || 'svg-inicial';
    if (!s || edicao !== undefined && edicao !== atual) throw Object.assign(new Error('Sistema ou edição indisponível.'), { codigo: 'SISTEMA_INVALIDO' });
    return structuredClone({ ...s, edicao: atual, versaoArtes: s.versaoArtes || '1' });
}
function metadadosCartaValidos(x, sistema) {
    if (sistema !== 'tarot-marselha') return Number.isInteger(x.numero);
    return (Number.isInteger(x.numero) && x.numero >= 1 && x.numero <= 21 || x.numero === null) &&
        (typeof x.numeracao === 'string' || x.numeracao === null) &&
        (x.categoria === 'arcano-maior' && x.naipe === null || x.categoria === 'arcano-menor' && ['paus','copas','espadas','ouros'].includes(x.naipe)) &&
        x.referenciaVisual && typeof x.referenciaVisual.edicao === 'string' && typeof x.referenciaVisual.versao === 'string' && typeof x.referenciaVisual.temporaria === 'boolean';
}
const imagensMarselha = new Set([obterSistema('tarot-marselha').verso, ...obterSistema('tarot-marselha').cartas.map(c => c.imagem)]);
// A URL publicada da primeira revisão permanece válida em snapshots persistidos.
imagensMarselha.add('/img/mesa-astral/tarot-marselha/vitral-celestial-v1/otimizadas/marselha-paus-09.webp');
function imagemLocal(p) {
    return typeof p === 'string' && (imagensMarselha.has(p) || /^\/img\/[a-zA-Z0-9/_-]+\.svg$/.test(p) ||
        /^\/img\/mesa-astral\/petit-lenormand\/vitral-celestial-v1\/otimizadas\/(?:verso|lenormand-(?:[1-9]|[12]\d|3[0-6]))\.webp$/.test(p));
}
function validarCatalogo(c) {
    if (!c || typeof c.id !== 'string' || !Number.isInteger(c.versao) || c.versao < 1 || typeof c.edicao !== 'string' ||
        typeof c.versaoArtes !== 'string' || !imagemLocal(c.verso) || !Array.isArray(c.cartas) || c.cartas.length !== c.quantidade ||
        new Set(c.cartas.map(x => x.id)).size !== c.quantidade || !Array.isArray(c.metodos) ||
        c.cartas.some(x => !x.id || typeof x.nome !== 'string' || !metadadosCartaValidos(x,c.id) || !imagemLocal(x.imagem) || typeof x.alternativa !== 'string') ||
        new Set(c.metodos.map(m => m.id)).size !== c.metodos.length ||
        (c.id === 'tarot-marselha' && (c.quantidade !== 78 || c.cartas.some(x => !x.id.startsWith('marselha-') || x.referenciaVisual.edicao !== c.edicao || x.referenciaVisual.versao !== c.versaoArtes) ||
            c.cartas.filter(x => x.categoria === 'arcano-maior').length !== 22 || c.cartas.filter(x => x.categoria === 'arcano-menor').length !== 56)) ||
        c.metodos.some(m => !metodoValido(m,c.quantidade,c.id) || (c.versao >= 2 || c.id === 'tarot-marselha') && (m.versao === undefined || m.regras === undefined))) {
        throw Object.assign(new Error('Catálogo persistido inconsistente.'), { codigo: 'ESTADO_INVALIDO' });
    }
    return c;
}
function metodoValido(m, limite = 36, sistema = 'petit-lenormand') {
    return !!m && typeof m.id === 'string' && !!m.id && typeof m.nome === 'string' &&
        Number.isInteger(m.quantidade) && m.quantidade >= 1 && m.quantidade <= limite &&
        (['unica','linha','grade-3x3'].includes(m.disposicao) ||
            sistema === 'petit-lenormand' && m.disposicao === 'grade-4x9' && m.id === 'mesa-real' && m.quantidade === 36 ||
            sistema === 'tarot-marselha' && m.disposicao === 'cruz' && m.id === 'marselha-cruz' && m.quantidade === 5) &&
        (m.disposicao !== 'unica' || m.quantidade === 1) && (m.disposicao !== 'grade-3x3' || m.quantidade === 9) &&
        Array.isArray(m.posicoes) && m.posicoes.length === m.quantidade && m.posicoes.every(p => typeof p === 'string' && p.length > 0) &&
        (m.versao === undefined || Number.isInteger(m.versao) && m.versao > 0) &&
        (m.regras === undefined || m.regras && m.regras.repeticaoNaTiragem === false && m.regras.invertidas === false &&
            m.regras.revelacao === 'individual' && m.regras.ordem === ({linha:'esquerda-para-direita',unica:'posicao-unica','grade-3x3':'linha-a-linha','grade-4x9':'linha-a-linha',cruz:'esquerda-direita-acima-abaixo-centro'})[m.disposicao] &&
            m.regras.interpretacao === (sistema === 'tarot-marselha' ? 'contextual-marselha' : 'contextual-pelo-tarologo'));
}
module.exports = { imagemLocal, selecionarCatalogo, validarCatalogo, metodoValido, metadadosCartaValidos };
