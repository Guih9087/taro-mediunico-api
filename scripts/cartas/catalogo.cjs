'use strict';
// Somente biblioteca estática: não importa bootstrap, Prisma, ambiente ou serviços.
const { sistemas } = require('../../src/services/mesa-astral/biblioteca');
const lote = require('../../docs/cartas/modelos-v1.json');
function referencias() {
    const lista = [];
    for (const s of sistemas) {
        for (const c of s.cartas) {
            const modelo = lote.modelos.find(m => m.sistema === s.id && m.cartaId === c.id);
            lista.push({ sistema:s.id, cartaId:c.id, assetId:modelo?.assetId || c.id, nomeCanonico:c.nome,
                numero:c.numero, numeracao:c.numeracao === undefined ? String(c.numero) : c.numeracao, tipo:'frente' });
        }
        const m = lote.modelos.find(m => m.sistema === s.id && m.tipo === 'verso');
        lista.push({ sistema:s.id, cartaId:null, assetId:m.assetId, nomeCanonico:m.nomeCanonico, numero:null, numeracao:null, tipo:'verso' });
    }
    return lista;
}
function planejar(versao = 1) {
    if (!Number.isSafeInteger(versao) || versao < 1) throw Error('Versão deve ser inteiro positivo.');
    const edicao = `vitral-celestial-v${versao}`;
    return { versaoManifesto:1, edicao, ativarNaInterface:false, artes:referencias().map(r => {
        const modelo = lote.modelos.find(m => m.assetId === r.assetId);
        const arquivo = modelo ? require('node:path').posix.basename(modelo.mestrePlanejado).replace(/-v1\./,`-v${versao}.`) : `${r.assetId}-v${versao}.svg`;
        const base = `artes/cartas/${r.sistema}/${edicao}`;
        return { ...r, edicao, mestrePlanejado:`${base}/mestres/${arquivo}`, exportacaoPlanejada:`${base}/otimizadas/${arquivo}`,
            destinoFuturo:`public/img/mesa-astral/${r.sistema}/${edicao}/otimizadas/${arquivo}`,
            formatoPrevisto:'image/svg+xml', estado:'planned', aprovacao:'pending', revisaoAtual:null, revisoes:[] };
    }) };
}
module.exports = { referencias, planejar, lote };
