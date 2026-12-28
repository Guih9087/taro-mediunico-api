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
        if (require('../services/usuarios.service').profissionalDoCliente(req.usuario.id)?.id === consulta.idTarologo) throw erroHttp(403,'Você não pode avaliar seu próprio perfil.');
        if (consulta.status !== 'FINALIZADO') throw erroHttp(409, 'Apenas consultas finalizadas podem ser avaliadas.');
        if (avaliacoes.some(a => a.idConsulta === id)) throw erroHttp(409, 'Consulta já avaliada.');
        const avaliacao = {
            id: proximoId++, idConsulta: id, idCliente: req.usuario.id,
            idTarologo: consulta.idTarologo, nota, comentario: comentarioValidado, criadoEm: new Date()
        };
        avaliacoes.push(avaliacao);
        require('../services/notificacoes').registrar(null,consulta.idTarologo,'TAROLOGO','AVALIACAO',id);
        res.status(201).json({ mensagem: 'Avaliação enviada com sucesso!', avaliacao });
    } catch (erro) { next(erro); }
}
module.exports = { criarAvaliacao, avaliacoes };
