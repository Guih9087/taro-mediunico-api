'use strict';
const { profissionais, nomeProfissional } = require('./perfis.service');
const { erroHttp, idPositivo, apenasCampos } = require('../utils/validacao');

const incluirNome = { cadastroProfissional: { select: { nomeProfissional: true, estado: true } } };
// A gestão genérica de contas não é um canal de revisão de candidaturas.
function protegerRascunho(u) {
    if (!['CORRECAO', 'RASCUNHO'].includes(u.cadastroProfissional?.estado)) return u;
    return { ...u, nome: '', cadastroProfissional: null, perfilTarologo: { ...u.perfilTarologo,
        especialidade: '', bio: '', valorMinutoCentavos: 0, valorConsultaCentavos: 0 } };
}
const estados = { CLIENTE: ['ATIVO', 'BLOQUEADO'], TAROLOGO: ['PENDENTE', 'APROVADO', 'BLOQUEADO', 'INATIVO'] };
function conferirTipo(tipo) { if (!Object.hasOwn(estados, tipo)) throw erroHttp(400, 'Perfil não gerenciável por estas ações.'); }
function filtros(query, tipo) {
    conferirTipo(tipo);
    apenasCampos(query, ['busca', 'status', 'pagina', 'limite']);
    const busca = query.busca ?? '';
    if (typeof busca !== 'string' || busca.length > 254 || /[\x00-\x1f\x7f]/.test(busca)) throw erroHttp(400, 'Busca inválida (máximo 254 caracteres).');
    const status = query.status ?? 'TODOS';
    if (!['TODOS', ...estados[tipo]].includes(status)) throw erroHttp(400, 'Filtro de status inválido.');
    const numero = (valor, padrao, maximo) => {
        if (valor === undefined) return padrao;
        if (typeof valor !== 'string' || !/^[1-9][0-9]*$/.test(valor) || Number(valor) > maximo) throw erroHttp(400, 'Paginação inválida.');
        return Number(valor);
    };
    return { busca: busca.trim(), status, pagina: numero(query.pagina, 1, 10000), limite: numero(query.limite, 10, 50) };
}
function mudanca(body, tipo) {
    conferirTipo(tipo);
    apenasCampos(body, tipo === 'TAROLOGO' ? ['status','statusAnterior','revisao'] : ['status','statusAnterior']);
    const permitidos = estados[tipo].filter(s => s !== 'INATIVO');
    if (!permitidos.includes(body.status) || (body.statusAnterior !== undefined && !permitidos.includes(body.statusAnterior))) throw erroHttp(400, 'Status inválido.');
    return body;
}
const statusAtual = (u, tipo) => tipo === 'CLIENTE' ? (u.ativo === false ? 'BLOQUEADO' : 'ATIVO') :
    (u.ativo === false ? 'INATIVO' : (u.perfilTarologo?.status ?? u.status));
function resumo(u, tipo) {
    return { id: u.id, nome: tipo === 'TAROLOGO' ? nomeProfissional(u) : u.nome, email: u.email, tipo, ativo: u.ativo !== false,
        status: statusAtual(u, tipo), criadoEm: u.criadoEm ?? null,
        ...(tipo === 'TAROLOGO' ? { especialidade: u.perfilTarologo?.especialidade ?? u.especialidade ?? '' } : {}) };
}
function pagina(dados, total, f) {
    return { dados, total, pagina: f.pagina, limite: f.limite, totalPaginas: Math.ceil(total / f.limite) };
}
const normalizar = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function listarMemoria(lista, tipo, f) {
    const busca = normalizar(f.busca);
    const idBusca = /^[0-9]+$/.test(f.busca) ? Number(f.busca) : null;
    const todos = lista.filter(u => (f.status === 'TODOS' || statusAtual(u, tipo) === f.status) &&
        (!busca || normalizar(u.nome).includes(busca) || normalizar(u.email).includes(busca) || u.id === idBusca));
    todos.sort((a,b) => a.id - b.id);
    return pagina(todos.slice((f.pagina - 1) * f.limite, f.pagina * f.limite).map(u => resumo(u, tipo)), todos.length, f);
}
function whereUsuarios(tipo, f) {
    const where = tipo === 'TAROLOGO' ? { ...profissionais } : { tipo };
    if (f.status !== 'TODOS') {
        where.ativo = tipo === 'CLIENTE' ? f.status === 'ATIVO' : f.status !== 'INATIVO';
        if (tipo === 'TAROLOGO' && f.status !== 'INATIVO') where.perfilTarologo = { is: { status: f.status } };
    }
    if (f.busca) {
        const literal = f.busca.replace(/[\\%_]/g, '\\$&');
        where.OR = [{ nome: { contains: literal } }, { email: { contains: literal } }];
        if (tipo === 'TAROLOGO') where.OR.push({ cadastroProfissional: { estado: { notIn: ['CORRECAO', 'RASCUNHO'] }, nomeProfissional: { contains: literal } } });
        if (/^[0-9]+$/.test(f.busca) && Number(f.busca) > 0 && Number(f.busca) <= 2147483647) where.OR.push({ id: Number(f.busca) });
    }
    return where;
}
const selecao = { id: true, nome: true, email: true, tipo: true, ativo: true, criadoEm: true };
async function listarMySQL(banco, tipo, f) {
    const where = whereUsuarios(tipo, f);
    return banco.$transaction(async tx => {
        const total = await tx.usuario.count({ where });
        const dados = await tx.usuario.findMany({ where, select: { ...selecao,
            ...(tipo === 'TAROLOGO' ? { cadastroProfissional: { select: { ...incluirNome.cadastroProfissional.select,
                arquivos: { where: { tipo: 'foto', hash: { not: null } }, select: { tipo: true } } } },
                perfilTarologo: { select: { status: true, especialidade: true } } } : {}) },
        orderBy: { id: 'asc' }, skip: (f.pagina - 1) * f.limite, take: f.limite });
        return pagina(dados.map(u => {
            const item = resumo(protegerRascunho(u), tipo);
            const foto = item.status === 'APROVADO' && u.cadastroProfissional?.estado === 'APROVADO' &&
                u.cadastroProfissional.arquivos.length ? '/tarologos/' + u.id + '/foto' : null;
            return { ...item, email: mascararEmail(item.email), foto, ficha: true };
        }), total, f);
    }, { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 10000 });
}
function conferirEstado(u, tipo, dados) {
    if (!u) throw erroHttp(404, 'Usuário não encontrado para este perfil.');
    const anterior = statusAtual(u, tipo);
    if (tipo === 'TAROLOGO' && anterior === 'INATIVO') throw erroHttp(409, 'Conta desativada; o status profissional não pode reativá-la.');
    if (dados.statusAnterior !== undefined && dados.statusAnterior !== anterior) throw erroHttp(409, 'Cadastro alterado por outra operação. Atualize a lista antes de confirmar.');
    return anterior;
}
async function alterarMySQL(banco, ator, id, tipo, dados) {
    conferirTipo(tipo);
    const { transacaoSegura } = require('../db/helpers');
    return transacaoSegura(banco, async tx => {
        if (ator.tipo !== 'ADMIN' || !await tx.usuario.findFirst({ where: { id: ator.id, tipo: 'ADMIN', ativo: true }, select: { id: true } })) throw erroHttp(403, 'Administrador indisponível.');
        const select = { ...selecao, ...(tipo === 'TAROLOGO' ? { ...incluirNome, perfilTarologo: true } : {}) };
        const where = tipo === 'CLIENTE' ? { id, tipo } : { id };
        const u = await tx.usuario.findFirst({ where, select });
        if (tipo === 'TAROLOGO' && (!u?.perfilTarologo || u.tipo === 'ADMIN'))
            throw erroHttp(404, 'Usuário não encontrado para este perfil.');
        const anterior = conferirEstado(u, tipo, dados);
        if (tipo === 'TAROLOGO' && dados.status === 'APROVADO' && anterior === 'APROVADO' && dados.revisao !== undefined)
            throw erroHttp(409, 'Esta revisão já foi decidida.');
        let aprovadoNaFila = false;
        if (tipo === 'TAROLOGO' && dados.status === 'APROVADO' && anterior !== 'APROVADO') {
            const cadastro = await tx.cadastroProfissional.findUnique({ where: { usuarioId: id }, select: { estado: true } });
            // Restaurar um perfil já aprovado não é uma primeira aprovação.
            if (cadastro?.estado !== 'APROVADO' || dados.revisao !== undefined) {
                await require('./cadastro/fluxo').decidir(tx, ator, id, { estado: 'APROVADO', revisao: dados.revisao });
                aprovadoNaFila = true;
            }
        }
        if (anterior !== dados.status && !aprovadoNaFila) {
            const atualizacao = tipo === 'CLIENTE'
                ? await tx.usuario.updateMany({ where: { id, tipo: 'CLIENTE', ativo: u.ativo }, data: { ativo: dados.status === 'ATIVO' } })
                : await tx.perfilTarologo.updateMany({ where: { usuarioId: id, status: anterior }, data: { status: dados.status } });
            if (atualizacao.count === 1) await require('./seguranca-conta').evento(tx, id,
                tipo + '_' + dados.status, { administradorId: ator.id, motivo: anterior, gravidade: 'ATENCAO' });
            if (atualizacao.count !== 1) throw erroHttp(409, 'Cadastro alterado por outra operação.');
        }
        const usuario = await tx.usuario.findFirst({ where, select });
        return { anterior, atual: dados.status, alterado: anterior !== dados.status, usuario: protegerRascunho(usuario) };
    });
}
const mascararEmail = email => email ? email.slice(0, 1) + '•••@•••' : null;
const aprovadosAntesDoBloqueio = new WeakSet();
function alterarMemoria(lista, ator, id, tipo, dados) {
    conferirTipo(tipo);
    if (ator.tipo !== 'ADMIN') throw erroHttp(403, 'Permissão administrativa obrigatória.');
    const usuario = lista.find(u => u.id === id);
    const anterior = conferirEstado(usuario, tipo, dados);
    if (tipo === 'TAROLOGO') {
        if (anterior === 'APROVADO') aprovadosAntesDoBloqueio.add(usuario);
        if (dados.status === 'APROVADO' && !aprovadosAntesDoBloqueio.has(usuario))
            throw erroHttp(409, 'A primeira aprovação exige a fila documental no MySQL.');
    }
    if (anterior !== dados.status) {
        if (tipo === 'CLIENTE') usuario.ativo = dados.status === 'ATIVO'; else usuario.status = dados.status;
    }
    return { anterior, atual: dados.status, alterado: anterior !== dados.status, usuario };
}
module.exports = { incluirNome, protegerRascunho, mascararEmail, filtros, mudanca, resumo, statusAtual, listarMemoria, listarMySQL, whereUsuarios, alterarMemoria, alterarMySQL, idPositivo };
