'use strict';

const bcrypt = require('bcryptjs');
const { demoEnabled } = require('../config');
const {
    erroHttp, idPositivo, texto, emailValido, celularValido, senhaValida, publicoTarologo, moedaEmCentavos, apenasCampos
} = require('../utils/validacao');

const tarologos = demoEnabled() ? [
    {
        id: 1, nome: 'Astra Tarot', email: 'astra@taro.com', senha: bcrypt.hashSync('demo12345', 10),
        especialidade: 'Cartomancia e Astrologia', bio: 'Leituras de tarot e astrologia.',
        valorConsulta: 100, valorMinuto: 3, disponivel: true, status: 'APROVADO', tipo: 'TAROLOGO'
    },
    {
        id: 2, nome: 'Mestre Sol', email: 'sol@taro.com', senha: bcrypt.hashSync('demo12345', 10),
        especialidade: 'Tarô de Marselha', bio: 'Leituras de tarot.',
        valorConsulta: 120, valorMinuto: 4, disponivel: true, status: 'PENDENTE', tipo: 'TAROLOGO'
    }
] : [];


function buscarMeuPerfil(req, res, next) {
    const t = tarologos.find(t => t.id === req.usuario.id);
    if (!t) return next(erroHttp(404, 'Perfil profissional não encontrado.'));
    return res.json(publicoTarologo(t, true));
}

function listarTarologos(req, res) {
    res.json(tarologos.filter(t => t.ativo !== false && t.status === 'APROVADO').map(t => publicoTarologo(t)));
}

function buscarTarologo(req, res, next) {
    try {
        const tarologo = tarologos.find(t => t.id === idPositivo(req.params.id) && t.ativo !== false && t.status === 'APROVADO');
        if (!tarologo) throw erroHttp(404, 'Tarólogo não encontrado.');
        res.json(publicoTarologo(tarologo));
    } catch (erro) { next(erro); }
}

function criarTarologo(req, res, next) {
    try {
        apenasCampos(req.body, ['nome', 'email', 'celular', 'senha', 'especialidade', 'bio', 'valorConsulta', 'valorMinuto']);
        const nome = texto(req.body.nome, 'Nome', 100, true);
        const email = emailValido(req.body.email);
        const celularInformado = celularValido(req.body.celular);
        const senha = senhaValida(req.body.senha);
        const { encontrarPorEmail } = require('../services/usuarios.service');
        if (encontrarPorEmail(email)) throw erroHttp(409, 'Este e-mail não está disponível. Entre para continuar.');
        const novoTarologo = {
            id: require('../services/usuarios.service').proximoId(), nome, email, acessoConta: { celularInformado },
            senha: bcrypt.hashSync(senha, 10),
            especialidade: texto(req.body.especialidade ?? '', 'Especialidade', 120),
            bio: texto(req.body.bio ?? '', 'Biografia', 2000),
            valorConsulta: req.body.valorConsulta === undefined ? 0 : moedaEmCentavos(req.body.valorConsulta, { permitirZero: true }) / 100,
            valorMinuto: req.body.valorMinuto === undefined ? 0 : moedaEmCentavos(req.body.valorMinuto, { permitirZero: true, maximo: 1000 }) / 100,
            disponivel: false, status: 'PENDENTE', tipo: 'TAROLOGO'
        };
        tarologos.push(novoTarologo);
        require('../services/seguranca-conta').evento(null, novoTarologo.id, 'CONTA_CRIADA', { perfil: 'TAROLOGO' });
        res.status(201).json({
            mensagem: 'Cadastro realizado com sucesso! Aguarde aprovação do administrador.',
            tarologo: publicoTarologo(novoTarologo)
        });
    } catch (erro) { next(erro); }
}

function atualizarTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        if (req.usuario.id !== id) throw erroHttp(403, 'Você só pode alterar seu próprio perfil.');
        apenasCampos(req.body, ['nome', 'especialidade', 'bio', 'valorConsulta', 'valorMinuto', 'disponivel', 'oferta']);
        const tarologo = tarologos.find(t => t.id === id);
        if (!tarologo) throw erroHttp(404, 'Tarólogo não encontrado.');
        if (tarologo.clienteId && tarologo.status !== 'APROVADO')
            throw erroHttp(403, 'Aguarde a aprovação profissional.');
        const { nome, especialidade, bio, valorConsulta, valorMinuto, disponivel } = req.body;
        if ('oferta' in req.body) tarologo.oferta = require('../services/oferta').validar(req.body.oferta);
        if (nome !== undefined) tarologo.nome = texto(nome, 'Nome', 100, true);
        if (especialidade !== undefined) tarologo.especialidade = texto(especialidade, 'Especialidade', 120);
        if (bio !== undefined) tarologo.bio = texto(bio, 'Biografia', 2000);
        if (valorConsulta !== undefined) tarologo.valorConsulta = moedaEmCentavos(valorConsulta, { permitirZero: true }) / 100;
        if (valorMinuto !== undefined) tarologo.valorMinuto = moedaEmCentavos(valorMinuto, { permitirZero: true, maximo: 1000 }) / 100;
        if (disponivel !== undefined) {
            if (typeof disponivel !== 'boolean') throw erroHttp(400, 'Disponibilidade inválida.');
            tarologo.disponivel = disponivel;
        }
        return res.json({ mensagem: 'Tarólogo atualizado com sucesso.', tarologo: publicoTarologo(tarologo, true) });
    } catch (erro) { next(erro); }
}

function removerTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const index = tarologos.findIndex(t => t.id === id);
        if (index < 0 || tarologos[index].ativo === false) throw erroHttp(404, 'Tarólogo não encontrado para remoção.');
        const { consultas } = require('./consultas.controller');
        if (consultas.some(c => c.idTarologo === id && ['AGENDADO', 'EM_ANDAMENTO'].includes(c.status))) {
            throw erroHttp(409, 'Tarólogo possui consultas ativas.');
        }
        if (tarologos[index].clienteId) tarologos[index].status = 'BLOQUEADO';
        else tarologos[index].ativo = false;
        require('../services/auditoria-admin.service').registrarAcao(req.usuario, id, 'TAROLOGO', { alterado: true, anterior: 'ATIVO', atual: 'INATIVO' });
        return res.json({ mensagem: `Tarólogo com ID ${id} desativado (histórico preservado).` });
    } catch (erro) { next(erro); }
}

module.exports = { listarTarologos, buscarTarologo, buscarMeuPerfil, criarTarologo, atualizarTarologo, removerTarologo, tarologos };
