'use strict';
// Guardião adicional exclusivo da Etapa 3.3.2-C. Não altera destinos.js.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { spawnSync, execFileSync } = require('node:child_process');
const { destino, criarUrl } = require('../src/db/destinos');
const { verificarClientCandidato } = require('../src/services/mesa-astral/preflight-candidato');
const raiz = path.resolve(__dirname, '..');
const BANCO = 'taromediunico_mesa_validacao', MIGRADOR = 'taro_mesa_migrate', CONTA = 'taro_mesa_teste';
const NOMES = ['20261110000000_inicial', '20261113000000_atendimento_tempo_v1', '20261114000000_mesa_astral_v1'];
const arquivoMigration = n => path.join(raiz, n === NOMES[2] ? 'prisma/candidatos/mesa-astral-v1/migrations' : 'prisma/migrations', n, 'migration.sql');
const sha = b => createHash('sha256').update(b).digest('hex');
function ambienteLimpo() {
    return Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'LOCALAPPDATA']
        .filter(k => process.env[k]).map(k => [k, process.env[k]]));
}
function manifesto() {
    const arquivos = ['prisma/schema.prisma', 'prisma/atendimento.schema.prisma', 'prisma/candidatos/mesa-astral-v1/schema.prisma',
        ...NOMES.map(n => path.relative(raiz, arquivoMigration(n)))];
    execFileSync('git', ['ls-files', '--error-unmatch', '--', ...arquivos], { cwd: raiz, stdio: 'pipe', windowsHide: true });
    if (execFileSync('git', ['diff', 'HEAD', '--', ...arquivos.slice(1)], { cwd: raiz, encoding: 'utf8', windowsHide: true }).trim()) throw new Error('ARTEFATOS_ALTERADOS');
    const ativo = fs.readFileSync(path.join(raiz, arquivos[0]), 'utf8').replace(/\r/g, '');
    if (sha(ativo) !== 'd5a7c8d492d083b51358c128c7bc1e0cba444b4cb283e72a32bf3d148c41da5f' && ![arquivos[1],arquivos[2]].some(p => fs.readFileSync(path.join(raiz,p),'utf8').replace(/\r/g,'') === ativo)) throw new Error('SCHEMA_ATIVO_NAO_APROVADO');
    return { schemaAtivo: sha(fs.readFileSync(path.join(raiz, arquivos[0]))),
        clientAtivo: sha(fs.readFileSync(path.join(raiz, 'node_modules/.prisma/client/index.js'))),
        schemaCandidato: sha(fs.readFileSync(path.join(raiz, arquivos[2]))),
        migrations: NOMES.map(nome => ({ nome, checksum: sha(fs.readFileSync(arquivoMigration(nome))) })) };
}
function validarUrl(url, conta = CONTA) { return destino(url, conta, BANCO); }
function removerTemporario(pasta) {
    const absoluto = fs.realpathSync.native(path.resolve(pasta)), relativo = path.relative(fs.realpathSync.native(os.tmpdir()), absoluto);
    if (!/^taro-mesa-real-[a-f0-9-]{36}$/.test(relativo) || path.isAbsolute(relativo)) throw new Error('TEMP_RECUSADO');
    fs.rmSync(absoluto, { recursive: true, force: true });
}
function prepararClient() {
    if (require('prisma/package.json').version !== '6.19.3') throw new Error('PRISMA_RECUSADO');
    const aprovado = manifesto(), pasta = path.join(os.tmpdir(), 'taro-mesa-real-' + randomUUID());
    fs.mkdirSync(pasta);
    try {
        const client = path.join(pasta, 'client');
        const gerador = path.join(path.dirname(require.resolve('@prisma/client/package.json')), 'generator-build/index.js').replaceAll('\\', '/');
        let schema = fs.readFileSync(path.join(raiz, 'prisma/candidatos/mesa-astral-v1/schema.prisma'), 'utf8')
            .replace(/^\s*shadowDatabaseUrl\s*=.*\r?\n/gm, '');
        schema = schema.replace('provider = "prisma-client-js"', `provider = ${JSON.stringify(`node "${gerador}"`)}\n  output = ${JSON.stringify(client.replaceAll('\\', '/'))}`);
        fs.writeFileSync(path.join(pasta, 'schema.prisma'), schema);
        const bloqueio = path.join(pasta, 'offline.cjs');
        fs.writeFileSync(bloqueio, "require('node:net').Socket.prototype.connect=function(){throw Error('SEM_REDE')};globalThis.fetch=function(){throw Error('SEM_REDE')};");
        const env = { ...ambienteLimpo(), DATABASE_URL: 'mysql://offline:offline@127.0.0.1:1/mesa_offline',
            PRISMA_GENERATE_SKIP_AUTOINSTALL: '1', CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' };
        const r = spawnSync(process.execPath, ['--require', bloqueio, require.resolve('prisma/build/index.js'), 'generate', '--schema', path.join(pasta, 'schema.prisma')],
            { cwd: pasta, env, encoding: 'utf8', windowsHide: true, timeout: 60000 });
        if (r.status !== 0 || r.error) throw new Error('CLIENT_ISOLADO_FALHOU');
        verificarClientCandidato(require(path.join(client, 'index.js')).Prisma);
        fs.mkdirSync(path.join(pasta, 'migrations'));
        fs.writeFileSync(path.join(pasta, 'migrations/migration_lock.toml'), 'provider = "mysql"\n');
        for (const m of aprovado.migrations) {
            fs.mkdirSync(path.join(pasta, 'migrations', m.nome));
            const bytes = fs.readFileSync(arquivoMigration(m.nome)); if (sha(bytes) !== m.checksum) throw new Error('MIGRATION_MUDOU');
            fs.writeFileSync(path.join(pasta, 'migrations', m.nome, 'migration.sql'), bytes);
        }
        return { pasta, client, aprovado };
    } catch (e) { removerTemporario(pasta); throw e; }
}
async function identidade(db, conta) {
    const [r] = await db.$queryRaw`SELECT DATABASE() AS banco,CURRENT_USER() AS conta,VERSION() AS versao,@@port AS porta,@@bind_address AS host,CURRENT_ROLE() AS papel`;
    if (r.banco !== BANCO || r.conta !== `${conta}@127.0.0.1` || r.versao !== '8.4.13' || Number(r.porta) !== 3307 || r.host !== '127.0.0.1' || r.papel !== 'NONE') throw new Error('IDENTIDADE_RECUSADA');
    const grants = (await db.$queryRaw`SHOW GRANTS`).map(r => String(Object.values(r)[0]));
    const esperado = conta === MIGRADOR ? ['ALTER', 'CREATE', 'INDEX', 'INSERT', 'REFERENCES', 'SELECT', 'UPDATE'] : ['DELETE', 'INSERT', 'SELECT', 'UPDATE'];
    let local = false;
    for (const g of grants) {
        if (g === `GRANT USAGE ON *.* TO \`${conta}\`@\`127.0.0.1\``) continue;
        const fim = ` ON \`${BANCO.replaceAll('_', '\\_')}\`.* TO \`${conta}\`@\`127.0.0.1\``;
        if (local || !g.startsWith('GRANT ') || !g.endsWith(fim) || g.slice(6, -fim.length).split(', ').sort().join(',') !== esperado.join(',')) throw new Error('PRIVILEGIOS_RECUSADOS');
        local = true;
    }
    if (!local || grants.length > 2) throw new Error('PRIVILEGIOS_RECUSADOS');
    return { banco: r.banco, conta: r.conta, versao: r.versao, porta: Number(r.porta), host: r.host, privilegiosRestritos: true };
}
async function deploy(artefatos, url, db) {
    validarUrl(url, MIGRADOR); await identidade(db, MIGRADOR);
    if ((await db.$queryRaw`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()`).length) throw new Error('DESTINO_DEPLOY_NAO_VAZIO');
    if (JSON.stringify(manifesto()) !== JSON.stringify(artefatos.aprovado)) throw new Error('ARTEFATOS_MUDARAM');
    const env = Object.freeze({ ...ambienteLimpo(), DATABASE_URL: url, PRISMA_GENERATE_SKIP_AUTOINSTALL: '1', CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' });
    validarUrl(env.DATABASE_URL, MIGRADOR);
    const r = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', path.join(artefatos.pasta, 'schema.prisma')],
        { cwd: artefatos.pasta, env, encoding: 'utf8', windowsHide: true, timeout: 120000 });
    if (r.status !== 0 || r.error) throw new Error('DEPLOY_FALHOU_SEM_RETRY');
}
function segredos(acao, dados) {
    if (!['guardar', 'ler'].includes(acao)) throw new Error('ACAO_PRIVADA_RECUSADA');
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'Mesa-Validacao-Segredos.ps1'), '-Acao', acao],
        { input: dados ? JSON.stringify(dados) : '', encoding: 'utf8', windowsHide: true, env: ambienteLimpo(), timeout: 10000 });
    if (r.status !== 0 || r.error) throw new Error('ARMAZENAMENTO_LOCAL_PRIVADO_FALHOU');
    return acao === 'ler' ? JSON.parse(r.stdout) : JSON.parse(r.stdout);
}
module.exports = { BANCO, MIGRADOR, CONTA, NOMES, raiz, sha, criarUrl, validarUrl, ambienteLimpo, manifesto, prepararClient, identidade, deploy, segredos, removerTemporario, arquivoMigration };
