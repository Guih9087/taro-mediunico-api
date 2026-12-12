'use strict';
// Criação manual de admin, sem endpoint público. Use variáveis de ambiente temporárias.
const bcrypt = require('bcryptjs');
const { usandoMySQL, prisma } = require('../src/db/client');
const { emailValido, senhaValida, texto } = require('../src/utils/validacao');
async function main() {
    if (!usandoMySQL) throw new Error('Configure DATABASE_MODE=mysql.');
    const email = emailValido(process.env.ADMIN_EMAIL);
    const senha = senhaValida(process.env.ADMIN_PASSWORD);
    if (senha.length < 12) throw new Error('Senha do administrador precisa ter no mínimo 12 caracteres.');
    const nome = texto(process.env.ADMIN_NAME || 'Administrador', 'Nome', 100, true);
    await prisma.$connect();
    const existente = await prisma.usuario.findUnique({ where: { email } });
    if (existente) throw new Error('E-mail já cadastrado. Não é possível promover uma conta existente por este comando.');
    const admin = await prisma.usuario.create({ data: {
        nome, email, senha: bcrypt.hashSync(senha, 12), tipo: 'ADMIN'
    }, select: { id: true, email: true, tipo: true } });
    console.log('Administrador criado com ID:', admin.id, 'e-mail:', admin.email);
}
main().catch(e => { console.error('Falha:', e.message); process.exitCode = 1; })
    .finally(async () => { if (prisma) await prisma.$disconnect(); });
