'use strict';
const { validarApi } = require('../src/db/destinos');
const { verificarConexao } = require('./mysql-readonly');
async function main() {
    if (process.env.DATABASE_MODE !== 'mysql') throw new Error('Configure DATABASE_MODE=mysql no .env.');
    validarApi();
    const resultado = await verificarConexao(process.env.DATABASE_URL, 'taro_dev', 'taromediunico_dev');
    console.log(JSON.stringify(resultado, null, 2));
}
main().catch(() => { console.error('Falha na verificacao MySQL; detalhes de conexao suprimidos.'); process.exitCode = 1; });
