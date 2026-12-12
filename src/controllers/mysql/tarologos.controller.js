'use strict';
const bcrypt = require('bcryptjs');
const { prisma } = require('../../db/client');
const { erroHttp, idPositivo, texto, emailValido, senhaValida, moedaEmCentavos, apenasCampos } = require('../../utils/validacao');
const { tarologoPublico, excecaoBanco, transacaoSegura } = require('../../db/helpers');
const incluirPerfil = { perfilTarologo: true };

async function buscarMeuPerfil(req, res, next) {
    try {
        const t = await prisma.usuario.findFirst({ where: { id: req.usuario.id, tipo: 'TAROLOGO', ativo: true }, include: incluirPerfil });
        if (!t?.perfilTarologo) throw erroHttp(404, 'Perfil profissional não encontrado.');
        res.json(tarologoPublico(t, true));
    } catch (e) { next(e); }
}

async function listarTarologos(req, res, next) {
    try {
        const lista = await prisma.usuario.findMany({ where: { tipo: 'TAROLOGO', ativo: true,
            perfilTarologo: { is: { status: 'APROVADO' } } }, include: incluirPerfil, orderBy: { id: 'asc' } });
        res.json(lista.map(t => tarologoPublico(t)));
    } catch (e) { next(e); }
}
async function buscarTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const t = await prisma.usuario.findFirst({ where: { id, tipo: 'TAROLOGO', ativo: true,
            perfilTarologo: { is: { status: 'APROVADO' } } }, include: incluirPerfil });
        if (!t) throw erroHttp(404, 'Tarólogo não encontrado.');
        res.json(tarologoPublico(t));
    } catch (e) { next(e); }
}
async function criarTarologo(req, res, next) {
    try {
        apenasCampos(req.body, ['nome', 'email', 'senha', 'especialidade', 'bio', 'valorConsulta', 'valorMinuto']);
        const nome = texto(req.body.nome, 'Nome', 100, true);
        const email = emailValido(req.body.email);
        const senha = bcrypt.hashSync(senhaValida(req.body.senha), 10);
        const especialidade = texto(req.body.especialidade ?? '', 'Especialidade', 120);
        const bio = texto(req.body.bio ?? '', 'Biografia', 2000);
        const valorConsultaCentavos = req.body.valorConsulta === undefined ? 0 : moedaEmCentavos(req.body.valorConsulta, { permitirZero: true });
        const valorMinutoCentavos = req.body.valorMinuto === undefined ? 0 : moedaEmCentavos(req.body.valorMinuto, { permitirZero: true, maximo: 1000 });
        const t = await prisma.usuario.create({ data: { nome, email, senha, tipo: 'TAROLOGO',
            perfilTarologo: { create: { especialidade, bio, valorConsultaCentavos, valorMinutoCentavos } }
        }, include: incluirPerfil });
        res.status(201).json({ mensagem: 'Cadastro realizado com sucesso! Aguarde aprovação do administrador.', tarologo: tarologoPublico(t, true) });
    } catch (e) { next(excecaoBanco(e)); }
}
async function atualizarTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        if (id !== req.usuario.id) throw erroHttp(403, 'Você só pode alterar seu próprio perfil.');
        apenasCampos(req.body, ['nome', 'especialidade', 'bio', 'valorConsulta', 'valorMinuto', 'disponivel', 'senha']);
        const { nome, especialidade, bio, valorConsulta, valorMinuto, disponivel, senha } = req.body;
        const dadosUsuario = {};
        const dadosPerfil = {};
        if (nome !== undefined) dadosUsuario.nome = texto(nome, 'Nome', 100, true);
        if (senha !== undefined) dadosUsuario.senha = bcrypt.hashSync(senhaValida(senha), 10);
        if (especialidade !== undefined) dadosPerfil.especialidade = texto(especialidade, 'Especialidade', 120);
        if (bio !== undefined) dadosPerfil.bio = texto(bio, 'Biografia', 2000);
        if (valorConsulta !== undefined) dadosPerfil.valorConsultaCentavos = moedaEmCentavos(valorConsulta, { permitirZero: true });
        if (valorMinuto !== undefined) dadosPerfil.valorMinutoCentavos = moedaEmCentavos(valorMinuto, { permitirZero: true, maximo: 1000 });
        if (disponivel !== undefined) {
            if (typeof disponivel !== 'boolean') throw erroHttp(400, 'Disponibilidade inválida.');
            dadosPerfil.disponivel = disponivel;
        }
        const atualizado = await transacaoSegura(prisma, async tx => {
            const t = await tx.usuario.findFirst({ where: { id, tipo: 'TAROLOGO', ativo: true }, include: incluirPerfil });
            if (!t) throw erroHttp(404, 'Tarólogo não encontrado.');
            if (Object.keys(dadosUsuario).length) await tx.usuario.update({ where: { id }, data: dadosUsuario });
            if (Object.keys(dadosPerfil).length) await tx.perfilTarologo.update({ where: { usuarioId: id }, data: dadosPerfil });
            return tx.usuario.findUnique({ where: { id }, include: incluirPerfil });
        });
        res.json({ mensagem: 'Tarólogo atualizado com sucesso.', tarologo: tarologoPublico(atualizado, true) });
    } catch (e) { next(excecaoBanco(e)); }
}
async function removerTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const u = await prisma.usuario.findFirst({ where: { id, tipo: 'TAROLOGO', ativo: true } });
        if (!u) throw erroHttp(404, 'Tarólogo não encontrado para remoção.');
        const ativas = await prisma.consulta.count({ where: { idTarologo: id, status: { in: ['AGENDADO', 'EM_ANDAMENTO'] } } });
        if (ativas) throw erroHttp(409, 'Tarólogo possui consultas ativas.');
        await prisma.usuario.update({ where: { id }, data: { ativo: false } });
        require('../../services/auditoria-admin.service').registrarAcao(req.usuario, id, 'TAROLOGO', { alterado: true, anterior: 'ATIVO', atual: 'INATIVO' });
        res.json({ mensagem: `Tarólogo com ID ${id} desativado (histórico preservado).` });
    } catch (e) { next(e); }
}
module.exports = { listarTarologos, buscarTarologo, buscarMeuPerfil, criarTarologo, atualizarTarologo, removerTarologo };
