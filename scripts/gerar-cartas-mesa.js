'use strict';
// Arte vetorial própria: nenhum download, fonte externa ou script embutido.
const fs = require('node:fs'), path = require('node:path');
const { sistemas } = require('../src/services/mesa-astral/biblioteca');
const pasta = path.join(__dirname, '../public/img/mesa-astral');
const desenhos = [
    '<path d="m48 110 15-28 22-5 19 20-3 28H59l-7 22m34-22 8 22m-5-50 3-28 16 8-2 22M64 82l-4-18 15-12 9 6-7 24"/><circle cx="80" cy="42" r="9"/>',
    '<path d="M80 133V90m0 17C43 116 38 89 53 83c-15-19 8-34 27-11 19-23 42-8 27 11 15 6 10 33-27 24Z"/>',
    '<path d="m36 117 15 21h60l16-21ZM80 48v69M75 55 48 104h27Zm10 0 32 49H85M32 148q12-10 24 0t24 0 24 0 24 0"/>',
    '<path d="m36 88 44-38 44 38M47 80v65h66V80M70 145v-35h20v35M56 91h12v13H56m36-13h12v13H92"/>',
    '<path d="M74 147V98m12 49V98M58 147h44M80 99 60 80m20 20 23-25"/><path d="M49 94c-23-9-11-35 1-35-4-29 41-36 48-13 29-6 38 28 21 37 7 24-20 32-37 17-14 14-35 7-33-6Z"/>',
    '<path d="M44 104c-24-11-9-35 7-32 2-29 43-32 50-3 29-9 40 30 14 35ZM60 129l-5 12m25-12-5 12m25-12-5 12"/>',
    '<path d="M105 63c-40-29-74 12-33 33 54 27 27 66-15 43-24-14 4-39 23-20 16 17-13 20-16 11M105 63l11 13-20 2ZM114 70l11-7m-1 0 2-8m-2 8 8 2"/>',
    '<path d="m63 48-19 30 13 69h46l13-69-19-30Zm0 0 11 21h15l8-21M80 83v39m-12-25h24"/>',
    '<path d="m55 94 20 56h12l20-56M81 114V67M65 118 49 79m49 39 15-39"/><circle cx="80" cy="58" r="15"/><circle cx="47" cy="72" r="13"/><circle cx="114" cy="72" r="13"/><path d="m69 128 24 6m-23 5 22-2"/>',
    '<path d="m65 145 14-92 8 1-14 92M84 56c37 0 51 28 42 49-3-28-25-32-45-28"/>',
    '<path d="m51 147 40-68 8 6-39 68M95 82c37-39-35-31-12-51m17 53c38-1 37-28 10-31M54 139l11 6"/>',
    '<path d="M35 111q5-33 28-22l19-17-2 23q18 14 3 28-22 25-48-12ZM56 102h1m31-23q12-28 29-12l14-6-6 18q9 22-8 29M33 143h95"/>',
    '<circle cx="80" cy="61" r="18"/><path d="M57 142V98q23-20 46 0v44M63 88l-19 26m54-26 18 26M71 142v14m18-14v14M70 64q10 10 20 0"/>',
    '<path d="m46 78 4-35 25 22h14l22-22 6 39-18 38H68ZM54 88l20 12 8 20 9-20 20-12M65 130q-40 22-21-23 13 24 54 12 28 20 7 32"/>',
    '<circle cx="54" cy="61" r="13"/><circle cx="106" cy="61" r="13"/><path d="M46 88q-7-45 34-45t34 45v43q-34 29-68 0Z"/><ellipse cx="80" cy="107" rx="22" ry="18"/><path d="m74 102 12 0-6 9Zm6 9v9M62 78h1m34 0h1"/>',
    '<path d="m80 43 12 35 36 1-29 22 10 35-29-21-29 21 10-35-29-22 36-1Zm-38 2v14m-7-7h14m67 70v14m-7-7h14"/>',
    '<path d="M69 123V72q2-26 23-26 18 0 17 15L88 72v30q5 37-33 22l-9-16m60-47 25 8-26 1M72 126l-8 26m20-26 11 26M78 91l-13 18"/>',
    '<path d="m49 71-6-20 26 6h22l26-6-6 20v51q-30 29-62 0ZM49 72l-14 32 15 5m60-37 15 32-15 5M65 82h1m29 0h1m-25 22h18l-9 10Zm9 10v14"/>',
    '<path d="M50 145h60l-8-67H58ZM53 78V49h12v14h10V49h12v14h10V49h12v29M73 145v-25a7 7 0 0 1 14 0v25M75 87h10v17H75"/>',
    '<path d="M36 147h88M44 147V90h72v57M36 90q44-51 88 0M52 90q28-36 56 0M54 99v42m17-42v42m18-42v42m17-42v42M80 60V41m-7 7h14"/>',
    '<path d="m28 143 45-91 28 51 13-21 22 61Zm30-61 14 10 13-14M45 143l14-22m54-3 13 25"/>',
    '<path d="M65 151V113L35 70l14-12 30 39 30-39 16 12-30 43v38M26 67l24-24m-17-2 17 2v18m60 0V43l17-2m-17 2 24 24"/>',
    '<path d="M102 126c-37 25-71 3-57-22 15-27 59-17 65 6 31 3 31 42 7 41M99 91l-5-15m10 20 12-13M40 112l-15-7m15 16-17 5"/><circle cx="65" cy="87" r="13"/><circle cx="96" cy="87" r="13"/><circle cx="103" cy="111" r="2"/>',
    '<path d="M80 143 39 100C4 59 57 35 80 70c23-35 76-11 41 30Z"/>',
    '<circle cx="80" cy="110" r="34"/><circle cx="80" cy="110" r="24"/><path d="m66 71-7-20 21-12 21 12-7 20Zm-7-20h42M80 39l-8 12 8 21 8-21Z"/>',
    '<path d="M80 68q-26-20-48-6v77q22-14 48 6 26-20 48-6V62q-22-14-48 6Zm0 0v77M43 78q13-4 25 3m-25 13q13-4 25 3m24-16q12-7 25-3m-25 19q12-7 25-3"/>',
    '<rect x="34" y="67" width="92" height="66" rx="5"/><path d="m35 70 45 38 45-38M35 130l31-34m59 34L94 96"/><circle cx="80" cy="108" r="9"/>',
    '<circle cx="80" cy="61" r="21"/><path d="M63 77v16l17 15 17-15V77M43 147v-31l20-23m34 0 20 23v31M80 108v39M61 51q22 8 35-6"/>',
    '<path d="M57 91q-12-59 23-52 35-7 23 52M63 57q17 15 34 0v12q-17 30-34 0ZM64 87l-21 27-8 34h90l-8-34-21-27M64 87q16 27 32 0"/>',
    '<path d="M80 147V85m0 18C35 89 41 64 45 55l25 22 10-35 10 35 25-22c4 9 10 34-35 48ZM80 128q-33 4-39-19 30-2 39 19Zm0-12q33 4 39-19-30-2-39 19Z"/>',
    '<circle cx="80" cy="97" r="28"/><path d="M80 42v16m0 78v16M25 97h16m78 0h16M41 58l12 12m55 55 12 12M41 136l12-12m55-55 12-12M70 96h1m18 0h1m-22 13q12 13 24 0"/>',
    '<path d="M101 45C44 28 16 111 68 140q26 14 48-8-70 3-15-87Z"/><path d="m111 73 4 11 12 1-9 7 3 11-10-7-10 7 3-11-9-7 12-1Z"/>',
    '<circle cx="65" cy="75" r="27"/><circle cx="65" cy="75" r="12"/><path d="m84 95 40 40-9 9-40-40m21 11 9-9m1 19 9-9"/>',
    '<path d="M34 80q33-39 67 0-34 39-67 0Zm67 0 23-20v40ZM126 126q-33-39-67 0 34 39 67 0Zm-67 0-23-20v40Z"/><circle cx="49" cy="78" r="2"/><circle cx="111" cy="124" r="2"/>',
    '<circle cx="80" cy="53" r="12"/><path d="M80 65v83M59 81h42M37 111q3 36 43 37 40-1 43-37m-86 0-4 19m4-19 18 6m68-6 4 19m-4-19-18 6"/>',
    '<path d="M69 42h22v37h30v22H91v49H69v-49H39V79h30Z"/>'
];
fs.mkdirSync(pasta, { recursive: true });
function moldura(conteudo, titulo, rodape = '') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 248" role="img"><title>${titulo}</title><defs><linearGradient id="papel" x2="1" y2="1"><stop stop-color="#fff7e4"/><stop offset="1" stop-color="#dfcda5"/></linearGradient></defs><rect width="160" height="248" rx="10" fill="url(#papel)"/><rect x="7" y="7" width="146" height="234" rx="7" fill="none" stroke="#987645"/><rect x="12" y="12" width="136" height="224" rx="5" fill="none" stroke="#987645" stroke-width=".5"/>${conteudo}${rodape}</svg>\n`;
}
sistemas[0].cartas.forEach((c, i) => {
    const arte = `<text x="80" y="30" text-anchor="middle" font-family="Georgia,serif" font-size="13" fill="#72512e">${c.numero.toString().padStart(2, '0')}</text><circle cx="80" cy="97" r="62" fill="#f8edd0" opacity=".65"/><g transform="translate(0 8)" stroke="#5c493b" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none">${desenhos[i]}</g>`;
    const texto = `<path d="M42 190h76m-45 7 7 6 7-6" fill="none" stroke="#987645"/><text x="80" y="223" text-anchor="middle" font-family="Georgia,serif" font-size="15" fill="#4c3829">${c.nome}</text>`;
    fs.writeFileSync(path.join(pasta, `lenormand-${i + 1}.svg`), moldura(arte, c.alternativa, texto));
});
fs.writeFileSync(path.join(pasta, 'verso.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 248"><title>Verso · Mesa Astral</title><defs><pattern id="estrelas" width="24" height="24" patternUnits="userSpaceOnUse"><path d="m12 7 2 5-2 5-2-5Z" fill="#bca076" opacity=".3"/></pattern><radialGradient id="fundo"><stop stop-color="#493455"/><stop offset="1" stop-color="#221b32"/></radialGradient></defs><rect width="160" height="248" rx="10" fill="url(#fundo)"/><rect x="7" y="7" width="146" height="234" rx="7" fill="url(#estrelas)" stroke="#ba9b65"/><rect x="13" y="13" width="134" height="222" rx="5" fill="none" stroke="#ba9b65" stroke-width=".5"/><g fill="none" stroke="#d2b77f"><circle cx="80" cy="124" r="44"/><circle cx="80" cy="124" r="37"/><path d="m80 81 10 32 33 11-33 11-10 32-10-32-33-11 33-11Zm0-47v28m-8-14h16m-8 152v-28m-8 14h16"/></g></svg>\n`);
