'use strict';

// Os arrays ainda são temporários; este serviço centraliza consultas entre perfis.
const { clientes } = require('../controllers/cliente.controller');
const { tarologos } = require('../controllers/tarologos.controller');
const { admins } = require('../controllers/admin.controller');

function encontrarPorEmail(email) {
    const emailNormalizado = email.toLowerCase();
    for (const [lista, tipo] of [[clientes, 'CLIENTE'], [tarologos, 'TAROLOGO'], [admins, 'ADMIN']]) {
        const usuario = lista.find(u => u.email.toLowerCase() === emailNormalizado);
        if (usuario) return { ...usuario, tipo };
    }
    return null;
}

function encontrarPorIdentidade(tipo, id) {
    const listas = { CLIENTE: clientes, TAROLOGO: tarologos, ADMIN: admins };
    const lista = listas[tipo];
    const usuario = lista?.find(u => u.id === id);
    return usuario ? { ...usuario, tipo } : null;
}

module.exports = { encontrarPorEmail, encontrarPorIdentidade };
