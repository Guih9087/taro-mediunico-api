'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { erroHttp } = require('../utils/validacao');

function simulacao(env = process.env) {
    return ['development','test'].includes(env.NODE_ENV) && ['localhost','127.0.0.1'].includes(env.HOST || '127.0.0.1');
}
const pasta = canal => path.join(os.homedir(), '.local/share/taro-mediunico/private',
    canal === 'sms' ? 'sms-teste' : 'correio-teste');

async function enviarTeste({ canal = 'email', finalidade, codigo, id, destino, email }) {
    if (!simulacao() || !/^[a-f0-9-]{36}$/.test(id)) throw erroHttp(503, 'Transporte indisponível.');
    const caixa = pasta(canal);
    await fs.mkdir(caixa, { recursive: true, mode: 0o700 });
    const parcial = canal === 'sms' ? 'Final ' + destino.slice(-4) : (destino || email).slice(0, 1) + '***';
    await fs.writeFile(path.join(caixa, id + '.txt'), [parcial, finalidade, codigo].join('\n'),
        { flag: 'wx', mode: 0o600 });
}

async function limparCorreio() {
    if (!simulacao()) return;
    for (const canal of ['email','sms']) {
        const caixa = pasta(canal);
        const arquivos = await fs.readdir(caixa).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
        for (const nome of arquivos.filter(x => /^[\da-f-]{36}\.txt$/.test(x))) {
            const arquivo = path.join(caixa, nome);
            const info = await fs.lstat(arquivo);
            if (info.isFile() && info.mtimeMs <= Date.now() - 600000) await fs.unlink(arquivo);
        }
    }
}
module.exports = { enviarTeste, limparCorreio, simulacao };
