'use strict';
const { profissionais, incluirNome } = require('../../services/perfis.service');
const bcrypt = require('bcryptjs');
const { prisma } = require('../../db/client');
const { erroHttp, idPositivo, texto, emailValido, celularValido, senhaValida, moedaEmCentavos, apenasCampos } = require('../../utils/validacao');
const { tarologoPublico, excecaoBanco, transacaoSegura } = require('../../db/helpers');
const incluirPerfil = { perfilTarologo: true };
const incluirCatalogo = { ...incluirPerfil, cadastroProfissional: { select: {
    nomeProfissional: true, estado: true, experiencia: true, baralhos: true,
    arquivos: { where: { tipo: 'foto', hash: { not: null } }, select: { tipo: true } }
} } };

async function buscarMeuPerfil(req, res, next) {
    try {
        const t = await prisma.usuario.findFirst({ where: { id: req.usuario.id, ...profissionais, ativo: true }, include: incluirPerfil });
        if (!t?.perfilTarologo) throw erroHttp(404, 'Perfil profissional não encontrado.');
        const c = await prisma.cadastroProfissional.findUnique({ where: { usuarioId: t.id }, select: { legado: true, nomeProfissional: true } });
        res.json({ ...tarologoPublico({ ...t, cadastroProfissional: c }, true), cadastroProfissional: Boolean(c && !c.legado) });
    } catch (e) { next(e); }
}

async function listarTarologos(req, res, next) {
    try {
        const lista = await prisma.usuario.findMany({ where: { ...profissionais, ativo: true,
            perfilTarologo: { is: { status: 'APROVADO' } } }, include: incluirCatalogo, orderBy: { id: 'asc' } });
        res.json(lista.map(t => tarologoPublico(t)));
    } catch (e) { next(e); }
}
async function buscarTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const t = await prisma.usuario.findFirst({ where: { id, ...profissionais, ativo: true,
            perfilTarologo: { is: { status: 'APROVADO' } } }, include: incluirCatalogo });
        if (!t) throw erroHttp(404, 'Tarólogo não encontrado.');
        res.json(tarologoPublico(t));
    } catch (e) { next(e); }
}
async function criarTarologo(req, res, next) {
    try {
        apenasCampos(req.body, ['nome', 'email', 'celular', 'senha', 'especialidade', 'bio', 'valorConsulta', 'valorMinuto']);
        const nome = texto(req.body.nome, 'Nome', 100, true);
        const email = emailValido(req.body.email);
        const celularInformado = celularValido(req.body.celular);
        if (require('../../services/cadastro/fluxo').habilitado() && !email.endsWith('.test'))
            throw erroHttp(422, 'Simulação local. Use um e-mail fictício com domínio .test.');
        const senha = bcrypt.hashSync(senhaValida(req.body.senha), 10);
        const especialidade = texto(req.body.especialidade ?? '', 'Especialidade', 120);
        const bio = texto(req.body.bio ?? '', 'Biografia', 2000);
        const valorConsultaCentavos = req.body.valorConsulta === undefined ? 0 : moedaEmCentavos(req.body.valorConsulta, { permitirZero: true });
        const valorMinutoCentavos = req.body.valorMinuto === undefined ? 0 : moedaEmCentavos(req.body.valorMinuto, { permitirZero: true, maximo: 1000 });
        const t = await prisma.usuario.create({ data: { nome, email, senha, eventosSeguranca: { create: require('../../services/seguranca-conta').criacao }, acessoConta: { create: { celularInformado } }, tipo: 'TAROLOGO',
            cadastroProfissional: { create: { nomeProfissional: nome, apresentacao: bio } },
            perfilTarologo: { create: { especialidade, bio, valorConsultaCentavos, valorMinutoCentavos } }
        }, include: incluirPerfil });
        res.status(201).json({ mensagem: 'Conta criada. Entre para concluir o cadastro e enviar para análise.', tarologo: tarologoPublico(t) });
    } catch (e) {
        next(e.code === 'P2002' ? erroHttp(409, 'Este e-mail não está disponível. Entre para continuar.') : excecaoBanco(e));
    }
}
async function atualizarTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        if (id !== req.usuario.id) throw erroHttp(403, 'Você só pode alterar seu próprio perfil.');
        apenasCampos(req.body, ['nome', 'especialidade', 'bio', 'valorConsulta', 'valorMinuto', 'disponivel', 'oferta']);
        const { nome, especialidade, bio, valorConsulta, valorMinuto, disponivel } = req.body;
        const dadosUsuario = {};
        const dadosPerfil = {};
        if ('oferta' in req.body) dadosPerfil.oferta = require('../../services/oferta').validar(req.body.oferta);
        if (nome !== undefined) dadosUsuario.nome = texto(nome, 'Nome', 100, true);
        if (especialidade !== undefined) dadosPerfil.especialidade = texto(especialidade, 'Especialidade', 120);
        if (bio !== undefined) dadosPerfil.bio = texto(bio, 'Biografia', 2000);
        if (valorConsulta !== undefined) dadosPerfil.valorConsultaCentavos = moedaEmCentavos(valorConsulta, { permitirZero: true });
        if (valorMinuto !== undefined) dadosPerfil.valorMinutoCentavos = moedaEmCentavos(valorMinuto, { permitirZero: true, maximo: 1000 });
        if (disponivel !== undefined) {
            if (typeof disponivel !== 'boolean') throw erroHttp(400, 'Disponibilidade inválida.');
            dadosPerfil.disponivel = disponivel;
        }
        const atualizado = await transacaoSegura(prisma, async tx => {
            const t = await tx.usuario.findFirst({ where: { id, ...profissionais, ativo: true }, include: incluirPerfil });
            if (!t) throw erroHttp(404, 'Tarólogo não encontrado.');
            if (t.perfilTarologo.status !== 'APROVADO' || (t.tipo === 'CLIENTE' && (nome !== undefined || bio !== undefined)))
                throw erroHttp(403, 'Use o cadastro profissional para concluir a verificação.');
            if (nome !== undefined || bio !== undefined) {
                const c = await tx.cadastroProfissional.findUnique({ where: { usuarioId: id }, select: { legado: true, nomeProfissional: true } });
                if (c && !c.legado && ((nome !== undefined && t.nome !== dadosUsuario.nome) ||
                    (bio !== undefined && t.perfilTarologo.bio !== dadosPerfil.bio)))
                    throw erroHttp(409, 'Nome e apresentação pertencem ao cadastro profissional.');
            }
            if (Object.keys(dadosUsuario).length) await tx.usuario.update({ where: { id }, data: dadosUsuario });
            if (Object.keys(dadosPerfil).length) await tx.perfilTarologo.update({ where: { usuarioId: id }, data: dadosPerfil });
            return tx.usuario.findUnique({ where: { id }, include: { ...incluirPerfil, ...incluirNome } });
        });
        res.json({ mensagem: 'Tarólogo atualizado com sucesso.', tarologo: tarologoPublico(atualizado, true) });
    } catch (e) { next(excecaoBanco(e)); }
}
async function removerTarologo(req, res, next) {
    try {
        const id = idPositivo(req.params.id);
        const u = await prisma.usuario.findFirst({ where: { id, ...profissionais, ativo: true } });
        if (!u) throw erroHttp(404, 'Tarólogo não encontrado para remoção.');
        const ativas = await prisma.consulta.count({ where: { idTarologo: id, status: { in: ['AGENDADO', 'EM_ANDAMENTO'] } } });
        if (ativas) throw erroHttp(409, 'Tarólogo possui consultas ativas.');
        await prisma.$transaction(async tx => {
            if (u.tipo === 'CLIENTE') await tx.perfilTarologo.update({ where: { usuarioId: id }, data: { status: 'BLOQUEADO' } });
            else await tx.usuario.update({ where: { id }, data: { ativo: false } });
            await require('../../services/seguranca-conta').evento(tx, id, 'DESATIVACAO_TAROLOGOS',
                { administradorId: req.usuario.id, gravidade: 'ATENCAO' });
        });
        require('../../services/auditoria-admin.service').registrarAcao(req.usuario, id, 'TAROLOGO', { alterado: true, anterior: 'ATIVO', atual: 'INATIVO' });
        res.json({ mensagem: `Tarólogo com ID ${id} desativado (histórico preservado).` });
    } catch (e) { next(e); }
}
module.exports = { listarTarologos, buscarTarologo, buscarMeuPerfil, criarTarologo, atualizarTarologo, removerTarologo };
