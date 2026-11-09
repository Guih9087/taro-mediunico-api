'use strict';
// Executar SOMENTE no banco de desenvolvimento local: npm run db:seed
const bcrypt = require('bcryptjs');
const { demoEnabled } = require('../src/config');
const { usandoMySQL, prisma } = require('../src/db/client');

async function criarSomenteSeAusente(dados) {
    const existente = await prisma.usuario.findUnique({ where: { email: dados.email } });
    if (existente) { console.log(`Já existe: ${existente.email} (ID ${existente.id}); nenhum dado alterado.`); return existente; }
    const { saldoInicial = 0, ...data } = dados;
    return prisma.$transaction(async tx => {
        const usuario = await tx.usuario.create({ data: { ...data, saldoCentavos: saldoInicial } });
        if (saldoInicial > 0) await tx.movimentoCarteira.create({ data: {
            idUsuario: usuario.id, tipo: 'CREDITO_DEMO', valorCentavos: saldoInicial,
            chaveIdempotencia: `seed:usuario:${usuario.id}:credito`
        } });
        console.log(`Criado: ${usuario.email} (ID ${usuario.id})`);
        return usuario;
    });
}
async function main() {
    if (!usandoMySQL || !demoEnabled()) throw new Error('Seed requer DATABASE_MODE=mysql, DEMO_MODE=true e NODE_ENV diferente de production.');
    const u = new URL(process.env.DATABASE_URL);
    if (!['127.0.0.1', 'localhost', '::1'].includes(u.hostname)) throw new Error('Seed demo permitido apenas para MySQL local.');
    await prisma.$connect();
    const senha = bcrypt.hashSync('demo12345', 10);
    await criarSomenteSeAusente({ nome: 'Cliente Demo', email: 'cliente.demo@exemplo.test', senha, tipo: 'CLIENTE', saldoInicial: 10000 });
    await criarSomenteSeAusente({ nome: 'Cliente Demo 2', email: 'cliente2.demo@exemplo.test', senha, tipo: 'CLIENTE', saldoInicial: 5000 });
    await criarSomenteSeAusente({ nome: 'Astra Tarot', email: 'astra@taro.com', senha, tipo: 'TAROLOGO',
        perfilTarologo: { create: { especialidade: 'Cartomancia e Astrologia', bio: 'Leituras de tarot e astrologia.',
            valorConsultaCentavos: 10000, valorMinutoCentavos: 300, disponivel: true, status: 'APROVADO' } } });
    await criarSomenteSeAusente({ nome: 'Mestre Sol', email: 'sol@taro.com', senha, tipo: 'TAROLOGO',
        perfilTarologo: { create: { especialidade: 'Tarô de Marselha', bio: 'Leituras de tarot.',
            valorConsultaCentavos: 12000, valorMinutoCentavos: 400, disponivel: true, status: 'PENDENTE' } } });
    console.log('Seed concluído. Identifique os IDs exibidos acima (MySQL usa IDs globais).');
}
main().catch(e => { console.error('Falha no seed:', e.message); process.exitCode = 1; })
    .finally(async () => { if (prisma) await prisma.$disconnect(); });
