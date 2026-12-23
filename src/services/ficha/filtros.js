'use strict';
const { apenasCampos, erroHttp, idPositivo } = require('../../utils/validacao');
function opcao(valor, opcoes) {
    if (valor === undefined) return opcoes[0];
    if (!opcoes.includes(valor)) throw erroHttp(400, 'Filtro inválido.');
    return valor;
}
function pagina(query, campos = []) {
    apenasCampos(query, ['pagina', 'limite', ...campos]);
    const numero = idPositivo(query.pagina ?? 1), take = idPositivo(query.limite ?? 10);
    if (numero > 10000 || take > 50) throw erroHttp(400, 'Paginação inválida.');
    return { skip: (numero - 1) * take, take };
}
// Intervalo semiaberto, com limites convertidos pelo navegador no fuso em que exibe as datas.
function periodo({ inicio, fim }) {
    function data(v) {
        const d = new Date(v);
        if (typeof v !== 'string' || !Number.isFinite(+d) || d.toISOString() !== v || d.getUTCFullYear() < 1000 ||
            d.getUTCFullYear() > 9999) throw erroHttp(400, 'Data inválida.');
        return d;
    }
    const filtro = {};
    if (inicio !== undefined) filtro.gte = data(inicio);
    if (fim !== undefined) filtro.lt = data(fim);
    if (filtro.gte >= filtro.lt) throw erroHttp(400, 'Confira o período.');
    return filtro;
}
module.exports = { pagina, periodo, opcao };
