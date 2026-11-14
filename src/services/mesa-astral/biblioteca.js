'use strict';

// Cada sistema é dono de suas cartas, métodos, posições e regras.
// Não há interpretação temporal obrigatória para uma linha de três cartas.
const nomes = ['Cavaleiro', 'Trevo', 'Navio', 'Casa', 'Árvore', 'Nuvens', 'Cobra', 'Caixão',
    'Buquê', 'Foice', 'Chicote', 'Pássaros', 'Criança', 'Raposa', 'Urso', 'Estrelas',
    'Cegonha', 'Cachorro', 'Torre', 'Jardim', 'Montanha', 'Caminhos', 'Ratos', 'Coração',
    'Anel', 'Livro', 'Carta', 'Homem', 'Mulher', 'Lírios', 'Sol', 'Lua', 'Chave', 'Peixes', 'Âncora', 'Cruz'];
const lenormand = {
    id: 'petit-lenormand', nome: 'Baralho Cigano · Petit Lenormand', quantidade: 36,
    versao: 1, descricao: 'Conjunto tradicional de 36 cartas, com ilustrações vetoriais próprias.',
    verso: '/img/mesa-astral/verso.svg',
    cartas: nomes.map((nome, i) => ({ id: `lenormand-${i + 1}`, numero: i + 1, nome,
        imagem: `/img/mesa-astral/lenormand-${i + 1}.svg`, alternativa: `${i + 1} · ${nome}` })),
    metodos: [{ id: 'linha-tres', nome: 'Linha de três cartas', quantidade: 3, disposicao: 'linha',
        posicoes: ['Primeira carta', 'Segunda carta', 'Terceira carta'],
        descricao: 'Leitura em sequência; o tarólogo contextualiza as posições durante o atendimento.' }],
    regras: { repeticaoNaTiragem: false, invertidas: false, revelacao: 'individual',
        novaTiragem: 'encerrar-anterior', interpretacao: 'contextual-pelo-tarologo' }
};
function congelar(obj) {
    Object.values(obj).forEach(v => { if (v && typeof v === 'object') congelar(v); });
    return Object.freeze(obj);
}
const sistemas = congelar([lenormand]);
function obterSistema(id) { return sistemas.find(s => s.id === id); }
module.exports = { sistemas, obterSistema };
