'use strict';
const { prisma } = require('../../db/client');
const { idPositivo, texto, erroHttp } = require('../../utils/validacao');
const { excecaoBanco } = require('../../db/helpers');
async function criarAvaliacao(req, res, next) {
    try {
        const { idConsulta, nota, comentario = '' } = req.body || {};
        const id = idPositivo(idConsulta, 'ID da consulta');
        if (!Number.isInteger(nota) || nota < 1 || nota > 5) throw erroHttp(400, 'Nota deve ser inteiro de 1 a 5.');
        const comentarioValidado = texto(comentario, 'Comentário', 2000);
        const consulta = await prisma.consulta.findUnique({ where: { id } });
        if (!consulta) throw erroHttp(404, 'Consulta não encontrada.');
        if (consulta.idCliente !== req.usuario.id) throw erroHttp(403, 'Você só pode avaliar suas consultas.');
        if (consulta.status !== 'FINALIZADO') throw erroHttp(409, 'Apenas consultas finalizadas podem ser avaliadas.');
        const avaliacao = await prisma.avaliacao.create({ data: {
            idConsulta: id, idCliente: req.usuario.id, idTarologo: consulta.idTarologo, nota, comentario: comentarioValidado
        } });
        res.status(201).json({ mensagem: 'Avaliação enviada com sucesso!', avaliacao });
    } catch (e) { next(excecaoBanco(e)); }
}
async function listarAvaliacoesTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.idTarologo);
        const lista = await prisma.avaliacao.findMany({ where: { idTarologo: id },
            select: { id: true, idConsulta: true, idTarologo: true, nota: true, comentario: true, criadoEm: true }, orderBy: { id: 'desc' } });
        const soma = lista.reduce((acc, a) => acc + a.nota, 0);
        res.json({ idTarologo: id, mediaNotas: lista.length ? Number((soma / lista.length).toFixed(1)) : 0,
            totalAvaliacoes: lista.length, avaliacoes: lista });
    } catch (e) { next(e); }
}
module.exports = { criarAvaliacao, listarAvaliacoesTarologo };
