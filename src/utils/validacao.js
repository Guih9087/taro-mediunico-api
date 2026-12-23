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

function celularValido(valor) {
    if (typeof valor !== 'string' || valor.length > 32 || !/^\+?[\d ()-]+$/.test(valor.trim()))
        throw erroHttp(400, 'Informe o celular com DDD.');
    const numero = valor.replace(/[ ()-]/g, '');
    const partes = /^(?:\+?55)?([1-9]\d)(9\d{8})$/.exec(numero);
    if (!partes || !/^(1[1-9]|2[12478]|3[1-578]|4[1-69]|5[1345]|6[1-9]|7[134579]|8[1-9]|9[1-9])$/.test(partes[1]))
        throw erroHttp(400, 'Informe um celular brasileiro com DDD e nove dígitos.');
    return '+55' + partes[1] + partes[2];
}

function senhaValida(valor) {
    if (typeof valor !== 'string' || valor.length < 8 || Buffer.byteLength(valor) > 72) {
        throw erroHttp(400, 'Use ao menos 8 caracteres e no máximo 72 bytes na senha.');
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
    const { senha, acessoConta, ...dados } = cliente;
    return dados;
}

function publicoTarologo(tarologo, incluirEmail = false) {
    const { senha, email, acessoConta, ...dados } = tarologo;
    return incluirEmail ? { ...dados, email } : dados;
}

function apenasCampos(body, permitidos) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw erroHttp(400, 'Envie um objeto JSON válido.');
    const desconhecidos = Object.keys(body).filter(chave => !permitidos.includes(chave));
    if (desconhecidos.length) throw erroHttp(400, `Campos não permitidos: ${desconhecidos.join(', ')}.`);
}

module.exports = { celularValido, erroHttp, idPositivo, texto, emailValido, senhaValida, moedaEmCentavos, publicoCliente, publicoTarologo, apenasCampos };
