'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { referencias } = require('./catalogo.cjs');
const { sha, dimensoesVitral, verificarArquivo } = require('./arquivos.cjs');

function verificarMestre(r, raiz, pasta, origens) {
    assert.ok(r.origem.startsWith(pasta) && /^[\p{L}\d -]+(?:\/[\p{L}\d -]+)*\.png$/u.test(r.origem.slice(pasta.length)), `Origem inválida: ${r.origem}`);
    assert.ok(!origens.has(r.origem.toLowerCase()), `Origem repetida: ${r.origem}`);
    origens.add(r.origem.toLowerCase());
    const mestre = path.resolve(raiz, r.origem);
    assert.equal(fs.realpathSync.native(mestre), mestre, `Caminho redirecionado: ${r.origem}`);
    const bytes = fs.readFileSync(mestre);
    assert.equal(sha(bytes), r.sha256, `SHA-256 do original: ${r.origem}`);
    assert.deepEqual(dimensoesVitral(bytes, '.png', false), [1024,1536]);
}

function validarImportacao(registros, raiz) {
    raiz = fs.realpathSync.native(raiz);
    const origens = new Set();
    const esperados = referencias();
    assert.equal(registros.length, esperados.length, 'Quantidade de artes importadas divergente');
    for (const { sistema, cartaId, nomeCanonico } of esperados) {
        const r = registros.find(a => a.sistema === sistema && a.cartaId === cartaId);
        assert.ok(r, `Importação ausente: ${sistema}/${cartaId || 'verso'}`);
        assert.equal(r.nome, nomeCanonico);
        const cigano = sistema === 'petit-lenormand';
        const catalogo = require('../../src/services/mesa-astral/biblioteca').obterSistema(sistema);
        const ativa = catalogo.edicao === 'vitral-celestial-v1';
        assert.equal(r.publicacao, ativa ? 'ativa' : 'preparada');
        assert.ok(['identidade-conferida','revisar-bastoes'].includes(r.conferencia));
        if (ativa) assert.equal(r.conferencia, 'identidade-conferida');
        const pasta = cigano ? 'img/Tarot cigano/' : 'img/Tarot marselha/';
        verificarMestre(r, raiz, pasta, origens);
        assert.deepEqual(r.dimensoes, [1024,1536]);
        if (r.anterior) {
            verificarMestre(r.anterior, raiz, pasta, origens);
            const baseAnterior = cartaId === 'marselha-paus-09' ? 'public/img/mesa-astral' : 'artes/cartas';
            assert.equal(r.anterior.exportacao, `${baseAnterior}/${sistema}/vitral-celestial-v1/otimizadas/${cartaId}.webp`);
            verificarArquivo(raiz, r.anterior.exportacao, r.anterior.sha256Web, { perfil: 'vitral-2x3', exportacao: true });
        }
        if (ativa) assert.equal(r.exportacao, 'public' + (cartaId ? catalogo.cartas.find(c => c.id === cartaId).imagem : catalogo.verso));
        if (!ativa) assert.equal(r.exportacao, `artes/cartas/${sistema}/vitral-celestial-v1/otimizadas/${cartaId || 'verso'}.webp`);
        const web = verificarArquivo(raiz, r.exportacao, r.sha256Web, { perfil: 'vitral-2x3', exportacao: true });
        assert.deepEqual(web.dimensoes, r.dimensoesWeb);
    }
    return { originais: registros.length, mestresAnteriores: origens.size - registros.length, exportacoes: registros.length,
        ativas: registros.filter(r => r.publicacao === 'ativa').length,
        revisar: registros.filter(r => r.conferencia === 'revisar-bastoes').map(r => r.cartaId) };
}
module.exports = { validarImportacao };
