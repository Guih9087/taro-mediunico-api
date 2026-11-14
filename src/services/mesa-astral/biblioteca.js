'use strict';

// Cada sistema é dono de suas cartas, métodos, posições e regras.
// Não há interpretação temporal obrigatória para uma linha de três cartas.
const nomes = ['Cavaleiro', 'Trevo', 'Navio', 'Casa', 'Árvore', 'Nuvens', 'Cobra', 'Caixão',
    'Buquê', 'Foice', 'Chicote', 'Pássaros', 'Criança', 'Raposa', 'Urso', 'Estrelas',
    'Cegonha', 'Cachorro', 'Torre', 'Jardim', 'Montanha', 'Caminhos', 'Ratos', 'Coração',
    'Anel', 'Livro', 'Carta', 'Homem', 'Mulher', 'Lírios', 'Sol', 'Lua', 'Chave', 'Peixes', 'Âncora', 'Cruz'];
const lenormand = {
    id: 'petit-lenormand', nome: 'Baralho Cigano · Petit Lenormand', quantidade: 36,
    versao: 2, descricao: 'Conjunto tradicional de 36 cartas, com ilustrações vetoriais próprias.',
    verso: '/img/mesa-astral/verso.svg',
    cartas: nomes.map((nome, i) => ({ id: `lenormand-${i + 1}`, numero: i + 1, nome,
        imagem: `/img/mesa-astral/lenormand-${i + 1}.svg`, alternativa: `${i + 1} · ${nome}` })),
    metodos: [{ id: 'linha-tres', versao: 1, nome: 'Linha de três cartas', quantidade: 3, disposicao: 'linha',
        posicoes: ['Primeira carta', 'Segunda carta', 'Terceira carta'],
        descricao: 'Leitura em sequência; o tarólogo contextualiza as posições durante o atendimento.',
        regras: { repeticaoNaTiragem: false, invertidas: false, revelacao: 'individual', ordem: 'esquerda-para-direita', interpretacao: 'contextual-pelo-tarologo' } },
        { id: 'carta-unica', versao: 1, nome: 'Carta única', quantidade: 1, disposicao: 'unica',
            posicoes: ['Carta central'], descricao: 'Uma carta para a questão apresentada, contextualizada pelo tarólogo.',
            regras: { repeticaoNaTiragem: false, invertidas: false, revelacao: 'individual', ordem: 'posicao-unica', interpretacao: 'contextual-pelo-tarologo' } },
        { id: 'linha-cinco', versao: 1, nome: 'Linha de cinco cartas', quantidade: 5, disposicao: 'linha',
            posicoes: ['Primeira carta', 'Segunda carta', 'Terceira carta', 'Quarta carta', 'Quinta carta'],
            descricao: 'Cinco cartas em sequência; o tarólogo estabelece o contexto e as relações entre as posições.',
            regras: { repeticaoNaTiragem: false, invertidas: false, revelacao: 'individual', ordem: 'esquerda-para-direita', interpretacao: 'contextual-pelo-tarologo' } },
        { id: 'quadro-nove', versao: 1, nome: 'Quadro de nove cartas', quantidade: 9, disposicao: 'grade-3x3',
            posicoes: ['Superior esquerda', 'Superior centro', 'Superior direita', 'Centro esquerda', 'Centro', 'Centro direita', 'Inferior esquerda', 'Inferior centro', 'Inferior direita'],
            descricao: 'Grade de três linhas e três colunas, distribuída linha a linha. A carta central ocupa a quinta posição.',
            regras: { repeticaoNaTiragem: false, invertidas: false, revelacao: 'individual', ordem: 'linha-a-linha', interpretacao: 'contextual-pelo-tarologo' } }],
    regras: { repeticaoNaTiragem: false, invertidas: false, revelacao: 'individual',
        novaTiragem: 'encerrar-anterior', interpretacao: 'contextual-pelo-tarologo' }
};
function congelar(obj) {
    Object.values(obj).forEach(v => { if (v && typeof v === 'object') congelar(v); });
    return Object.freeze(obj);
}
const sistemas = congelar([lenormand, require('./tarot-marselha')]);
function obterSistema(id) { return sistemas.find(s => s.id === id); }
function descreverMetodo(m) {
    if (!m) return undefined;
    return { id: m.id, nome: m.nome, quantidade: m.quantidade, disposicao: m.disposicao,
        posicoes: [...m.posicoes], descricao: m.descricao,
        ...(m.versao === undefined ? {} : { versao: m.versao }),
        ...(m.regras === undefined ? {} : { regras: { repeticaoNaTiragem: m.regras.repeticaoNaTiragem,
            invertidas: m.regras.invertidas, revelacao: m.regras.revelacao, ordem: m.regras.ordem, interpretacao: m.regras.interpretacao } }) };
}
module.exports = { sistemas, obterSistema, descreverMetodo };
