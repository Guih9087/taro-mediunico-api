'use strict';
const { INT_MAX } = require('./limites');

function erroHttp(status, mensagem) {
    const erro = new Error(mensagem);
    erro.status = status;
    return erro;
}

function idPositivo(valor, nome = 'ID') {
    if (typeof valor !== 'number' && (typeof valor !== 'string' || !/^[0-9]+$/.test(valor))) {
        throw erroHttp(400, `${nome} inválido.`);
    }
    const numero = Number(valor);
    if (!Number.isSafeInteger(numero) || numero <= 0 || numero > INT_MAX) {
        throw erroHttp(400, `${nome} inválido.`);
    }
    return numero;
}

function texto(valor, campo, limite = 255, obrigatorio = false) {
    if (valor === undefined || valor === null) {
        if (obrigatorio) throw erroHttp(400, `${campo} é obrigatório.`);
        return undefined;
    }
    if (typeof valor !== 'string' || valor.trim().length > limite || (obrigatorio && !valor.trim())) {
        throw erroHttp(400, `${campo} inválido (máximo ${limite} caracteres).`);
    }
    return valor.trim();
}

function emailValido(valor) {
    const email = texto(valor, 'E-mail', 254, true).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw erroHttp(400, 'E-mail inválido.');
    return email;
}

function senhaValida(valor) {
    if (typeof valor !== 'string' || valor.length < 8 || valor.length > 128) {
        throw erroHttp(400, 'A senha deve conter de 8 a 128 caracteres.');
    }
    return valor;
}

function moedaEmCentavos(valor, { permitirZero = false, maximo = 100000 } = {}) {
    if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0 || valor > maximo) {
        throw erroHttp(400, 'Valor monetário inválido.');
    }
    const centavos = Math.round(valor * 100);
    if (!Number.isSafeInteger(centavos) || centavos > INT_MAX || Math.abs(valor * 100 - centavos) > 1e-7 || (!permitirZero && centavos < 1)) {
        throw erroHttp(400, 'Informe valor positivo com até duas casas decimais.');
    }
    return centavos;
}

function publicoCliente(cliente) {
    const { senha, ...dados } = cliente;
    return dados;
}

function publicoTarologo(tarologo, incluirEmail = false) {
    const { senha, email, ...dados } = tarologo;
    return incluirEmail ? { ...dados, email } : dados;
}

function apenasCampos(body, permitidos) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw erroHttp(400, 'Envie um objeto JSON válido.');
    const desconhecidos = Object.keys(body).filter(chave => !permitidos.includes(chave));
    if (desconhecidos.length) throw erroHttp(400, `Campos não permitidos: ${desconhecidos.join(', ')}.`);
}

module.exports = { erroHttp, idPositivo, texto, emailValido, senhaValida, moedaEmCentavos, publicoCliente, publicoTarologo, apenasCampos };
