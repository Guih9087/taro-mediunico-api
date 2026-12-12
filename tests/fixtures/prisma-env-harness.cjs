'use strict';
const { parseEnv } = require('node:util');

// Modelo deliberadamente pequeno do cenário de dotenv/expansão. Não é o
// carregador real do bundle Prisma e não importa CLI, rede ou sistema de arquivos.
function simularCarregamento(env, raiz = '', schema = '') {
    const carregado = { ...parseEnv(raiz), ...parseEnv(schema), ...env };
    return Object.fromEntries(Object.entries(carregado).map(([nome, valor]) => [nome,
        String(valor).replace(/\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g,
            (_, longo, curto) => carregado[longo || curto] || '')
    ]));
}

module.exports = { simularCarregamento };
