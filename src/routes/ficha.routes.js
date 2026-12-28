'use strict';
const router = require('express').Router({ mergeParams: true });
const { autenticar, apenasAdmin } = require('../middlewares/auth.middlewares');
const { auditarFicha } = require('../services/auditoria-admin.service');
const { consultar } = require('../controllers/mysql/ficha.controller');
const conta = require('../services/ficha/conta');
const candidatura = require('../services/ficha/candidatura');
const documentos = require('../services/ficha/documentos');
const atividade = require('../services/ficha/atividade');

function registrar(caminho, ler, { privado = false, revisor = false } = {}) {
    const rota = router.route('/' + caminho);
    rota[privado ? 'post' : 'get'](auditarFicha(caminho), autenticar, apenasAdmin, consultar(ler, privado, revisor, caminho));
}
registrar('resumo', conta.resumo);
registrar('dados', conta.dados);
registrar('contatos', conta.contatos, { privado: true });
registrar('nome-civil', documentos.nomeCivil, { privado: true, revisor: true });
registrar('seguranca', conta.seguranca);
registrar('profissional', candidatura.profissional);
registrar('historico', candidatura.linhaDoTempo);
registrar('versoes/:revisao', candidatura.versao, { revisor: true });
registrar('documentos', documentos.listar, { revisor: true });
registrar('documentos/:revisao/:tipo', documentos.abrir, { privado: true, revisor: true });
registrar('consultas', atividade.consultas);
registrar('consultas/:consulta', atividade.detalhar);
registrar('financeiro', atividade.financeiro);
registrar('avaliacoes', atividade.avaliacoes);
module.exports = router;
