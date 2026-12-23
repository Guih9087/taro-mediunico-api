'use strict';

const { clientes } = require('../controllers/cliente.controller');
const { tarologos } = require('../controllers/tarologos.controller');
const { admins } = require('../controllers/admin.controller');

function proximoId() {
    return Math.max(0, ...clientes.map(c => c.id), ...tarologos.map(t => t.id)) + 1;
}

function profissionalDoCliente(id) {
    return tarologos.find(t => t.clienteId === id);
}

function candidatar(id) {
    const cliente = clientes.find(c => c.id === id && c.ativo !== false);
    if (!cliente || profissionalDoCliente(id)) return;
    // As duas listas antigas de demonstração têm IDs sobrepostos. O vínculo é explícito.
    const t = { id: tarologos.some(p => p.id === id) ? proximoId() : id, tipo: 'TAROLOGO',
        nome: '', especialidade: '', bio: '', valorConsulta: 0, valorMinuto: 0,
        disponivel: false, status: 'PENDENTE' };
    Object.defineProperties(t, {
        clienteId: { value: id },
        email: { get: () => cliente.email },
        ativo: { get: () => cliente.ativo !== false }
    });
    tarologos.push(t);
}

function contaDaSessao(tipo, id) {
    const listas = { CLIENTE: clientes, TAROLOGO: tarologos, ADMIN: admins };
    const u = listas[tipo]?.find(u => u.id === id);
    return u?.clienteId ? contaDaSessao('CLIENTE', u.clienteId) : u;
}

function encontrarPorIdentidade(tipo, id) {
    const u = contaDaSessao(tipo, id);
    if (!u) return null;
    if (tipo === 'TAROLOGO' && u.tipo !== tipo) return encontrarPorIdentidade('CLIENTE', u.id);
    const t = tipo === 'TAROLOGO' ? u : tipo === 'CLIENTE' ? profissionalDoCliente(id) : null;
    return { ...u, tipo, ativo: u.ativo !== false,
        perfilTarologo: t && { usuarioId: t.id, status: t.status },
        cadastroProfissional: t && { nomeProfissional: t.nome, estado: t.status === 'PENDENTE' ? 'RASCUNHO' : t.status } };
}
function encontrarPorEmail(email) {
    for (const [lista, tipo] of [[clientes, 'CLIENTE'], [tarologos, 'TAROLOGO'], [admins, 'ADMIN']]) {
        const usuario = lista.find(u => u.email.toLowerCase() === email.toLowerCase());
        if (usuario) return encontrarPorIdentidade(tipo, usuario.id);
    }
    return null;
}

function contas() {
    return [...clientes, ...tarologos.filter(t => !t.clienteId), ...admins];
}
module.exports = { contaDaSessao, contas, encontrarPorEmail, encontrarPorIdentidade, candidatar, profissionalDoCliente, proximoId };
