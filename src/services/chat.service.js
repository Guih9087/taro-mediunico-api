'use strict';
const { verificarToken } = require('../middlewares/auth.middlewares');
const { usandoMySQL, prisma } = require('../db/client');
const { idPositivo } = require('../utils/validacao');

async function autorizarConsulta(usuario, idConsulta) {
    const id = idPositivo(idConsulta, 'ID da consulta');
    const consulta = usandoMySQL
        ? await prisma.consulta.findUnique({ where: { id } })
        : require('../controllers/consultas.controller').consultas.find(c => c.id === id);
    if (!consulta || !['AGENDADO', 'EM_ANDAMENTO'].includes(consulta.status)) return null;
    if (usuario.tipo === 'CLIENTE' && consulta.idCliente === usuario.id) return consulta;
    if (usuario.tipo === 'TAROLOGO' && consulta.idTarologo === usuario.id) return consulta;
    return null;
}

function registrarChat(io) {
    io.use(async (socket, next) => {
        try {
            const token = socket.handshake.auth?.token;
            if (typeof token !== 'string') throw new Error('Token ausente');
            socket.usuario = await verificarToken(token);
            socket.token = token;
            next();
        } catch { next(new Error('Autenticação do chat inválida.')); }
    });
    io.on('connection', socket => {
        require('./sessoes.service').registrarSessao(socket);
        const ultimoEnvio = { quando: 0 };
        socket.on('entrar_sala', async (idConsulta, ack) => {
            try {
                const usuario = await verificarToken(socket.token);
                const consulta = await autorizarConsulta(usuario, idConsulta);
                if (!consulta) throw new Error('Acesso negado à consulta.');
                socket.join(`consulta_${consulta.id}`);
                if (usandoMySQL) {
                    // Histórico limitado: nunca devolver mensagens de outras consultas.
                    const historico = await prisma.mensagem.findMany({ where: { idConsulta: consulta.id },
                        orderBy: { id: 'desc' }, take: 100, include: { emissor: { select: { nome: true, tipo: true } } } });
                    socket.emit('historico_mensagens', historico.reverse().map(m => ({
                        id: m.id, idConsulta: m.idConsulta, emissor: m.emissor.nome,
                        idEmissor: m.idEmissor, tipoEmissor: m.emissor.tipo,
                        mensagem: m.mensagem, horario: m.criadoEm.toISOString()
                    })));
                }
                if (typeof ack === 'function') ack({ ok: true, idConsulta: consulta.id });
            } catch {
                socket.leave(`consulta_${idConsulta}`);
                if (typeof ack === 'function') ack({ ok: false, mensagem: 'Acesso negado à consulta.' });
            }
        });
        socket.on('enviar_mensagem', async (dados, ack) => {
            try {
                const usuario = await verificarToken(socket.token);
                const consulta = await autorizarConsulta(usuario, dados?.idConsulta);
                if (!consulta || !socket.rooms.has(`consulta_${consulta.id}`)) {
                    throw new Error('Você deve participar da sala desta consulta.');
                }
                const mensagem = dados?.mensagem;
                if (typeof mensagem !== 'string' || !mensagem.trim() || mensagem.length > 2000) {
                    throw new Error('Mensagem inválida (máximo 2000 caracteres).');
                }
                const agora = Date.now();
                if (agora - ultimoEnvio.quando < 300) throw new Error('Envio muito rápido.');
                ultimoEnvio.quando = agora;
                const payload = {
                    idConsulta: consulta.id, emissor: usuario.nome, idEmissor: usuario.id, tipoEmissor: usuario.tipo,
                    mensagem: mensagem.trim(), horario: new Date(agora).toISOString()
                };
                if (usandoMySQL) {
                    const gravada = await prisma.mensagem.create({ data: {
                        idConsulta: consulta.id, idEmissor: usuario.id, mensagem: payload.mensagem
                    } });
                    payload.id = gravada.id;
                    payload.horario = gravada.criadoEm.toISOString();
                }
                io.to(`consulta_${consulta.id}`).emit('receber_mensagem', payload);
                if (typeof ack === 'function') ack({ ok: true });
            } catch (erro) {
                const mensagem = erro.status && erro.status < 500 ? erro.message :
                    (['Você deve participar da sala desta consulta.', 'Mensagem inválida (máximo 2000 caracteres).', 'Envio muito rápido.'].includes(erro.message)
                        ? erro.message : 'Não foi possível enviar a mensagem.');
                if (typeof ack === 'function') ack({ ok: false, mensagem });
            }
        });
    });
}
module.exports = { registrarChat, autorizarConsulta };
