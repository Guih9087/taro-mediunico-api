'use strict';
// HTTP + JWT + serviços financeiros/Mesa + MySQL reais. Dados sintéticos nunca
// saem da transação externa: rollback obrigatório, sem DELETE/DDL/credencial admin.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto'), { parseEnv } = require('node:util');
const raiz = path.resolve(__dirname, '../..');
const json = v => JSON.stringify(v, (_,x) => typeof x === 'bigint' ? String(x) : x);
async function executar() {
    if (['DEBUG','NODE_DEBUG','RUST_LOG','NODE_OPTIONS','PRISMA_LOG_LEVEL','MYSQL_PWD'].some(k => process.env[k])) throw Error('AMBIENTE_DE_TESTE_RECUSADO');
    const cfg = parseEnv(fs.readFileSync(path.join(raiz, '.env'), 'utf8'));
    require('../../src/db/destinos').validarApi(cfg);
    process.env.NODE_ENV = 'test'; process.env.DATABASE_MODE = 'memory';
    process.env.JWT_SECRET = randomUUID() + randomUUID();
    const { PrismaClient, Prisma } = require('@prisma/client');
    require('../../src/services/mesa-astral/preflight-candidato').verificarClientCandidato(Prisma, true);
    const db = new PrismaClient({ datasources: { db: { url: cfg.DATABASE_URL } },
        log: [{ emit: 'event', level: 'query' }] });
    let captura = null, ultimaInsercao;
    db.$on('query', e => {
        const m = /INSERT INTO\s+(?:`[^`]+`\.)?`consulta`\s*\(([^)]+)\)/i.exec(e.query);
        if (!m || !captura) return;
        const colunas = [...m[1].matchAll(/`([^`]+)`/g)].map(x => x[1]);
        const params = JSON.parse(e.params);
        ultimaInsercao = { origem: 'INSERT emitido pelo Prisma', parametroCriadoEm: colunas.length === params.length ? params[colunas.indexOf('criadoEm')] : null,
            criadoEmExplicitoNaSQL: colunas.includes('criadoEm') };
    });
    const prefixo = 'e331e1-' + randomUUID(), marcadorRollback = new Error('ROLLBACK_SINTETICO_OBRIGATORIO');
    const resultado = { realMySQL: true, httpReal: true, prefixo, casos: [], limpeza: 'NAO_CONFIRMADA' };
    const agoraOriginal = Date.now; let http, erroTeste, txAtual, relogio, atores;
    async function fotografia() {
        const tabelas = ['Usuario','PerfilTarologo','Consulta','MovimentoCarteira','OperacaoIdempotente','AtendimentoConsulta','PresencaAtendimento','IntervaloAtendimento','EventoAtendimento','MesaAstral','TiragemAstral','CartaTiragemAstral','PosicaoMesaAstral','OperacaoMesaAstral','_prisma_migrations'];
        const dados = [];
        for (const t of tabelas) { const rows = await db.$queryRawUnsafe('SELECT * FROM `' + t + '` LIMIT 50001');
            if (rows.length > 50000) throw Error('INVENTARIO_LIMITE');
            dados.push({ tabela: t, n: rows.length, hash: createHash('sha256').update(rows.map(json).sort().join('\n')).digest('hex') }); }
        return dados;
    }
    const adaptador = new Proxy({}, { get(_alvo,k) {
        if (k === '$transaction') return async fn => fn(txAtual); // Commit é reservado à transação externa, que sempre reverte.
        const v = txAtual[k]; return typeof v === 'function' ? v.bind(txAtual) : v;
    } });
    function token(u) { return require('jsonwebtoken').sign({ sid: u.sid, id: u.id, email: u.email, tipo: u.tipo }, process.env.JWT_SECRET, { expiresIn: '1h' }); }
    async function solicitar(body, chave = randomUUID(), usuario = atores.cliente) {
        const r = await fetch(http.base + '/consultas', { method: 'POST', signal: AbortSignal.timeout(5000),
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token(usuario), 'Idempotency-Key': chave }, body: JSON.stringify(body) });
        return { status: r.status, body: await r.json() };
    }
    async function caso(nome, fn) { resultado.cenario = nome; await fn(); resultado.casos.push({ nome, resultado: 'APROVADO' }); }
    let antes;
    try {
        const [id] = await db.$queryRaw`SELECT DATABASE() banco,CURRENT_USER() conta,VERSION() versao,@@port porta,@@bind_address host`;
        if (id.banco !== 'taromediunico_dev' || id.conta !== 'taro_dev@127.0.0.1' || id.versao !== '8.4.13' || Number(id.porta) !== 3307 || id.host !== '127.0.0.1') throw Error('DESTINO_RECUSADO');
        antes = await fotografia();
        try { await db.$transaction(async tx => {
            txAtual = tx;
            try {
                const criar = (tipo, sufixo) => tx.usuario.create({ data: { nome: prefixo, email: prefixo + '-' + sufixo + '@example.test', senha: 'SEM_LOGIN_SINTETICO', tipo,
                    ...(tipo === 'CLIENTE' ? { saldoCentavos: 1000000 } : { perfilTarologo: { create: { bio: 'Teste sintético de precisão HTTP', status: 'APROVADO', disponivel: true, valorMinutoCentavos: 300 } } }) } });
                atores = { cliente: await criar('CLIENTE','cliente'), tarologo: await criar('TAROLOGO','tarologo') };
                await require('../fixtures/sessao-prisma.cjs')(tx, atores.cliente, atores.tarologo);
                await tx.movimentoCarteira.create({ data: { idUsuario: atores.cliente.id, tipo: 'CREDITO_DEMO', valorCentavos: 1000000, chaveIdempotencia: prefixo + ':credito' } });
                relogio = agoraOriginal(); Date.now = () => relogio === null ? agoraOriginal() : relogio;
                const mesa = require('../../src/services/mesa-astral/servico-persistente').criarServicoPersistente({ prisma: adaptador,
                    autenticar: (...args) => require('../../src/middlewares/auth.middlewares').verificarToken(...args) });
                const protegido = require('../../src/services/atendimento/servico-persistente').criarServicoPersistente({ prisma: adaptador, habilitado: true,
                    inicioPolitica: cfg.ATENDIMENTO_INICIO_POLITICA, agora: () => Date.now(), aoEncerrarEmTransacao: mesa.registrarEncerramentoEmTransacao });
                http = await require('../fixtures/agendamento-http-transacional.cjs').abrirHTTP({ prisma: adaptador, protegido, mesa });
                relogio = agoraOriginal() - 50;
                const base = relogio, inicio = base + 3600000;let idFronteira;
                await caso('HTTP com relógio JS 50ms atrás: criadoEm, política, débito e idempotência atômicos', async () => {
                    captura = true;
                    const r = await solicitar({ idTarologo: atores.tarologo.id, dataHora: new Date(inicio).toISOString(), duracaoMinutos: 10 });
                    resultado.diagnostico = { agoraJS: new Date(relogio).toISOString(), ...ultimaInsercao, statusHTTP: r.status };
                    captura = false;
                    assert.equal(r.status, 201); const c = await tx.consulta.findUnique({ where: { id: r.body.consulta.id } });
                    assert.equal(c.criadoEm.getTime(), relogio); assert.equal(r.body.consulta.criadoEm, c.criadoEm.toISOString());
                    assert.equal(c.dataHora.getTime(), inicio); assert.equal(c.fimPrevisto.getTime(), inicio + 600000);
                    assert.equal(await tx.movimentoCarteira.count({ where: { idConsulta: c.id, tipo: 'DEBITO_CONSULTA' } }), 1);
                    assert.equal((await tx.atendimentoConsulta.findUnique({ where: { idConsulta: c.id } })).iniciadoEm, null);
                    const sql = await tx.$queryRaw`SELECT criadoEm FROM Consulta WHERE id=${c.id}`; assert.equal(sql[0].criadoEm.getTime(), relogio);
                });
                await caso('Replay após vencer o horário conserva resposta e débito originais', async () => {
                    const chave = randomUUID(), body = { idTarologo: atores.tarologo.id, dataHora: new Date(inicio + 7200000).toISOString(), duracaoMinutos: 10 };
                    const r = await solicitar(body,chave); assert.equal(r.status,201); relogio = inicio + 7200001;
                    const repetido = await solicitar(body,chave); assert.deepEqual(repetido,r);
                    assert.equal(await tx.movimentoCarteira.count({ where: { idConsulta: r.body.consulta.id, tipo: 'DEBITO_CONSULTA' } }),1); relogio=base;
                });
                await caso('Doze agendamentos HTTP com relógios naturais, sem ajuste de datas na fixture', async () => {
                    relogio=null;
                    for(let i=0;i<12;i++){
                        const antes=agoraOriginal(),dataHora=new Date(base+(90+i)*86400000).toISOString();
                        const r=await solicitar({idTarologo:atores.tarologo.id,dataHora,duracaoMinutos:10});assert.equal(r.status,201);
                        const depois=agoraOriginal(),c=await tx.consulta.findUnique({where:{id:r.body.consulta.id}});
                        assert.ok(c.criadoEm.getTime()>=antes&&c.criadoEm.getTime()<=depois);
                        assert.equal(r.body.consulta.criadoEm,c.criadoEm.toISOString());assert.equal(r.body.consulta.dataHora,dataHora);
                    }
                    relogio=base;
                });
                await caso('Horário vencido e exatamente agora continuam recusados sem débito/reserva', async () => {
                    const saldo = (await tx.usuario.findUnique({ where: { id: atores.cliente.id } })).saldoCentavos;
                    const n = await tx.consulta.count(); const reservas=await tx.operacaoIdempotente.count();
                    // Sem chave: permite conferir recusa sem reserva antes do teste externo reverter.
                    for(const delta of [-1,0]) { const r=await fetch(http.base+'/consultas',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token(atores.cliente)},body:JSON.stringify({idTarologo:atores.tarologo.id,dataHora:new Date(base+delta).toISOString(),duracaoMinutos:10})});assert.equal(r.status,400); }
                    assert.equal(await tx.consulta.count(),n);assert.equal(await tx.operacaoIdempotente.count(),reservas);
                    assert.equal((await tx.usuario.findUnique({where:{id:atores.cliente.id}})).saldoCentavos,saldo);
                });
                await caso('UTC e -03:00 equivalentes preservam milissegundos, duração e identidade', async () => {
                    const dia=new Date(base+8*86400000);const t=Date.UTC(dia.getUTCFullYear(),dia.getUTCMonth(),dia.getUTCDate(),23,59,59,123);const chave=randomUUID();
                    const local=new Date(t-3*3600000).toISOString().replace('Z','-03:00');
                    const body={idTarologo:atores.tarologo.id,dataHora:local,duracaoMinutos:10};
                    const r=await solicitar(body,chave);assert.equal(r.status,201);assert.equal(Date.parse(r.body.consulta.dataHora),t);
                    assert.deepEqual(await solicitar({...body,dataHora:new Date(t).toISOString()},chave),r);
                });
                await caso('Limite de 1ms e precisões ISO: nenhum arredondamento para aceitar horário vencido', async () => {
                    for(const [i,fracao] of ['001','01','1','999'].entries()) {
                        relogio=base;const data=new Date(inicio+(i+10)*86400000).toISOString().replace(/\.\d{3}Z$/,'.'+fracao+'Z');
                        const r=await solicitar({idTarologo:atores.tarologo.id,dataHora:data,duracaoMinutos:10});assert.equal(r.status,201);
                        assert.equal(r.body.consulta.dataHora,new Date(data).toISOString());
                    }
                    // Registro futuro por 1ms não torna a consulta iniciável antes do limite.
                    const r=await solicitar({idTarologo:atores.tarologo.id,dataHora:new Date(base+1).toISOString(),duracaoMinutos:10});assert.equal(r.status,201);
                    const atorC={id:atores.cliente.id,tipo:'CLIENTE'},atorT={id:atores.tarologo.id,tipo:'TAROLOGO'};
                    const id=r.body.consulta.id;
                    idFronteira=id;
                    for(const ator of [atorC,atorT]) {const sessao=await protegido.comandar({idConsulta:id,tipo:'ABRIR',ator});await protegido.comandar({idConsulta:id,tipo:'PRONTO',ator,comando:{sessaoId:sessao.sessaoId,sequencia:1,pronto:true}});}
                    let a=await tx.atendimentoConsulta.findUnique({where:{idConsulta:id}});
                    await assert.rejects(protegido.comandar({idConsulta:id,tipo:'INICIAR',ator:atorT,comando:{revisao:Number(a.revisao)}}));
                    assert.equal((await tx.atendimentoConsulta.findUnique({where:{idConsulta:id}})).iniciadoEm,null);
                    relogio=base+1;a=await tx.atendimentoConsulta.findUnique({where:{idConsulta:id}});
                    await protegido.comandar({idConsulta:id,tipo:'INICIAR',ator:atorT,comando:{revisao:Number(a.revisao)}});
                    assert.equal((await tx.atendimentoConsulta.findUnique({where:{idConsulta:id}})).iniciadoEm.getTime(),base+1);
                });
                await caso('Mesa persistente, cartas ocultas e liquidação proporcional continuam íntegros',async()=>{
                    const id=idFronteira,ctx={token:token(atores.tarologo),salaAutorizada:consulta=>consulta===id};
                    let estado=(await mesa.obter(ctx,id)).mesa;
                    async function agir(acao,extra={}){const r=await mesa.comandar(ctx,{idConsulta:id,instancia:estado.instancia,revisao:estado.revisao,operacaoId:randomUUID(),acao,...extra});estado=r.mesa;}
                    await agir('selecionar',{sistema:'petit-lenormand',metodo:'linha-tres'});await agir('embaralhar');await agir('distribuir');await agir('revelar',{posicao:0});
                    assert.equal((await tx.cartaTiragemAstral.findMany({where:{idTiragem:estado.tiragemId}})).length,36);
                    const auth={Authorization:'Bearer '+token(atores.cliente)};
                    const r=await fetch(http.base+`/consultas/${id}/mesa`,{headers:auth});assert.equal(r.status,200);
                    const snapshot=(await r.json()).mesa;assert.equal(snapshot.cartas.filter(c=>c.carta).length,1);
                    relogio=base+5001;
                    const presencas=await tx.presencaAtendimento.findMany({where:{idConsulta:id}});
                    await protegido.comandar({idConsulta:id,tipo:'CHECKPOINT_PRESENCAS',confirmacoes:presencas.map(p=>({ator:{id:p.idUsuario,tipo:p.papel},comando:{sessaoId:p.id,sequencia:Number(p.sequencia)+1}}))});
                    const a=await tx.atendimentoConsulta.findUnique({where:{idConsulta:id}});
                    await protegido.comandar({idConsulta:id,tipo:'FINALIZAR',ator:{id:atores.tarologo.id,tipo:'TAROLOGO'},comando:{revisao:Number(a.revisao)}});
                    const liquidacao=await protegido.liquidar(id);await protegido.liquidar(id);
                    assert.equal(liquidacao.tempoFaturavelMs,5000);assert.equal(liquidacao.cobradoCentavos,25);assert.equal(liquidacao.estornoCentavos,2975);
                    assert.equal(await tx.movimentoCarteira.count({where:{idConsulta:id,tipo:'ESTORNO_CONSULTA'}}),1);
                    const h=await fetch(http.base+`/consultas/${id}/mesa/historico`,{headers:auth});assert.equal(h.status,200);
                    const historico=(await h.json()).tiragens[0];assert.equal(historico.fase,'ENCERRADA');assert.equal(historico.somenteLeitura,true);
                    assert.equal(historico.cartas.filter(c=>c.carta).length,1);
                    resultado.liquidacao={tempoFaturavelMs:5000,cobradoCentavos:25,estornoCentavos:2975,relogio:'controlado'};
                });
                resultado.resultado='APROVADO';
            } catch (erro) { erroTeste=erro; resultado.resultado='FALHOU';resultado.codigo=erro.code||'FALHA_TESTE'; }
            finally { Date.now=agoraOriginal;if(http){await http.encerrar();http=null;} }
            throw marcadorRollback;
        }, { isolationLevel:'Serializable',maxWait:5000,timeout:45000 }); }
        catch (erro) { if(erro!==marcadorRollback)throw erro;resultado.rollbackReal=true; }
        const depois=await fotografia();assert.deepEqual(depois,antes);resultado.dadosPreexistentesPreservados=true;
        assert.equal(await db.usuario.count({where:{nome:prefixo}}),0);resultado.limpeza='CONFIRMADA_POR_ROLLBACK';
    } finally { Date.now=agoraOriginal;if(http)await http.encerrar();await db.$disconnect(); }
    console.log(json(resultado));if(erroTeste)process.exitCode=1;return resultado;
}
if(require.main===module)executar().catch(e=>{console.error(json({resultado:'RECUSADO_OU_FALHOU',codigo:e.code||(/^[A-Z_]+$/.test(e.message||'')?e.message:'DETALHES_SUPRIMIDOS')}));process.exitCode=1;});
module.exports={executar};
