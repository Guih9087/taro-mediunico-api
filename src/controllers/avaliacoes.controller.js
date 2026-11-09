'use strict';

const { consultas } = require('./consultas.controller');
const { idPositivo, texto, erroHttp } = require('../utils/validacao');
const avaliacoes = [];
let proximoId = 1;

function criarAvaliacao(req, res, next) {
    try {
        const { idConsulta, nota, comentario = '' } = req.body || {};
        const id = idPositivo(idConsulta, 'ID da consulta');
        if (!Number.isInteger(nota) || nota < 1 || nota > 5) throw erroHttp(400, 'Nota deve ser inteiro de 1 a 5.');
        const comentarioValidado = texto(comentario, 'Comentário', 2000);
        const consulta = consultas.find(c => c.id === id);
        if (!consulta) throw erroHttp(404, 'Consulta não encontrada.');
        if (consulta.idCliente !== req.usuario.id) throw erroHttp(403, 'Você só pode avaliar suas consultas.');
        if (consulta.status !== 'FINALIZADO') throw erroHttp(409, 'Apenas consultas finalizadas podem ser avaliadas.');
        if (avaliacoes.some(a => a.idConsulta === id)) throw erroHttp(409, 'Consulta já avaliada.');
        const avaliacao = {
            id: proximoId++, idConsulta: id, idCliente: req.usuario.id,
            idTarologo: consulta.idTarologo, nota, comentario: comentarioValidado, criadoEm: new Date()
        };
        avaliacoes.push(avaliacao);
        res.status(201).json({ mensagem: 'Avaliação enviada com sucesso!', avaliacao });
    } catch (erro) { next(erro); }
}

function listarAvaliacoesTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.idTarologo);
        const lista = avaliacoes.filter(a => a.idTarologo === id)
            .map(({ idCliente, ...dadosPublicos }) => dadosPublicos);
        const soma = lista.reduce((total, a) => total + a.nota, 0);
        res.json({ idTarologo: id, mediaNotas: lista.length ? Number((soma / lista.length).toFixed(1)) : 0,
            totalAvaliacoes: lista.length, avaliacoes: lista });
    } catch (erro) { next(erro); }
}

module.exports = { criarAvaliacao, listarAvaliacoesTarologo, avaliacoes };
