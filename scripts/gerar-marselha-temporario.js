'use strict';
// Apenas cartões tipográficos próprios de identificação, não ilustrações definitivas.
const fs = require('node:fs'), path = require('node:path');
const catalogo = require('../src/services/mesa-astral/tarot-marselha');
const raiz = path.resolve(__dirname, '..');
const xml = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;' })[c]);
function svg(c) {
    const maior = c.categoria === 'arcano-maior', cor = maior ? '#c5a666' : ({paus:'#b78869',copas:'#819eb5',espadas:'#aaa2c6',ouros:'#c5aa64'})[c.naipe];
    const palavras = c.nome.split(' '), linhas = [''];
    for (const p of palavras) { if ((linhas.at(-1) + ' ' + p).trim().length > 18) linhas.push(p); else linhas[linhas.length-1] = (linhas.at(-1) + ' ' + p).trim(); }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1240" viewBox="0 0 160 248" role="img" aria-label="${xml(c.alternativa)}">
<rect x="1" y="1" width="158" height="246" rx="10" fill="#141322" stroke="${cor}" stroke-width="2"/>
<rect x="8" y="8" width="144" height="232" rx="6" fill="none" stroke="${cor}" opacity=".55"/>
<g fill="${cor}" text-anchor="middle" font-family="Georgia,serif">
<text x="80" y="30" font-size="9">TAROT DE MARSELHA</text>
<text x="80" y="66" font-size="24">${xml(c.numeracao || (maior ? 'MAT' : 'CORTE'))}</text>
<path d="M80 82 112 114 80 146 48 114Z" fill="none" stroke="${cor}"/>
<circle cx="80" cy="114" r="15" fill="none" stroke="${cor}"/>
${linhas.map((l,i) => `<text x="80" y="${169+i*15}" font-size="12">${xml(l)}</text>`).join('\n')}
<text x="80" y="211" font-size="8">${maior ? 'ARCANO MAIOR' : 'ARCANO MENOR · ' + xml(c.naipe.toUpperCase())}</text>
<text x="80" y="228" font-size="7">REPRESENTAÇÃO TEMPORÁRIA</text>
</g></svg>\n`;
}
function executar() {
    const arquivos = [];
    for (const c of catalogo.cartas) {
        const arquivo = path.join(raiz, 'public', c.imagem);
        arquivos.push([arquivo, svg(c)]);
    }
    arquivos.push([path.join(raiz,'public',catalogo.verso), `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1240" viewBox="0 0 160 248"><rect x="1" y="1" width="158" height="246" rx="10" fill="#181628" stroke="#c5a666" stroke-width="2"/><rect x="9" y="9" width="142" height="230" rx="6" fill="none" stroke="#c5a666"/><g fill="none" stroke="#c5a666"><path d="m80 44 54 80-54 80-54-80Z"/><circle cx="80" cy="124" r="35"/><path d="M45 124h70M80 89v70"/></g><g text-anchor="middle" fill="#dbc18a" font-family="Georgia,serif"><text x="80" y="29" font-size="10">TAROT DE MARSELHA</text><text x="80" y="226" font-size="7">EDIÇÃO TEMPORÁRIA V1</text></g></svg>\n`]);
    // Verifica todos antes de escrever qualquer arquivo. Arte publicada é imutável.
    for (const [arquivo, conteudo] of arquivos) if (fs.existsSync(arquivo) && fs.readFileSync(arquivo,'utf8').replace(/\r\n/g,'\n') !== conteudo)
        throw new Error('ARTE_EXISTENTE_DIVERGENTE: crie uma nova edição; não sobrescreva URLs históricas.');
    for (const [arquivo, conteudo] of arquivos) if (!fs.existsSync(arquivo)) {
        fs.mkdirSync(path.dirname(arquivo), { recursive: true }); fs.writeFileSync(arquivo, conteudo);
    }
    console.log('78 representações tipográficas temporárias e verso de Marselha gerados.');
}
if (require.main === module) executar();
module.exports = { svg };
