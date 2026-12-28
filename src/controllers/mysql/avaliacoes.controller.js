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
        if (consulta.idCliente === consulta.idTarologo) throw erroHttp(403,'Você não pode avaliar seu próprio perfil.');
        if (consulta.status !== 'FINALIZADO') throw erroHttp(409, 'Apenas consultas finalizadas podem ser avaliadas.');
        const avaliacao = await require('../../db/helpers').transacaoSegura(prisma,async tx=>{
            const criada = await tx.avaliacao.create({ data: {
            idConsulta: id, idCliente: req.usuario.id, idTarologo: consulta.idTarologo, nota, comentario: comentarioValidado
            } });
            await require('../../services/notificacoes').registrar(tx,consulta.idTarologo,'TAROLOGO','AVALIACAO',id);
            return criada;
        });
        res.status(201).json({ mensagem: 'Avaliação enviada com sucesso!', avaliacao });
    } catch (e) { next(excecaoBanco(e)); }
}
module.exports = { criarAvaliacao };
