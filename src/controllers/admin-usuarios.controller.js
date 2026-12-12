'use strict';
const gestao = require('../services/admin-usuarios.service');
const { registrarAcao } = require('../services/auditoria-admin.service');
function criarGestao(tipo, { banco = null, lista, apresentar = u => gestao.resumo(u, tipo) }) {
    const tratar = e => banco ? require('../db/helpers').excecaoBanco(e) : e;
    return {
        listar: async (req, res, next) => {
            try {
                const f = gestao.filtros(req.query, tipo);
                res.json(banco ? await gestao.listarMySQL(banco, tipo, f) : gestao.listarMemoria(lista(), tipo, f));
            } catch (e) { next(tratar(e)); }
        },
        alterar: async (req, res, next) => {
            try {
                const id = gestao.idPositivo(req.params.id), dados = gestao.mudanca(req.body, tipo);
                const resultado = banco ? await gestao.alterarMySQL(banco, req.usuario, id, tipo, dados)
                    : gestao.alterarMemoria(lista(), req.usuario, id, tipo, dados);
                registrarAcao(req.usuario, id, tipo, resultado);
                res.json({ mensagem: 'Situação cadastral atualizada.', [tipo === 'CLIENTE' ? 'cliente' : 'tarologo']: apresentar(resultado.usuario) });
            } catch (e) { next(tratar(e)); }
        }
    };
}
module.exports = { criarGestao };
