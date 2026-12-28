'use strict';
const { randomUUID } = require('node:crypto');

module.exports = async function vincular(db, ...usuarios) {
    for (const u of usuarios) {
        u.sid = randomUUID();
        await db.sessaoConta.create({ data: {
            id: u.sid, usuarioId: u.id, expiraEm: new Date(Date.now() + 8 * 3600000),
            navegador: 'Teste', sistema: 'Teste'
        } });
    }
};
