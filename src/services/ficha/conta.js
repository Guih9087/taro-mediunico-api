'use strict';
const { mascararEmail } = require('../admin-usuarios.service');
const { nomeProfissional } = require('../perfis.service');
const { apenasCampos } = require('../../utils/validacao');

const verificacoes = { emailVerificadoEm: true, celularVerificadoEm: true };
const selecaoContato = { email: true, acessoConta: { select: {
    ...verificacoes, celular: true, celularInformado: true
} } };
function identidade(u) {
    const c = u.cadastroProfissional;
    // Os campos editáveis de uma candidatura nunca servem de identidade.
    const publico = c?.estado === 'APROVADO' || (!c && u.perfilTarologo?.status === 'APROVADO');
    const profissional = publico ? nomeProfissional(u) : null;
    return { nomeExibicao: u.tipo === 'CLIENTE' ? u.nome : profissional, nomeProfissional: profissional,
        foto: publico && u.ativo && u.perfilTarologo?.status === 'APROVADO' && c?.arquivos?.length ?
            '/tarologos/' + u.id + '/foto' : null };
}
async function resumo({ tx, id, query, revisaoPermitida }) {
    apenasCampos(query, []);
    const u = await tx.usuario.findUnique({ where: { id }, select: { id: true, nome: true, tipo: true, ativo: true,
        criadoEm: true, saldoCentavos: true, perfilTarologo: { select: { status: true } },
        cadastroProfissional: { select: { estado: true, nomeProfissional: true,
            arquivos: { where: { tipo: 'foto', hash: { not: null } }, select: { tipo: true } } } },
        _count: { select: { consultasCliente: true, consultasTarologo: true } } } });
    const notas = await tx.avaliacao.aggregate({ where: { idTarologo: id }, _avg: { nota: true }, _count: true });
    return { id, ...identidade(u), cliente: u.tipo === 'CLIENTE', profissional: Boolean(u.perfilTarologo),
        ativo: u.ativo, situacao: u.perfilTarologo?.status ?? null, candidatura: u.cadastroProfissional?.estado ?? null,
        criadoEm: u.criadoEm, consultas: u._count.consultasCliente + u._count.consultasTarologo,
        mediaRecebida: notas._avg.nota, avaliacoes: notas._count, revisaoPermitida,
        saldoCentavos: u.tipo === 'CLIENTE' ? u.saldoCentavos : null };
}
function verificacao(a) {
    return { emailVerificadoEm: a?.emailVerificadoEm ?? null, celularVerificadoEm: a?.celularVerificadoEm ?? null };
}
async function dados({ tx, id, query }) {
    apenasCampos(query, []);
    const u = await tx.usuario.findUnique({ where: { id }, select: { ...selecaoContato, atualizadoEm: true } });
    const telefone = u.acessoConta?.celular || u.acessoConta?.celularInformado;
    return { email: mascararEmail(u.email), telefone: telefone ? '••••• ' + telefone.slice(-2) : null,
        ultimoLogin: (await tx.eventoSeguranca.findFirst({ where: { usuarioId: id, tipo: 'LOGIN' }, orderBy: { id: 'desc' } }))?.criadoEm ?? null, atualizadoEm: u.atualizadoEm, ...verificacao(u.acessoConta) };
}
async function contatos({ tx, id, query }) {
    apenasCampos(query, []);
    const u = await tx.usuario.findUnique({ where: { id }, select: selecaoContato });
    const a = u.acessoConta;
    return { email: u.email, telefone: a?.celular ?? a?.celularInformado ?? null };
}
async function seguranca({ tx, id, query, origem }) {
    apenasCampos(query, []);
    const a = await tx.acessoConta.findUnique({ where: { usuarioId: id }, select: verificacoes });
    return { ativo: origem.ativo, statusProfissional: origem.perfilTarologo?.status ?? null, ...verificacao(a) };
}
module.exports = { resumo, dados, contatos, seguranca, identidade };
