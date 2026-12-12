'use strict';

// Identidades da tradição de Marselha, independentes da edição artística.
// Mat sem número; Justiça VIII, Força XI; XIII sem título tradicional.
const romanos = ['I','II','III','IIII','V','VI','VII','VIII','VIIII','X','XI','XII','XIII','XIIII','XV','XVI','XVII','XVIII','XVIIII','XX','XXI'];
const maiores = [
    ['O Mago', 'Le Bateleur'], ['A Papisa', 'La Papesse'], ['A Imperatriz', "L’Impératrice"],
    ['O Imperador', "L’Empereur"], ['O Papa', 'Le Pape'], ['O Enamorado', "L’Amoureux"],
    ['O Carro', 'Le Chariot'], ['A Justiça', 'La Justice'], ['O Eremita', "L’Hermite"],
    ['A Roda da Fortuna', 'La Roue de Fortune'], ['A Força', 'La Force'], ['O Enforcado', 'Le Pendu'],
    ['Arcano sem nome', null], ['Temperança', 'Tempérance'], ['O Diabo', 'Le Diable'],
    ['A Casa de Deus', 'La Maison Dieu'], ['A Estrela', "L’Étoile"], ['A Lua', 'La Lune'],
    ['O Sol', 'Le Soleil'], ['O Julgamento', 'Le Jugement'], ['O Mundo', 'Le Monde']
];
const edicao = 'temporaria-v1';
const pasta = `/img/mesa-astral/tarot-marselha/${edicao}`;
function carta(chave, nome, numero, numeracao, categoria, naipe, extras = {}) {
    return { id: `marselha-${chave}`, numero, numeracao, nome, categoria, naipe, ...extras,
        imagem: `${pasta}/${chave}.svg`,
        alternativa: `${numeracao ? numeracao + ' · ' : ''}${nome} · representação temporária`,
        referenciaVisual: { edicao, versao: '1', temporaria: true } };
}
const cartas = [carta('maior-mat', 'O Louco · Le Mat', null, null, 'arcano-maior', null, { nomeTradicional: 'Le Mat' }),
    ...maiores.map(([nome, nomeTradicional], i) => carta(`maior-${String(i + 1).padStart(2,'0')}`, nome,
        i + 1, romanos[i], 'arcano-maior', null, { nomeTradicional }))];
for (const [naipe, nome] of [['paus','Paus'],['copas','Copas'],['espadas','Espadas'],['ouros','Ouros']]) {
    for (let n = 1; n <= 10; n++) cartas.push(carta(`${naipe}-${String(n).padStart(2,'0')}`,
        `${n === 1 ? 'Ás' : n} de ${nome}`, n, romanos[n - 1], 'arcano-menor', naipe, { figura: null }));
    for (const [chave, figura] of [['valete','Valete'],['cavaleiro','Cavaleiro'],['rainha','Rainha'],['rei','Rei']])
        cartas.push(carta(`${naipe}-${chave}`, `${figura} de ${nome}`, null, null, 'arcano-menor', naipe, { figura: chave }));
}
const metodos = [
    { id: 'marselha-carta-unica', nome: 'Carta única', quantidade: 1, disposicao: 'unica', posicoes: ['Carta da questão'],
        descricao: 'Uma carta entre os 78 arcanos. O tarólogo conduz a leitura da questão na tradição de Marselha.' },
    { id: 'marselha-linha-tres', nome: 'Linha de três cartas', quantidade: 3, disposicao: 'linha', posicoes: ['Primeiro arcano', 'Segundo arcano', 'Terceiro arcano'],
        descricao: 'Três arcanos lidos em relação. As posições são contextualizadas pelo tarólogo, sem atribuição temporal automática.' },
    { id: 'marselha-linha-cinco', nome: 'Linha de cinco cartas', quantidade: 5, disposicao: 'linha', posicoes: ['Primeiro arcano', 'Segundo arcano', 'Arcano central', 'Quarto arcano', 'Quinto arcano'],
        descricao: 'Cinco arcanos em sequência, com uma posição central. Relações e contexto são conduzidos pelo tarólogo na tradição de Marselha.' }
].map(m => ({ ...m, versao: 1, regras: { repeticaoNaTiragem: false, invertidas: false, revelacao: 'individual',
    ordem: m.disposicao === 'unica' ? 'posicao-unica' : 'esquerda-para-direita', interpretacao: 'contextual-marselha' } }));
module.exports = { id: 'tarot-marselha', nome: 'Tarot de Marselha', versao: 1, quantidade: 78,
    edicao, versaoArtes: '1', arteTemporaria: true,
    descricao: '22 arcanos maiores e 56 menores. Representações temporárias; edição artística própria em preparação.',
    verso: `${pasta}/verso.svg`, cartas, metodos,
    regras: { repeticaoNaTiragem: false, invertidas: false, revelacao: 'individual',
        novaTiragem: 'encerrar-anterior', interpretacao: 'contextual-marselha' } };
