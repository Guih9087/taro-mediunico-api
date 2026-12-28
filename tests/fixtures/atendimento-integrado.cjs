'use strict';
// Aplicação HTTP/Socket.IO real, persistência exclusivamente simulada em memória.
// Não importa client real, .env nem executa operações MySQL.
const { criarPrismaAtendimentoFake } = require('./atendimento-prisma-fake.cjs');
const { criarServicoPersistente } = require('../../src/services/atendimento/servico-persistente');
const { criarCoordenador } = require('../../src/services/atendimento/coordenador');
const { instalarFixture } = require('../../src/services/atendimento/runtime');
async function prepararIntegracao({ publicar, geracao = '11111111-1111-4111-8111-111111111111' } = {}) {
    if (process.env.DATABASE_MODE !== 'memory' || process.env.NODE_ENV !== 'test') throw new Error('Somente fixture offline.');
    const f = criarPrismaAtendimentoFake(); let tempo = f.inicio - 1000;
    f.controle.agora = () => tempo;
    const bcrypt = require('bcryptjs');
    f.adulterar(e => {
        for (const u of e.usuario) Object.assign(u, { nome: u.tipo === 'CLIENTE' ? 'Cliente Sintético' : 'Tarólogo Sintético',
            email: `sintetico${u.id}@example.test`, senha: bcrypt.hashSync('Somente-fixture-331D', 4) });
        Object.assign(e.usuario[1].perfilTarologo, { disponivel: true, valorMinutoCentavos: 300, valorConsultaCentavos: 3000 });
        e.usuario.push({ id: 3, nome: 'Terceiro Sintético', email: 'terceiro@example.test', ativo: true, tipo: 'CLIENTE', saldoCentavos: 0 });
        for (const u of e.usuario) u.sessoes = require('./sessao.cjs').lista();
    });
    // Substitui a fronteira de IO antes de carregar rotas, auth e chat.
    const clientPath = require.resolve('../../src/db/client');
    require.cache[clientPath] = { id: clientPath, filename: clientPath, loaded: true,
        exports: { usandoMySQL: true, prisma: f.prisma, encerrarBanco: async () => {} } };
    const criarServico = (g = geracao) => criarServicoPersistente({ prisma: f.prisma, habilitado: true,
        inicioPolitica: new Date(Math.min(f.inicio, Date.now()) - 86400000), geracaoProcesso: g, agora: () => tempo });
    const servico = criarServico();
    await f.prisma.$transaction(tx => servico.registrarNovaEmTransacao(tx, f.ler().consulta[0]), { isolationLevel: 'Serializable' });
    const eventos = require('../../src/services/consulta-eventos.service');
    const coordenador = criarCoordenador({ servico, publicar: publicar || eventos.publicarAtendimento,
        publicarConsulta: eventos.publicarEstadoConsulta });
    const restaurar = instalarFixture(coordenador);
    await coordenador.iniciarWorker();
    return { f, servico, coordenador, criarServico, restaurar,
        em(ms) { tempo = f.inicio + ms; }, emAbsoluto(t) { tempo = t; } };
}
module.exports = { prepararIntegracao };
