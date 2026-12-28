'use strict';
// MySQL 8.4 descartável, sem rede. Nunca usa as URLs do ambiente de trabalho.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
const raiz = path.resolve(__dirname, '../..');
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'taro-cadastro-'));
const mysql = path.resolve(process.env.MYSQL_HOME || path.join(os.homedir(), '.local/share/taro-mediunico/mysql'));
const socket = path.join(pasta, 'mysql.sock');
const nome = 'taromediunico_dev';
const cli = ['--no-defaults', '--socket=' + socket, '-uroot'];
const url = 'mysql://root@localhost/' + nome + '?socket=' + encodeURIComponent(socket);
const ambiente = { PATH: process.env.PATH, HOME: pasta, DATABASE_URL: url,
    SHADOW_DATABASE_URL: url.replace(nome, 'shadow'), CHECKPOINT_DISABLE: '1',
    LD_LIBRARY_PATH: mysql + '/usr/lib/x86_64-linux-gnu' };
function executar(bin, args, input) {
    execFileSync(bin, args, { cwd: pasta, env: ambiente, input, timeout: 60000, stdio: ['pipe','pipe','inherit'] });
}
function migrar() {
    executar(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate','deploy','--schema', path.join(pasta, 'schema.prisma')]);
}
async function iniciar() {
    const dest = path.join(pasta, 'migrations');
    const origem = path.join(raiz, 'prisma/migrations');
    const nova = '20261216000000_cadastro_profissional';
    const acesso = '20261221000000_acesso_conta';
    const adicionais = [
        '20261228000000_oferta',
        '20261228010000_moderacao',
        '20261228020000_favoritos',
        '20261228030000_agenda',
        '20261228040000_notificacoes',
        '20261228050000_patrocinadores',
    ];
    const seguranca = '20261223000000_seguranca';
    const historico = '20261221220000_historico_candidatura';
    fs.copyFileSync(path.join(raiz, 'prisma/schema.prisma'), path.join(pasta, 'schema.prisma'));
    fs.cpSync(origem, dest, { recursive: true, filter: f => ![nova, acesso, historico, seguranca, ...adicionais].includes(path.basename(f)) });
    const args = ['--no-defaults','--basedir=' + mysql,'--datadir=' + pasta + '/data','--log-error=' + pasta + '/mysql.log'];
    executar(mysql + '/bin/mysqld', [...args,'--initialize-insecure']);
    const ligar = () => executar(mysql + '/bin/mysqld', [...args,'--daemonize','--skip-networking','--skip-log-bin','--mysqlx=OFF',
        '--secure-file-priv=NULL','--pid-file=' + pasta + '/pid','--socket=' + socket]);
    ligar();
    async function validar() {
        executar(mysql + '/bin/mysql', cli, 'CREATE DATABASE taromediunico_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;');
        if (process.argv.includes('--vazio')) {
            for (const m of [nova,acesso,historico,seguranca,...adicionais])
                fs.cpSync(path.join(origem,m),path.join(dest,m),{recursive:true});
            migrar();
            const { PrismaClient } = require('@prisma/client');
            const vazio = new PrismaClient({datasources:{db:{url}}});
            try {
                const contrato = await require('../../src/db/estrutura-mesa').verificarEstrutura(vazio,{banco:nome,cadastro:true});
                assert.equal(contrato.migrations,7 + adicionais.length);
                assert.equal(await vazio.usuario.count(),0);
                assert.equal(await vazio.eventoSeguranca.count(),0);
                console.log('OK banco vazio, todas as migrações, sem histórico artificial');
            } finally { await vazio.$disconnect(); }
            return;
        }
        migrar();
        executar(mysql + '/bin/mysql', [...cli, '--default-character-set=utf8mb4', nome], `
            INSERT INTO Usuario (nome,email,senha,tipo,atualizadoEm) VALUES
            ('Antiga','antiga@example.test','sem-login','TAROLOGO',NOW()),('Cliente','c@example.test','sem-login','CLIENTE',NOW());
            INSERT INTO PerfilTarologo (usuarioId,status,bio,disponivel,valorMinutoCentavos) VALUES (1,'APROVADO','Perfil antigo',true,100);
            INSERT INTO Consulta (idCliente,idTarologo,dataHora,fimPrevisto,duracaoMinutos,valorCentavos,status,atualizadoEm,valorMinutoCentavosAplicado)
            VALUES (2,1,'2030-01-01 12:00','2030-01-01 12:10',10,1000,'AGENDADO',NOW(),100);
            INSERT INTO Mensagem (idConsulta,idEmissor,mensagem) VALUES (1,2,'Histórico sintético');`);
        fs.cpSync(path.join(origem,nova), path.join(dest,nova), { recursive: true });
        migrar();
        fs.cpSync(path.join(origem,acesso), path.join(dest,acesso), { recursive: true });
        migrar();
        fs.cpSync(path.join(origem,historico), path.join(dest,historico), { recursive: true });
        migrar();
        fs.cpSync(path.join(origem,seguranca), path.join(dest,seguranca), { recursive: true });
        migrar();
        for (const nome of adicionais) {
            fs.cpSync(path.join(origem,nome),path.join(dest,nome),{recursive:true});
            migrar();
        }
        Object.assign(process.env, ambiente, { NODE_ENV: 'development', HOST: '127.0.0.1', DATABASE_MODE: 'mysql',
            ATENDIMENTO_PROTEGIDO: 'false', ATENDIMENTO_CONFIRMACAO: '', ATENDIMENTO_INICIO_POLITICA: '',
            MESA_ASTRAL_PERSISTENTE: 'false', MESA_ASTRAL_CONFIRMACAO: '', CADASTRO_SINTETICO: 'true', JWT_SECRET: randomBytes(48).toString('hex') });
        const { PrismaClient } = require('@prisma/client');
        const db = new PrismaClient({ datasources: { db: { url } } });
        try {
            const resultado = await require('../../src/db/estrutura-mesa').verificarEstrutura(db, { banco: nome, cadastro: true });
            console.log('Contrato conferido', resultado);
            if (!process.argv.includes('--mesa-seguranca')) return await testar(db);
            return await require('./mesa-seguranca.cjs')(db);
        } finally { await db.$disconnect(); }
    }
    async function rodar() {
        const conferir = await validar();
        if (conferir) {
            const { PrismaClient } = require('@prisma/client');
            executar(mysql + '/bin/mysqladmin', [...cli,'shutdown']);
            ligar();
            const novo = new PrismaClient({datasources:{db:{url}}});
            try { await conferir(novo); } finally { await novo.$disconnect(); }
        }
    }
    try { await rodar(); } finally {
        executar(mysql + '/bin/mysqladmin', [...cli,'shutdown']);
        fs.rmSync(pasta, { recursive: true });
    }
}
async function testar(db) {
    const express = require('express'), app = express();
    const senha = randomBytes(18).toString('hex');
    const bcrypt = require('bcryptjs');
    const criarAdmin = email => db.usuario.create({ data: { nome: 'Teste', email, tipo: 'ADMIN', senha: bcrypt.hashSync(senha, 10) } });
    const admin = await criarAdmin('admin@example.test');
    await criarAdmin('sem-permissao@example.test');
    process.env.CADASTRO_REVISORES = String(admin.id);
    const cliente = require.resolve('../../src/db/client');
    require.cache[cliente] = { id: cliente, filename: cliente, loaded: true, exports: { usandoMySQL: true, prisma: db } };
    const jornada=process.argv.includes('--jornada') ? require('./jornada.cjs') : null;
    const coordenador=jornada?.preparar(db);
    const { montar } = require('../../src/routes/cadastro.routes');
    const { expurgar, politica } = require('../../src/services/cadastro/retencao');
    const { documentos } = require('../../src/services/cadastro/termos');
    const { amostra } = require('../../src/services/cadastro/arquivos');
    const cartas = new Map();
    let tempo = Date.now(), docs = documentos(politica());
    app.use(require('../../src/middlewares/seguranca.middleware').cabecalhosSeguranca);
    app.use(express.static(path.join(raiz, 'public')));
    app.use('/vendor/three', express.static(path.join(raiz,'node_modules/three/build')));
    app.use(express.json({ limit: '16kb' }));
    app.use('/cadastro', montar(db, { entregar: d => cartas.set(d.id, d), agora: () => new Date(tempo), textos: () => docs }));
    const mensagens = [];
    if (jornada || process.argv.includes('--acesso')) app.use('/auth', require('../../src/routes/acesso.routes').montar({
        entregar: async d => mensagens.push(d), agora: () => tempo
    }));
    for (const rota of ['admin','auth','tarologos','consultas','avaliacoes']) app.use('/' + rota, require('../../src/routes/' + rota + '.routes'));
    app.use('/clientes', require('../../src/routes/cliente.routes'));
    app.use(require('../../src/middlewares/erro.middleware'));
    const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const io = new (require('socket.io').Server)(server);
    require('../../src/services/chat.service').registrarChat(io);
    const base = 'http://127.0.0.1:' + server.address().port;
    async function pedir(token, rota, body, esperado = 200, method = body ? 'POST' : 'GET') {
        const png = Buffer.isBuffer(body);
        const r = await fetch(base + rota, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}),
            'Content-Type': png ? 'image/png' : 'application/json' }, body: png ? body : JSON.stringify(body) });
        if (/^\/(cadastro|admin\/usuarios)\//.test(rota)) assert.match(r.headers.get('cache-control'), /no-store/);
        const resposta = r.headers.get('content-type')?.includes('image/png') ? Buffer.from(await r.arrayBuffer()) : await r.json();
        if (esperado) assert.equal(r.status, esperado, method + ' ' + rota + ' ' + r.status + ' ' + (resposta.mensagem || ''));
        return esperado ? resposta : r.status;
    }
    const login = async email => (await pedir(null,'/auth/login',{email, senha})).token;
    const novo = async email => {
        const r = await pedir(null, '/tarologos', { celular: '(11) 90000-0001', email, senha, nome: 'Cartas' }, 201);
        return { token: await login(email), id: r.tarologo.id };
    };
    try {
        if (process.argv.includes('--acesso')) {
            return await require('./acesso.cjs')({ base, db, pedir, senha, mensagens, avancar: ms => { tempo += ms; } });
        }
        if (process.argv.includes('--acesso-ui')) {
            const { email, id } = await db.usuario.update({ where: { id: 2 }, data: { senha: bcrypt.hashSync(senha, 10) } });
            return await require('../browser/acesso.cjs')({ base, email, id, senha, celular: '(11) 90000-0008' });
        }
        if (process.argv.includes('--cliente-ui')) {
            return await require('../browser/cadastro.cjs')(base, senha, cartas, true);
        }
        // Rodada independente para manter o limite de logins por IP também nos testes.
        if (process.argv.includes('--retomada')) {
            return await require('../browser/retomada.cjs')({ base, db, pedir, senha });
        }
        const adm = await login(admin.email), outroAdm = await login('sem-permissao@example.test');
        const credenciais = { email: 'c@example.test', senha };
        const conta = await db.usuario.update({ where: { id: 2 }, data: { saldoCentavos: 12345, senha: bcrypt.hashSync(senha, 10) } });
        const tc = await login(conta.email);
        if (process.argv.includes('--responsivo')) {
            const ctx={base,db,pedir,senha,admin,adm,tc,docs};
            const {dupla}=await require('./central-dados.cjs')(ctx);
            await pedir(tc,'/clientes/favoritos/'+dupla.id,undefined,200,'PUT');
            return await require('../browser/responsivo.cjs')(ctx,dupla);
        }
        if (process.argv.includes('--central')) {
            await require('./seguranca.cjs')({db,tc,adm,pedir,login,base});
            return await require('./central.cjs')({ base, db, pedir, senha, admin, adm, outroAdm, tc, login, docs });
        }
        const comprador=await jornada?.cadastrar({db,pedir,senha,login,mensagens,avancar:()=>{tempo+=61000;}});
        const saldo = await pedir(tc, '/clientes/saldo'), historico = await pedir(tc, '/consultas/minhas');
        assert.equal(saldo.saldo, 123.45);
        assert.equal(historico[0].id, 1);
        await pedir(null, '/auth/candidatura', {}, 401);
        await pedir(adm, '/auth/candidatura', {}, 403);
        await pedir(tc, '/auth/candidatura', { id: 1 }, 400);
        await pedir(tc, '/auth/area', { perfil: 'ADMIN' }, 403);
        await pedir(tc, '/auth/area', { perfil: 'TAROLOGO' }, 403);
        const colisao = await pedir(null, '/tarologos', { celular: '(11) 90000-0001', ...credenciais, nome: 'Cartas' }, 409);
        assert.doesNotMatch(colisao.mensagem, /cliente|tarólogo|pendente|aprovado/i);
        assert.equal(await db.perfilTarologo.count({ where: { usuarioId: conta.id } }), 0);
        const candidaturas = await Promise.all(Array.from({ length: 4 }, () => pedir(tc, '/auth/candidatura', {})));
        for (const { usuario } of candidaturas) {
            assert.equal(usuario.id, conta.id);
            assert.equal(usuario.tipo, 'TAROLOGO');
            assert.equal(usuario.estadoCadastro, 'RASCUNHO');
        }
        assert.equal(await db.cadastroProfissional.count({ where: { usuarioId: conta.id } }), 1);
        const a = { token: candidaturas[0].token, id: conta.id };
        await pedir(tc, '/cadastro/meu', undefined, 403);
        await pedir(a.token, '/consultas/minhas', undefined, 403);
        await pedir(a.token, '/tarologos/' + a.id, { disponivel: true }, 403, 'PUT');
        await pedir(a.token, '/clientes/saldo', undefined, 403);
        await pedir(null, '/tarologos/' + a.id, undefined, 404);
        const outro = await pedir(null, '/clientes', { celular: '(11) 90000-0002', email:'b@example.test', nome:'Outra pessoa', senha }, 201);
        const tb = await login('b@example.test');
        const b = { id: outro.cliente.id, token: (await pedir(tb, '/auth/candidatura', {})).token };
        console.log('OK identidade única, sessão obrigatória, vínculo concorrente e restrição antes da aprovação');
        const meu = '/cadastro/meu', fila = '/cadastro/revisoes', ficha = fila + '/' + a.id;
        const consultar = async (u = a) => pedir(u.token, meu);
        const antigo = '/admin/tarologos/' + a.id + '/status';
        const aprovar = revisao => ({ status: 'APROVADO', revisao });
        const dados = { oferta:{anos:5,idiomas:['Português'],areas:['Carreira'],metodos:['tarot-marselha/marselha-cruz']}, nomeCompleto: 'Pessoa Sintética', nomeProfissional: 'Lua', apresentacao: 'Apresentação', experiencia: 'Estudo', baralhos: 'Tarot de Marselha', especialidade: 'Relacionamentos', valorMinuto: 2.5, valorConsulta: 45.75 };
        const salvar = async (u, campos) => pedir(u.token, meu, { ...campos, revisao: (await consultar(u)).revisao }, 200, 'PUT');
        const anexar = async (u, tipo, bytes, status = 200) => pedir(u.token, meu + '/arquivos/' + tipo + '?revisao=' + (await consultar(u)).revisao, bytes, status, 'PUT');
        const enviar = async (u, status = 200) => pedir(u.token, meu + '/enviar', { revisao: (await consultar(u)).revisao }, status);
        const email = { finalidade: 'email' };
        const aceite = () => ({ finalidade: 'assinar', nomeCompleto: dados.nomeCompleto, versao: docs.versao, aceite: true, ciencia: true });
        const codigo = async (u, corpo) => {
            tempo += 61000;
            const r = await pedir(u.token, meu + '/codigo', corpo);
            assert.deepEqual(Object.keys(r), ['id']);
            return { ...corpo, id: r.id, codigo: cartas.get(r.id).codigo };
        };
        const confirmar = (u, corpo, status = 200) => pedir(u.token, meu + '/confirmar', corpo, status);
        process.env.NODE_ENV = 'production';
        await pedir(a.token, meu, undefined, 404);
        process.env.NODE_ENV = 'development';
        await pedir(null, '/tarologos', { celular: '(11) 90000-0001', nome: 'Teste', senha, email: 'teste@example.org' }, 422);
        await salvar(a, dados);
        await pedir(adm, antigo, aprovar(1), 409, 'PATCH');
        await pedir(a.token, fila, undefined, 403);
        await pedir(outroAdm, ficha, undefined, 403);
        await anexar(a, 'documento', amostra('documento',1), 409);
        await enviar(a, 409);
        await pedir(a.token, meu + '/codigo', aceite(), 422);
        const v = await codigo(a, email);
        await confirmar(b, v, 409);
        await confirmar(a, v);
        await confirmar(a, v, 409);
        for (const campo of ['aceite','ciencia']) await pedir(a.token, meu + '/codigo', { ...aceite(), [campo]: false }, 422);
        const expirado = await codigo(a, aceite());
        tempo += 601000;
        await confirmar(a, expirado, 409);
        const limitado = await codigo(a, aceite());
        for (let i=0; i<5; i++) await confirmar(a, { ...limitado, codigo: '000000' }, 422);
        await confirmar(a, limitado, 409);
        const antigoTexto = await codigo(a, aceite());
        docs = documentos(politica({ CADASTRO_RECUSADO_IDENTIDADE_DIAS: '8' }));
        await confirmar(a, antigoTexto, 409);
        assert.equal((await consultar()).textos.versao, docs.versao);
        docs = documentos(politica());
        const assinar = await codigo(a, aceite());
        await confirmar(a, assinar);
        await confirmar(a, assinar, 409);
        assert.deepEqual((await consultar()).comprovantes[0].textos, docs);
        const assinados = docs;
        docs = documentos(politica({ CADASTRO_APROVADO_IDENTIDADE_DIAS: '42' }));
        assert.deepEqual((await consultar()).comprovantes[0].textos, assinados);
        await anexar(a, 'documento', amostra('documento', 1), 409);
        docs = assinados;
        assert.equal((await consultar(b)).comprovantes.length, 0);
        console.log('OK assinatura, e-mail, validade, tentativas, versões, replay e isolamento');
        await anexar(a, 'selfie', Buffer.from('falso'), 422);
        await anexar(a, 'selfie', Buffer.alloc(524289), 413);
        await anexar(a, 'foto', amostra('selfie',1), 422);
        for (const t of ['foto','documento','selfie']) await anexar(a,t,amostra(t,1));
        await salvar(a, { especialidade: '', valorMinuto: 0 });
        const incompleto = await enviar(a, 422);
        assert.match(incompleto.mensagem, /especialidades.*tarifa/);
        await salvar(a, dados);
        if (process.argv.includes('--historico')) {
            return await require('./historico.cjs')({ base, db, a, b, tc, admin, adm, outroAdm, saldo, historico, conta,
                pedir, consultar, salvar, enviar, anexar, amostra, dados, confirmar, codigo, email, aceite,
                textos: docs, alterarTextos: novos => { docs = novos; } });
        }
        await enviar(a);
        const rev = (await consultar()).revisao;
        assert.equal((await pedir(tc,'/auth/sessao')).estadoCadastro, 'ENVIADO');
        await pedir(tc, '/clientes/' + a.id, { email: 'novo@example.test' }, 400, 'PUT');
        assert.deepEqual(await pedir(tc,'/clientes/saldo'), saldo);
        assert.deepEqual(await pedir(tc,'/consultas/minhas'), historico);
        const ler = (token, t, versao, status) => pedir(token, ficha + '/arquivos/' + t + '?revisao=' + versao, undefined, status);
        const decidir = (revisao, estado, status, extra = {}) => pedir(adm, ficha + '/decisao', { revisao, estado, ...extra }, status);
        await ler(b.token, 'selfie', rev, 403);
        await ler(outroAdm, 'documento', rev, 403);
        await ler(null, 'documento', rev, 401);
        await pedir(adm, antigo, aprovar(rev), 409, 'PATCH');
        await decidir(rev, 'APROVADO', 409);
        await anexar(a, 'documento', amostra('documento',2),409);
        assert.deepEqual(await ler(adm,'documento',rev),amostra('documento',1));
        await decidir(rev,'CORRECAO',200,{ item:'documento', motivo:'Imagem incompleta' });
        a.token = (await pedir(null, '/auth/login', { ...credenciais, perfil: 'TAROLOGO' })).token;
        assert.equal((await pedir(tc, '/auth/candidatura', {})).usuario.estadoCadastro, 'CORRECAO');
        assert.equal((await consultar()).motivo, 'Imagem incompleta');
        await enviar(a,422);
        await anexar(a,'documento',amostra('documento',2));
        await enviar(a);
        const atual = (await consultar()).revisao;
        await decidir(rev,'APROVADO',409);
        await pedir(adm, antigo, aprovar(rev),409,'PATCH');
        await ler(adm,'documento',rev,409);
        for (const t of ['foto','selfie','documento']) assert.deepEqual(await ler(adm,t,atual),amostra(t,t === 'documento' ? 2 : 1));
        assert.equal(await db.eventoProfissional.count({where:{ revisorId:admin.id, revisao:atual }}),3);
        const disputa = await Promise.all([decidir(atual,'APROVADO',0), decidir(atual,'APROVADO',0)]);
        assert.deepEqual(disputa.sort(),[200,409]);
        const publico = await pedir(null,'/tarologos/' + a.id);
        assert.equal(publico.nome, 'Lua');
        const avisos = await pedir(tc,'/auth/notificacoes');
        for (const tipo of ['ENVIADO','CORRECAO','APROVADO']) assert.ok(avisos.itens.some(n=>n.tipo===tipo));
        assert.deepEqual(publico.oferta,dados.oferta);
        assert.equal((await pedir(null,'/tarologos/1')).oferta,undefined);
        await pedir(a.token,'/tarologos/'+a.id,{oferta:{...dados.oferta,anos:6}},200,'PUT');
        assert.equal((await pedir(null,'/tarologos/'+a.id)).oferta.anos,6);
        const enviado = await db.envioProfissional.findFirst({where:{usuarioId:a.id,revisao:atual}});
        assert.deepEqual(enviado.perfil.oferta,dados.oferta);
        assert.doesNotMatch(JSON.stringify(publico), /Sintética|selfie|documento|@|assinatura|conteudo|hash/);
        assert.deepEqual(await pedir(null, publico.foto), amostra('foto',1));
        assert.equal((await pedir(null, '/tarologos/1')).nome, 'Antiga');
        assert.equal((await db.consulta.findUnique({where:{id:1}})).status, 'AGENDADO');
        assert.equal((await db.mensagem.findUnique({where:{id:1}})).mensagem, 'Histórico sintético');
        assert.deepEqual(await pedir(tc,'/clientes/saldo'), saldo);
        assert.deepEqual(await pedir(tc,'/consultas/minhas'), historico);
        assert.deepEqual(await db.usuario.findMany({ where: { email: conta.email } }), [conta]);
        if (jornada) return await jornada.consultar({base,db,pedir,adm,comprador,a,tc});
        await require('./perfis.cjs')({ db, base, pedir, tc, tb, adm, credenciais, id: a.id, outroId: b.id });
        console.log('OK acesso, correção, revisão, concorrência, catálogo e legado');
        await salvar(b,dados);
        await confirmar(b,await codigo(b,email));
        await confirmar(b,await codigo(b,aceite()));
        for (const tipo of ['selfie','documento']) await anexar(b,tipo,amostra(tipo,1));
        const prazos = politica({ CADASTRO_ABANDONADO_IDENTIDADE_DIAS: '2', CADASTRO_RECUSADO_COMPROVANTE_DIAS: '3' });
        const limpar = dias => expurgar(db,prazos,new Date(Date.now()+dias*86400000));
        await limpar(2.1);
        assert.equal((await consultar(b)).arquivos.length,0);
        assert.equal((await consultar(b)).comprovantes.length,1);
        await salvar(b,dados);
        await confirmar(b,await codigo(b,email));
        await confirmar(b,await codigo(b,aceite()));
        for (const tipo of ['selfie','documento']) await anexar(b,tipo,amostra(tipo,2));
        await enviar(b);
        await limpar(5);
        const bEnvio=await consultar(b);
        assert.equal(bEnvio.arquivos.length,2);
        await pedir(adm,fila+'/'+b.id+'/decisao',{revisao:bEnvio.revisao,estado:'RECUSADO',motivo:'Critério sintético'});
        assert.equal((await pedir(tb,'/auth/sessao')).estadoCadastro,'RECUSADO');
        await pedir(tb,'/clientes/saldo');
        await pedir(b.token,'/consultas/minhas',undefined,403);
        await limpar(4);
        assert.equal((await consultar(b)).comprovantes.length,0);
        assert.equal((await consultar(b)).arquivos.length,2);
        await limpar(8);
        assert.equal((await consultar(b)).arquivos.length,0);
        assert.deepEqual((await consultar()).arquivos,['foto']);
        assert.equal((await consultar()).comprovantes.length,1);
        await limpar(91);
        assert.equal((await consultar()).comprovantes.length,0);
        assert.equal(await limpar(92),0);
        const viaAntiga = await novo('legado@example.test');
        await salvar(viaAntiga,dados);
        await confirmar(viaAntiga,await codigo(viaAntiga,email));
        await confirmar(viaAntiga,await codigo(viaAntiga,aceite()));
        for (const t of ['selfie','documento']) await anexar(viaAntiga,t,amostra(t,1));
        await enviar(viaAntiga);
        const revisao = (await consultar(viaAntiga)).revisao;
        const patch = '/admin/tarologos/' + viaAntiga.id + '/status';
        await pedir(outroAdm,patch,aprovar(revisao),403,'PATCH');
        for (const t of ['selfie','documento'])
            await pedir(adm,fila+'/'+viaAntiga.id+'/arquivos/'+t+'?revisao='+revisao);
        await pedir(adm,patch,aprovar(revisao),200,'PATCH');
        await pedir(adm,patch,aprovar(revisao),409,'PATCH');
        assert.equal((await consultar(viaAntiga)).estado,'APROVADO');
        const retirado = await novo('desativado@example.test');
        await salvar(retirado,dados);
        await confirmar(retirado,await codigo(retirado,email));
        await confirmar(retirado,await codigo(retirado,aceite()));
        for (const t of ['selfie','documento','foto']) await anexar(retirado,t,amostra(t,1));
        await enviar(retirado);
        await db.usuario.update({ where: { id: retirado.id }, data: { ativo: false } });
        await limpar(3);
        assert.equal(await db.arquivoProfissional.count({where:{usuarioId:retirado.id,conteudo:{not:null}}}),0);
        console.log('OK retenção separada, abandono, recusa e expurgo idempotente');
        if (process.argv.includes('--browser')) {
            await require('../browser/cadastro.cjs')(base, senha, cartas);
        }
    } finally {
        if (coordenador) {
            for (const id of io.sockets.sockets.keys()) await coordenador.sair(id);
            coordenador.dispose();
        }
        io.close(); server.closeAllConnections(); server.close();
    }
}
iniciar().catch(e => { console.error(e); process.exitCode = 1; });
