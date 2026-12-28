'use strict';
const { sistemas } = require('./mesa-astral/biblioteca');
const { apenasCampos, erroHttp } = require('../utils/validacao');

const opcoes = {
    idiomas: ['Português','Espanhol','Inglês','Francês','Italiano','Alemão','Japonês','Mandarim','Libras','Árabe'],
    areas: ['Relacionamentos','Carreira','Autoconhecimento','Espiritualidade','Família','Ciclos de vida','Decisões'],
    metodos: sistemas.flatMap(s => s.metodos.map(m => ({
        id: s.id + '/' + m.id, nome: s.nome + ' · ' + m.nome
    })))
};
function validar(dados, baralhos) {
    apenasCampos(dados,['anos','idiomas','areas','metodos']);
    const { anos } = dados;
    if (anos !== null && (!Number.isInteger(anos) || anos < 0 || anos > 100))
        throw erroHttp(422,'Informe anos completos entre 0 e 100 ou deixe em branco.');
    const resultado = { anos };
    for (const chave of Object.keys(opcoes)) {
        const lista = dados[chave];
        const permitidos = opcoes[chave].map(v => v.id || v);
        if (!Array.isArray(lista) || lista.length > permitidos.length ||
            new Set(lista).size !== lista.length || lista.some(v => !permitidos.includes(v)))
            throw erroHttp(422,'Confira os idiomas, as áreas e os métodos selecionados.');
        resultado[chave] = permitidos.filter(v => lista.includes(v));
    }
    if (baralhos !== undefined) {
        const atuais = (baralhos || '').toLowerCase().split(/[,;\n]/).map(x=>x.trim());
        for (const s of sistemas) {
            const nomes = [s.nome,s.id,...(s.id==='petit-lenormand'?['Cigano','Baralho Cigano','Petit Lenormand']:['Marselha'])];
            if (resultado.metodos.some(k=>k.startsWith(s.id+'/')) && !nomes.some(v=>atuais.includes(v.toLowerCase())))
                throw erroHttp(422,'Selecione também o baralho ' + s.nome + '.');
        }
    }
    return resultado;
}
module.exports = { opcoes, validar };
