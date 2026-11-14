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
        c.metodos.some(m => !m.id || !Number.isInteger(m.quantidade) || m.quantidade < 1 || m.quantidade > c.quantidade ||
            !Array.isArray(m.posicoes) || m.posicoes.length !== m.quantidade || m.posicoes.some(p => typeof p !== 'string'))) {
        throw Object.assign(new Error('Catálogo persistido inconsistente.'), { codigo: 'ESTADO_INVALIDO' });
    }
    return c;
}
module.exports = { selecionarCatalogo, validarCatalogo };
