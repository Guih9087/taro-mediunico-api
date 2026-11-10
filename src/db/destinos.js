'use strict';

// Política exclusiva do ambiente local provisionado para o TaroMediunico.
function destino(valor, usuario, banco) {
    const falha = () => { throw new Error('Destino MySQL ausente ou fora da configuracao local autorizada.'); };
    // $ literal é expansível pelo dotenv-expand do Prisma 6. Senhas com $ devem usar %24.
    if (typeof valor !== 'string' || /[\s\\$]/.test(valor)) falha();
    let url;
    try { url = new URL(valor); } catch { falha(); }
    // Não aceitar parâmetros que possam substituir TCP por socket ou outro destino.
    if (url.protocol !== 'mysql:' || url.hostname !== '127.0.0.1' || url.port !== '3307' ||
        url.search || url.hash || url.pathname !== '/' + banco) falha();
    let conta, senha;
    try { conta = decodeURIComponent(url.username); senha = decodeURIComponent(url.password); } catch { falha(); }
    if (conta !== usuario || !senha || /[\x00-\x1f\x7f]/.test(senha)) falha();
    // Além de conferir o destino por componentes, exigir uma serialização inequívoca.
    // Não devolver a senha decodificada nem a URL em mensagens/relatórios.
    let canonica;
    try { canonica = criarUrl(conta, banco, senha); } catch { falha(); }
    if (valor !== canonica) falha();
    return { host: url.hostname, port: 3307, database: banco, account: conta + '@127.0.0.1' };
}

function validarApi(env = process.env) {
    if (env.SHADOW_DATABASE_URL) throw new Error('A API nao pode receber SHADOW_DATABASE_URL.');
    return destino(env.DATABASE_URL, 'taro_dev', 'taromediunico_dev');
}

function validarMigracao(env = process.env) {
    const principal = destino(env.DATABASE_URL, 'taro_migrate', 'taromediunico_dev');
    const shadow = destino(env.SHADOW_DATABASE_URL, 'taro_migrate', 'taromediunico_shadow');
    if (principal.host === shadow.host && principal.port === shadow.port && principal.database === shadow.database) {
        throw new Error('Banco principal e shadow devem ser distintos.');
    }
    return { principal, shadow };
}

function criarUrl(usuario, banco, senha) {
    // Codificar também $, aspas e ! para evitar expansão pelo dotenv-expand do Prisma 6.
    const codificar = valor => encodeURIComponent(valor).replace(/[!'()*]/g,
        caractere => '%' + caractere.charCodeAt(0).toString(16).toUpperCase());
    return `mysql://${codificar(usuario)}:${codificar(senha)}@127.0.0.1:3307/${banco}`;
}

module.exports = { destino, validarApi, validarMigracao, criarUrl };
