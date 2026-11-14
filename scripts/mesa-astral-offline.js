'use strict';
// CLI restrita: schema/datamodel apenas. Não carrega .env nem instancia driver.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawnSync } = require('node:child_process');
const raiz = path.resolve(__dirname, '..');
const pastaCandidato = path.join(raiz, 'prisma/candidatos/mesa-astral-v1');
function montarSchema() {
    return fs.readFileSync(path.join(raiz, 'prisma/atendimento.schema.prisma'), 'utf8')
        .replace('model Usuario {', 'model Usuario {\n  operacoesMesaAstral OperacaoMesaAstral[]')
        .replace('model Consulta {', 'model Consulta {\n  mesaAstral MesaAstral?') + '\n' +
        fs.readFileSync(path.join(pastaCandidato, 'adicoes.prisma'), 'utf8');
}
function executarOffline(comando) {
    if (!['validate', 'diff', 'generate'].includes(comando)) throw new Error('Comando offline não permitido.');
    if (require('prisma/package.json').version !== '6.19.3') throw new Error('Versão do Prisma não validada.');
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'taro-mesa-prisma-'));
    try {
        let schema = fs.readFileSync(path.join(pastaCandidato, 'schema.prisma'), 'utf8');
        if (schema.replace(/\r\n/g, '\n') !== montarSchema().replace(/\r\n/g, '\n')) throw new Error('Candidato diverge da base ativa e das adições.');
        const base = path.join(pasta, 'base.prisma'), destino = path.join(pasta, 'schema.prisma');
        fs.writeFileSync(base, fs.readFileSync(path.join(raiz, 'prisma/atendimento.schema.prisma')));
        if (comando === 'generate') {
            const gerador = path.join(path.dirname(require.resolve('@prisma/client/package.json')), 'generator-build/index.js').replace(/\\/g, '/');
            schema = schema.replace('provider = "prisma-client-js"', `provider = ${JSON.stringify(`node "${gerador}"`)}\n  output = ${JSON.stringify(path.join(pasta, 'client').replace(/\\/g, '/'))}`);
        }
        fs.writeFileSync(destino, schema);
        const bloqueio = path.join(pasta, 'offline.cjs');
        fs.writeFileSync(bloqueio, "require('node:net').Socket.prototype.connect=function(){throw Error('SEM_REDE')};globalThis.fetch=function(){throw Error('SEM_REDE')};");
        const env = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
        Object.assign(env, { DATABASE_URL: 'mysql://offline:offline@127.0.0.1:1/mesa_offline',
            SHADOW_DATABASE_URL: 'mysql://offline:offline@127.0.0.1:1/mesa_shadow_offline',
            CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1', PRISMA_GENERATE_SKIP_AUTOINSTALL: '1' });
        const args = comando === 'diff' ? ['migrate', 'diff', '--from-schema-datamodel', base, '--to-schema-datamodel', destino, '--script'] : [comando, '--schema', destino];
        const r = spawnSync(process.execPath, ['--require', bloqueio, require.resolve('prisma/build/index.js'), ...args], {
            cwd: pasta, env, encoding: 'utf8', windowsHide: true, timeout: 60000 });
        if (r.status !== 0 || r.error) throw new Error('Verificação candidata falhou: ' + (r.stderr || '').replace(/mysql:\/\/\S+/g, '[URL offline]'));
        if (comando === 'generate') require('../src/services/mesa-astral/preflight-candidato')
            .verificarClientCandidato(require(path.join(pasta, 'client')).Prisma);
        return comando === 'diff' ? r.stdout : `Prisma candidato: ${comando} OK (offline; client ativo preservado).`;
    } finally {
        const relativo = path.relative(path.resolve(os.tmpdir()), path.resolve(pasta));
        if (relativo.startsWith('..') || path.isAbsolute(relativo) || !/^taro-mesa-prisma-[^\\/]+$/.test(relativo)) throw new Error('Diretório temporário inválido.');
        fs.rmSync(pasta, { recursive: true, force: true });
    }
}
if (require.main === module) {
    try {
        const [comando, ...extras] = process.argv.slice(2);
        if (extras.length) throw new Error('Argumentos extras não permitidos.');
        process.stdout.write(executarOffline(comando) + '\n');
    } catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { montarSchema, executarOffline };
