'use strict';
const { prisma } = require('../../db/client');
const { excecaoBanco } = require('../../db/helpers');
const { idPositivo, erroHttp, apenasCampos } = require('../../utils/validacao');
const { revisor } = require('../../services/cadastro/fluxo');
const finalidades = ['CONFERENCIA_CADASTRAL', 'SUPORTE_A_CONTA', 'AUDITORIA_INTERNA'];

function consultar(ler, privado, exigeRevisor, recurso) {
    return async (req, res, next) => {
        try {
            const id = idPositivo(req.params.id);
            const auditoria = res.locals.auditoria = {};
            if (privado) {
                apenasCampos(req.body, ['justificativa']);
                if (!finalidades.includes(req.body.justificativa)) throw erroHttp(422, 'Informe a finalidade da consulta.');
                auditoria.justificativa = req.body.justificativa;
            }
            const ator = req.usuario;
            let revisaoPermitida = true;
            try { revisor(ator); } catch (e) {
                if (exigeRevisor || e.status !== 403) throw e;
                revisaoPermitida = false;
            }
            const resultado = await prisma.$transaction(async tx => {
                const origem = await tx.usuario.findFirst({ where: { id, tipo: { in: ['CLIENTE','TAROLOGO'] } },
                    select: { tipo: true, ativo: true, perfilTarologo: { select: { status: true } },
                        cadastroProfissional: { select: { estado: true, legado: true } } } });
                if (!origem) throw erroHttp(404, 'Conta indisponível.');
                const leitura = await ler({ tx, id, origem, ator, revisaoPermitida, auditoria, params: req.params, query: req.query });
                await require('../../services/seguranca-conta').evento(tx, id, 'FICHA_' + recurso,
                    { administradorId: ator.id, motivo: auditoria.justificativa });
                return leitura;
            }, { isolationLevel: 'RepeatableRead' });
            if (Buffer.isBuffer(resultado)) return res.type('png').send(resultado);
            res.json(resultado);
        } catch (e) {
            next(e.message?.startsWith('Campos não permitidos') ? erroHttp(400, 'Parâmetros inválidos.') : excecaoBanco(e));
        }
    };
}
module.exports = { consultar };
