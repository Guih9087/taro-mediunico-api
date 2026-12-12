'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const g = require('../scripts/mesa-mysql-isolado'), { contrato } = require('../scripts/mesa-mysql-estrutura');
const { validarPedido, preflight, CONFIRMACAO } = require('../scripts/provisionar-mesa-mysql');
test('Guardião Mesa aceita somente banco, host, porta e contas expressamente autorizados', () => {
    const url = g.criarUrl(g.CONTA, g.BANCO, 'FICTICIO_123'); assert.equal(g.validarUrl(url).database, g.BANCO);
    for (const banco of ['taromediunico_dev','taromediunico_shadow','taromediunico_tempo_validacao','information_schema']) assert.throws(() => g.validarUrl(g.criarUrl(g.CONTA,banco,'FICTICIO_123')));
    for (const alterado of [url.replace('127.0.0.1','localhost'),url.replace(':3307',':3306'),url+'?socket=/tmp/mysql.sock',url.replace(g.CONTA,'root')]) assert.throws(() => g.validarUrl(alterado));
    assert.throws(() => require('../src/db/destinos').validarApi({ DATABASE_URL: url }));
    assert.throws(() => require('../src/db/destinos').validarMigracao({ DATABASE_URL: url, SHADOW_DATABASE_URL: url }));
});
test('Pedido administrativo não aceita bancos alternativos, relatório externo ou conta SQL arbitrária', () => {
    const e = { administrador: 'root', senhaAdministrador: 'FICTICIO_123', confirmacao: CONFIRMACAO, endpoint: '127.0.0.1:3307/'+g.BANCO,
        relatorio: path.join(os.tmpdir(),'taro-mesa-mysql-12345678-1234-1234-1234-123456789012.json') };
    assert.ok(validarPedido(e).startsWith('mysql://'));
    for (const x of [{ endpoint:'127.0.0.1:3307/taromediunico_dev' },{ confirmacao:'GENERICA' },{ administrador:"root';DROP" },{ relatorio:path.join(process.cwd(),'relatorio.json') }]) assert.throws(() => validarPedido({...e,...x}));
});
function fake(override = {}) {
    return { $queryRaw: async strings => {
        const sql = strings.join('?');
        if (sql.includes('VERSION()')) return [{ versao:'8.4.13',porta:3307,host:'127.0.0.1',conta:'root@localhost',papeis:'',revogacoes:0,logGeral:0,...override }];
        if (sql === 'SHOW GRANTS') return [{ grant:'GRANT ALL PRIVILEGES ON *.* TO `root`@`localhost` WITH GRANT OPTION' }];
        if (sql.includes('SCHEMATA')) return override.banco ? [{ SCHEMA_NAME:g.BANCO }] : [];
        if (sql.includes('mysql.user')) return override.contaExistente ? [{ User:g.CONTA,Host:'127.0.0.1' }] : [];
        throw new Error('SQL não previsto');
    }, $executeRawUnsafe: async () => { throw new Error('Preflight nunca pode escrever'); } };
}
test('Preflight somente leitura recusa identidade divergente, banco existente e conta preexistente', async () => {
    assert.equal((await preflight(fake(),'root')).bancoAusente,true);
    for (const x of [{ versao:'8.0.1' },{ porta:3306 },{ host:'0.0.0.0' },{ logGeral:1 },{ conta:'outro@localhost' },{ banco:true },{ contaExistente:true }]) await assert.rejects(preflight(fake(x),'root'));
});
test('Contrato efetivo reúne três migrations, 16 tabelas, 148 colunas, 54 índices, 27 FKs e 36 CHECKs', () => {
    const e=contrato(); assert.deepEqual(Object.fromEntries(Object.entries(e).map(([k,v])=>[k,v.length])),{tabelas:16,colunas:148,indices:54,fks:27,checks:36});
    assert.ok(e.colunas.find(c=>c.tabela==='movimentocarteira'&&c.nome==='chaveidempotencia').collation==='utf8mb4_0900_bin');
});
test('Client e cadeia de três migrations são gerados em TEMP; hashes ativos permanecem iguais', () => {
    const antes=g.manifesto(), a=g.prepararClient();
    try { assert.deepEqual(g.manifesto(),antes); assert.equal(require(path.join(a.client,'index.js')).Prisma.dmmf.datamodel.models.length,16);
        assert.deepEqual(fs.readdirSync(path.join(a.pasta,'migrations')).sort(),[...g.NOMES,'migration_lock.toml'].sort());
        assert.ok(!fs.readFileSync(path.join(a.pasta,'schema.prisma'),'utf8').includes('shadowDatabaseUrl'));
    } finally { g.removerTemporario(a.pasta); }
    assert.throws(()=>g.removerTemporario(process.cwd()));
});
test('Helpers locais: DPAPI e ACL em diretório descartável; parada recusa processo de outro comando', () => {
    const { spawnSync } = require('node:child_process'), pasta=fs.mkdtempSync(path.join(os.tmpdir(),'taro-mesa-acl-'));
    const env={...g.ambienteLimpo(),LOCALAPPDATA:pasta};
    const executar=(arquivo,args=[],input='')=>spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(g.raiz,'scripts',arquivo),...args],{env,input,encoding:'utf8',windowsHide:true,timeout:10000});
    try {
        const dados={fixture:'SEM_CREDENCIAL_REAL'};
        assert.equal(executar('Mesa-Validacao-Segredos.ps1',['-Acao','guardar'],JSON.stringify(dados)).status,0);
        const lido=executar('Mesa-Validacao-Segredos.ps1',['-Acao','ler']);assert.equal(lido.status,0);assert.deepEqual(JSON.parse(lido.stdout),dados);
        assert.equal(executar('Mesa-Validacao-Segredos.ps1',['-Acao','guardar'],JSON.stringify(dados)).status,1,'Não sobrescreve credencial existente');
        const demo={processo:process.pid,cliente:{email:'fixture@example.test',senha:'SEM_CREDENCIAL_REAL'},tarologo:{email:'fixture-t@example.test',senha:'SEM_CREDENCIAL_REAL'}};
        assert.equal(executar('Mesa-Demo-Acesso.ps1',[],JSON.stringify(demo)).status,0);
        assert.equal(executar('Mesa-Demo-Acesso.ps1',['-Acao','parar']).status,1,'PID válido de outro comando não pode ser encerrado');
        assert.doesNotThrow(()=>process.kill(process.pid,0));
    } finally {
        const real=fs.realpathSync.native(pasta), relativo=path.relative(fs.realpathSync.native(os.tmpdir()),real);
        assert.match(relativo,/^taro-mesa-acl-[^\\/]+$/);fs.rmSync(real,{recursive:true,force:true});
    }
});
