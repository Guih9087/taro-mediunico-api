'use strict';
const { incluirNome, nomeProfissional } = require('./perfis.service');
const { verificarToken } = require('../middlewares/auth.middlewares');
const { usandoMySQL, prisma } = require('../db/client');
const { idPositivo } = require('../utils/validacao');
const jwt = require('jsonwebtoken');
const { transacaoSegura } = require('../db/helpers');
const { registrarTransmissor } = require('./consulta-eventos.service');
const { obterAtendimento } = require('./atendimento/runtime');
const historicosMemory = new Map();
let proximaMensagem = 1;

async function autenticarSala(token, banco) {
    const usuario = await verificarToken(token, banco);
    if (usuario.tipo === 'TAROLOGO' && usuario.statusProfissional !== 'APROVADO')
        throw new Error('Perfil indisponível para atendimento.');
    return usuario;
}

async function autorizarConsulta(usuario, idConsulta, banco = prisma) {
    const id = idPositivo(idConsulta, 'ID da consulta');
    const consulta = usandoMySQL
        ? await banco.consulta.findUnique({ where: { id } })
        : require('../controllers/consultas.controller').consultas.find(c => c.id === id);
    if (!consulta || !['AGENDADO', 'EM_ANDAMENTO'].includes(consulta.status)) return null;
    if (usuario.tipo === 'CLIENTE' && consulta.idCliente === usuario.id) return consulta;
    if (usuario.tipo === 'TAROLOGO' && consulta.idTarologo === usuario.id) return consulta;
    return null;
}

function registrarChat(io, { exigirPronto = () => require('./atendimento/runtime').exigirPronto() } = {}) {
    registrarTransmissor(io);
    const mesaMemory = require('./mesa-astral/socket').criarMesaSocket(io);
    const obterMesa = require('./mesa-astral/runtime').obterMesa;
    const registrarMesa = (socket, comConsulta) => {
        const servico = obterMesa();
        if (servico) require('./mesa-astral/socket-persistente').registrarMesaPersistente(socket, { servico, exigirPronto });
        else mesaMemory?.(socket, comConsulta);
    };
    io.use(async (socket, next) => {
        try {
            exigirPronto();
            const token = socket.handshake.auth?.token;
            if (typeof token !== 'string') throw new Error('Token ausente');
            socket.usuario = await verificarToken(token);
            socket.token = token;
            socket.sid = jwt.decode(token).sid;
            next();
        } catch { next(new Error('Autenticação do chat inválida.')); }
    });
    io.on('connection', socket => {
        require('./sessoes.service').registrarSessao(socket);
        const exp = jwt.decode(socket.token)?.exp;
        const prazo = Number.isFinite(exp) ? setTimeout(() => {
            socket.disconnect(true);
            verificarToken(socket.token).catch(() => {});
        }, Math.max(0, Math.min(2147483647, exp * 1000 - Date.now()))) : null;
        socket.once('disconnect', () => { if (prazo !== null) clearTimeout(prazo); });
        const ultimoEnvio = { quando: 0 };
        let enviando = false;
        let entrando = false;
        const identidade = () => ({ id: socket.usuario.id, tipo: socket.usuario.tipo });
        const validarIdentidade = banco => autenticarSala(socket.token, banco);
        socket.once('disconnect', () => { obterAtendimento()?.sair(socket.id).catch(() => {}); });
        const comConsulta = async (id, executar, escrita = false) => {
            exigirPronto();
            const operacao = async banco => {
                const protegido = obterAtendimento();
                if (protegido && !usandoMySQL) throw new Error('Adaptador protegido indisponível.');
                const protegida = protegido ? await protegido.autorizarSalaEmTransacao(banco, id, identidade(), escrita) : null;
                const usuario = await autenticarSala(socket.token, banco);
                const consulta = protegida || await autorizarConsulta(usuario, id, banco);
                if (!consulta || !socket.connected) throw new Error('Acesso negado à consulta.');
                return executar({ banco, usuario, consulta });
            };
            return usandoMySQL ? transacaoSegura(prisma, operacao) : operacao(null);
        };
        registrarMesa?.(socket, comConsulta);
        socket.on('entrar_sala', async (idConsulta, ack) => {
            if (entrando) { if (typeof ack === 'function') ack({ ok: false, mensagem: 'Entrada em processamento.' }); return; }
            entrando = true;
            try {
                let protecao = null;
                const protegido = obterAtendimento();
                if (protegido) {
                    if (!usandoMySQL) throw new Error('Adaptador protegido indisponível.');
                    await validarIdentidade();
                    protecao = await protegido.entrar(socket.id, idConsulta, identidade(), validarIdentidade);
                }
                const resultado = await comConsulta(idConsulta, async ({ banco, consulta }) => {
                    const historico = usandoMySQL ? await banco.mensagem.findMany({ where: { idConsulta: consulta.id },
                        orderBy: { id: 'desc' }, take: 100, include: { emissor: { select: { nome: true, tipo: true, ...incluirNome } } } })
                        : null;
                    for (const sala of socket.rooms) if (sala.startsWith('consulta_') && sala !== `consulta_${consulta.id}`) await socket.leave(sala);
                    await socket.join(`consulta_${consulta.id}`);
                    if (!socket.connected || !['AGENDADO', 'EM_ANDAMENTO'].includes(consulta.status) || !socket.rooms.has(`consulta_${consulta.id}`)) throw new Error('Sala encerrada.');
                    return { id: consulta.id, historico: usandoMySQL ? historico.reverse().map(m => ({
                        id: m.id, idConsulta: m.idConsulta, emissor: m.idEmissor === consulta.idTarologo ? nomeProfissional(m.emissor) : m.emissor.nome,
                        idEmissor: m.idEmissor, tipoEmissor: m.idEmissor === consulta.idTarologo ? 'TAROLOGO' : 'CLIENTE',
                        mensagem: m.mensagem, horario: m.criadoEm.toISOString()
                    })) : [...(historicosMemory.get(consulta.id) || [])] };
                });
                if (!socket.connected || !socket.rooms.has(`consulta_${resultado.id}`)) throw new Error('Sala encerrada.');
                socket.emit('historico_mensagens', resultado.historico);
                if (protegido) protecao.atendimento = await protegido.consultar(resultado.id, identidade(), validarIdentidade);
                if (typeof ack === 'function') ack({ ok: true, idConsulta: resultado.id, historicoDisponivel: true, limiteHistorico: 100, mesaAstral: !!(obterMesa() || mesaMemory), ...protecao });
            } catch {
                socket.leave(`consulta_${idConsulta}`);
                await obterAtendimento()?.sair(socket.id).catch(() => {});
                if (typeof ack === 'function') ack({ ok: false, mensagem: 'Acesso negado à consulta.' });
            } finally { entrando = false; }
        });
        for (const [evento, tipo] of [['atendimento_pronto', 'PRONTO'], ['atendimento_presenca', 'PRESENCA']]) {
            socket.on(evento, async (dados, ack) => {
                try {
                    exigirPronto();
                    const protegido = obterAtendimento();
                    if (!protegido || !socket.connected || !socket.rooms.has(`consulta_${dados?.idConsulta}`)) throw new Error('Sala indisponível.');
                    const atendimento = await protegido.evento(socket.id, tipo, dados, validarIdentidade);
                    if (typeof ack === 'function') ack({ ok: true, atendimento });
                } catch {
                    await obterAtendimento()?.sair(socket.id).catch(() => {});
                    if (typeof ack === 'function') ack({ ok: false, mensagem: 'Presença não confirmada. Entre novamente na sala.' });
                }
            });
        }
        socket.on('enviar_mensagem', async (dados, ack) => {
            if (enviando) { if (typeof ack === 'function') ack({ ok: false, mensagem: 'Aguarde a confirmação da mensagem anterior.' }); return; }
            enviando = true;
            try {
                const mensagem = dados?.mensagem;
                if (typeof mensagem !== 'string' || !mensagem.trim() || mensagem.length > 2000) {
                    throw new Error('Mensagem inválida (máximo 2000 caracteres).');
                }
                const agora = Date.now();
                if (agora - ultimoEnvio.quando < 300) throw new Error('Envio muito rápido.');
                ultimoEnvio.quando = agora;
                const payload = await comConsulta(dados?.idConsulta, async ({ banco, usuario, consulta }) => {
                    if (!socket.rooms.has(`consulta_${consulta.id}`) || !['AGENDADO', 'EM_ANDAMENTO'].includes(consulta.status)) throw new Error('Você deve participar da sala desta consulta.');
                    const gravada = usandoMySQL ? await banco.mensagem.create({ data: {
                        idConsulta: consulta.id, idEmissor: usuario.id, mensagem: mensagem.trim()
                    } }) : { id: proximaMensagem++, criadoEm: new Date(agora) };
                    const mensagemPublica = {
                        idConsulta: consulta.id, emissor: usuario.nome, idEmissor: usuario.id, tipoEmissor: usuario.tipo,
                        mensagem: mensagem.trim(), id: gravada.id, horario: gravada.criadoEm.toISOString()
                    };
                    if (!usandoMySQL) {
                        const historico = historicosMemory.get(consulta.id) || [];
                        historicosMemory.set(consulta.id, [...historico, mensagemPublica].slice(-100));
                    }
                    return mensagemPublica;
                }, true);
                io.to(`consulta_${payload.idConsulta}`).emit('receber_mensagem', payload);
                if (typeof ack === 'function') ack({ ok: true, mensagem: payload });
            } catch (erro) {
                const mensagem = erro.status && erro.status < 500 ? erro.message :
                    (['Você deve participar da sala desta consulta.', 'Mensagem inválida (máximo 2000 caracteres).', 'Envio muito rápido.'].includes(erro.message)
                        ? erro.message : 'Não foi possível enviar a mensagem.');
                if (typeof ack === 'function') ack({ ok: false, mensagem });
            } finally { enviando = false; }
        });
    });
}
module.exports = { registrarChat, autorizarConsulta };
