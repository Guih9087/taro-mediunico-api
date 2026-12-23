'use strict';
const { PNG } = require('pngjs');
const { erroHttp } = require('../../utils/validacao');
const { hash } = require('./termos');
const tipos = ['documento', 'selfie', 'foto'];
const limite = 512 * 1024;

// A lista fechada também rejeita metadados, conteúdo extra e arquivos reais.
// Duas variantes por item permitem repetir o fluxo de correção.
function gerar(tipo, variante) {
    const width = tipo === 'documento' ? 300 : 200, height = 200;
    const imagem = new PNG({ width, height });
    const cor = [[38, 95, 130], [113, 65, 147], [38, 128, 104]][tipos.indexOf(tipo)];
    function bloco(x, y, w, h, rgb) {
        for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++)
            imagem.data.set(rgb, (j * width + i) * 4);
    }
    bloco(0, 0, width, height, [...cor, 255]);
    const tinta = [248, 240, 221, 255], meio = width === 300 ? 70 : 100;
    bloco(meio - 25, 40, 50, 55, tinta);
    bloco(meio - 45, 105, 90, 48, tinta);
    if (tipo === 'documento') for (const y of [50, 80, 110]) bloco(140, y, 135, 10, tinta);
    bloco(12, 174, variante * 65, 12, tinta);
    return PNG.sync.write(imagem);
}
const amostras = new Map(tipos.map(tipo => [tipo, [gerar(tipo, 1), gerar(tipo, 2)]]));
function amostra(tipo, variante) {
    const bytes = amostras.get(tipo)?.[Number(variante) - 1];
    if (!bytes) throw erroHttp(404, 'Amostra indisponível.');
    return bytes;
}
function validarImagem(tipo, bytes) {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > limite) throw erroHttp(413, 'Tamanho inválido.');
    if (!amostras.get(tipo)?.some(b => b.equals(bytes))) throw erroHttp(422, 'Use o PNG de simulação deste item.');
    const imagem = PNG.sync.read(bytes, { checkCRC: true });
    if (imagem.width !== (tipo === 'documento' ? 300 : 200) || imagem.height !== 200)
        throw erroHttp(422, 'Dimensões inválidas.');
    return { conteudo: bytes, hash: hash(bytes) };
}
module.exports = { tipos, limite, amostra, validarImagem };
