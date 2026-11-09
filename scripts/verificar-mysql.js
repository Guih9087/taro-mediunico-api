'use strict';
const { usandoMySQL, prisma } = require('../src/db/client');
async function main() {
    if (!usandoMySQL) throw new Error('Configure DATABASE_MODE=mysql no .env.');
    await prisma.$connect();
    const [usuarios, consultas, mensagens, movimentos] = await Promise.all([
        prisma.usuario.count(), prisma.consulta.count(), prisma.mensagem.count(), prisma.movimentoCarteira.count()
    ]);
    console.log('MySQL + Prisma conectados e tabelas acessíveis.');
    console.log({ usuarios, consultas, mensagens, movimentos });
}
main().catch(e => { console.error('Falha no MySQL:', e.message); process.exitCode = 1; })
    .finally(async () => { if (prisma) await prisma.$disconnect(); });
