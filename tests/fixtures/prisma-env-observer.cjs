'use strict';

// Somente para testes: instrumenta em memória o CLI instalado, sem alterar node_modules.
// Nenhuma senha real entra neste processo. Bloquear qualquer tentativa de conexão.
const fs = require('node:fs');
const net = require('node:net');
const Module = require('node:module');
let conexoes = 0;
net.Socket.prototype.connect = function () {
    conexoes++;
    throw new Error('offline_network_forbidden');
};
const cli = require.resolve('prisma/build/index.js');
const versao = require('prisma/package.json').version;
if (versao !== '6.19.3') throw new Error('offline_prisma_version_changed');
let observado;
globalThis.__taroObservarAmbiente = function () {
    const principal = new URL(process.env.DATABASE_URL);
    if (process.env.TARO_OFFLINE_MODE === 'unsafe') {
        observado = {
            loaderExecuted: true, version: versao,
            hostChanged: principal.hostname !== '127.0.0.1',
            databaseChanged: principal.pathname !== '/taromediunico_dev'
        };
    } else {
        require(process.env.TARO_DESTINOS_MODULE).validarMigracao(process.env);
        if (process.env.DATABASE_URL !== process.env.TARO_EXPECTED_MAIN ||
            process.env.SHADOW_DATABASE_URL !== process.env.TARO_EXPECTED_SHADOW) {
            throw new Error('offline_effective_urls_changed');
        }
        observado = {
            loaderExecuted: true, version: versao, urlsUnchanged: true,
            rootEnvLoaded: process.env.TARO_ROOT_MARKER === 'root',
            schemaEnvLoaded: process.env.TARO_SCHEMA_MARKER === 'schema'
        };
    }
};
const carregar = Module._extensions['.js'];
Module._extensions['.js'] = function (modulo, arquivo) {
    if (arquivo !== cli) return carregar(modulo, arquivo);
    const fonte = fs.readFileSync(arquivo, 'utf8');
    // Identificador da função real tryLoadEnvs no bundle 6.19.3 revisado.
    // Uma alteração do bundle torna o teste inconclusivo e causa falha explícita.
    const marcador = 'function Ww(';
    if (fonte.split(marcador).length !== 2) throw new Error('offline_env_loader_changed');
    const instrumentada = fonte.replace(marcador,
        'function Ww(...args){const result=__taroLoaderOriginal(...args);globalThis.__taroObservarAmbiente();return result;}function __taroLoaderOriginal(');
    modulo._compile(instrumentada, arquivo);
};
process.on('exit', () => {
    if (!observado) { process.exitCode = 1; return; }
    fs.writeFileSync(process.env.TARO_OFFLINE_REPORT,
        JSON.stringify({ ...observado, networkAttempts: conexoes }));
    if (conexoes !== 0) process.exitCode = 1;
});
