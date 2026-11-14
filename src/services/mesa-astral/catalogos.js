'use strict';
const { obterSistema } = require('./biblioteca');
// Arte é uma edição visual; as identidades das cartas pertencem ao sistema.
// Novas artes devem usar URLs versionadas, sem sobrescrever arquivos históricos.
function selecionarCatalogo(sistema, edicao = 'svg-inicial') {
    const s = obterSistema(sistema);
    if (!s || edicao !== 'svg-inicial') throw Object.assign(new Error('Sistema ou edição indisponível.'), { codigo: 'SISTEMA_INVALIDO' });
    return structuredClone({ ...s, edicao: 'svg-inicial', versaoArtes: '1' });
}
function validarCatalogo(c) {
    const local = p => typeof p === 'string' && /^\/img\/[a-zA-Z0-9/_-]+\.svg$/.test(p);
    if (!c || typeof c.id !== 'string' || !Number.isInteger(c.versao) || c.versao < 1 || typeof c.edicao !== 'string' ||
        typeof c.versaoArtes !== 'string' || !local(c.verso) || !Array.isArray(c.cartas) || c.cartas.length !== c.quantidade ||
        new Set(c.cartas.map(x => x.id)).size !== c.quantidade || !Array.isArray(c.metodos) ||
        c.cartas.some(x => !x.id || typeof x.nome !== 'string' || !Number.isInteger(x.numero) || !local(x.imagem) || typeof x.alternativa !== 'string') ||
        new Set(c.metodos.map(m => m.id)).size !== c.metodos.length ||
        c.metodos.some(m => !metodoValido(m,c.quantidade) || c.versao >= 2 && (m.versao === undefined || m.regras === undefined))) {
        throw Object.assign(new Error('Catálogo persistido inconsistente.'), { codigo: 'ESTADO_INVALIDO' });
    }
    return c;
}
function metodoValido(m, limite = 36) {
    return !!m && typeof m.id === 'string' && !!m.id && typeof m.nome === 'string' &&
        Number.isInteger(m.quantidade) && m.quantidade >= 1 && m.quantidade <= limite &&
        ['unica','linha','grade-3x3'].includes(m.disposicao) &&
        (m.disposicao !== 'unica' || m.quantidade === 1) && (m.disposicao !== 'grade-3x3' || m.quantidade === 9) &&
        Array.isArray(m.posicoes) && m.posicoes.length === m.quantidade && m.posicoes.every(p => typeof p === 'string' && p.length > 0) &&
        (m.versao === undefined || Number.isInteger(m.versao) && m.versao > 0) &&
        (m.regras === undefined || m.regras && m.regras.repeticaoNaTiragem === false && m.regras.invertidas === false &&
            m.regras.revelacao === 'individual' && m.regras.ordem === ({linha:'esquerda-para-direita',unica:'posicao-unica','grade-3x3':'linha-a-linha'})[m.disposicao] &&
            m.regras.interpretacao === 'contextual-pelo-tarologo');
}
module.exports = { selecionarCatalogo, validarCatalogo, metodoValido };
