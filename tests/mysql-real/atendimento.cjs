'use strict';
// Suíte REAL preparada, nunca descoberta por test:offline; recebe client já validado pelo lançador.
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {agendar}=require('../../src/services/agendamento.service');
const {criarServicoPersistente}=require('../../src/services/atendimento/servico-persistente');
const {violacaoCheck}=require('../../src/db/helpers');
async function executarCenarios(db, { criarConexao } = {}) {
    const prefixo='e331c-'+randomUUID(), emails=[], resultados=[];
    const emailExclusivo='e331c-execucao-exclusiva@example.test';
    // Unique email impede dois runners de ultrapassarem simultaneamente o preflight de banco vazio.
    // Se a criação falhar, não entrar na limpeza: o marcador pode pertencer a outra execução.
    const exclusao=await db.usuario.create({data:{nome:prefixo,email:emailExclusivo,senha:'hash-sintetico-sem-login',tipo:'CLIENTE',ativo:false,saldoCentavos:0}});
    emails.push(emailExclusivo);
    let numero=0;
    const tratar=e=>/^(P\d{4}|ERR_ASSERTION)$/.test(e.code||'')?e.code:'FALHA_TESTE';
    async function caso(nome,fn){try{await fn();resultados.push({nome,resultado:'APROVADO'});}catch(e){resultados.push({nome,resultado:'FALHOU',codigo:tratar(e)});}}
    async function fixture(){
        const inicio=Date.now()+86400000, geracao=randomUUID();let relogio=inicio-1000;
        const par=await db.$transaction(async tx=>{
            const ce=`${prefixo}-${++numero}-cliente@example.test`,te=`${prefixo}-${++numero}-tarologo@example.test`;emails.push(ce,te);
            assert.equal(await tx.usuario.count({where:{email:{in:[ce,te]}}}),0);
            const cliente=await tx.usuario.create({data:{nome:prefixo,email:ce,senha:'hash-sintetico-sem-login',tipo:'CLIENTE',saldoCentavos:10000}});
            const tarologo=await tx.usuario.create({data:{nome:prefixo,email:te,senha:'hash-sintetico-sem-login',tipo:'TAROLOGO',
                perfilTarologo:{create:{bio:'Teste isolado',status:'APROVADO',disponivel:true,valorMinutoCentavos:300}}}});
            await tx.movimentoCarteira.create({data:{idUsuario:cliente.id,tipo:'CREDITO_DEMO',valorCentavos:10000,chaveIdempotencia:`${prefixo}:${cliente.id}:credito`}});
            return {cliente,tarologo};
        });
        const body={idTarologo:par.tarologo.id,dataHora:new Date(inicio).toISOString(),duracaoMinutos:10};
        const ag=await agendar(db,par.cliente.id,body,prefixo+':'+numero);const id=ag.resposta.consulta.id;
        const c={id:par.cliente.id,tipo:'CLIENTE'},t={id:par.tarologo.id,tipo:'TAROLOGO'};
        const servico=(client=db,g=geracao)=>criarServicoPersistente({prisma:client,habilitado:true,
            inicioPolitica:new Date(inicio-2*86400000),geracaoProcesso:g,agora:()=>relogio});
        const s=servico();
        await db.$transaction(async tx=>s.registrarNovaEmTransacao(tx,await tx.consulta.findUnique({where:{id}})),{isolationLevel:'Serializable'});
        const cmd=(tipo,ator,comando={})=>s.comandar({idConsulta:id,tipo,ator,comando});
        const rev=async()=>Number((await db.atendimentoConsulta.findUnique({where:{idConsulta:id}})).revisao);
        let cs,ts,seq=1;
        async function iniciar(){
            cs=(await cmd('ABRIR',c)).sessaoId;ts=(await cmd('ABRIR',t)).sessaoId;
            await cmd('PRONTO',c,{sessaoId:cs,sequencia:1,pronto:true});await cmd('PRONTO',t,{sessaoId:ts,sequencia:1,pronto:true});
            relogio=inicio;await cmd('INICIAR',t,{revisao:await rev()});
        }
        async function atender(ate){for(let ms=5000;ms<=ate;ms+=5000){relogio=inicio+ms;seq++;
            await s.comandar({idConsulta:id,tipo:'CHECKPOINT_PRESENCAS',confirmacoes:[
                {ator:c,comando:{sessaoId:cs,sequencia:seq}},{ator:t,comando:{sessaoId:ts,sequencia:seq}}]});}}
        const finalizar=async()=>cmd('FINALIZAR',t,{revisao:await rev()});
        return {id,par,c,t,s,cmd,rev,iniciar,atender,finalizar,servico,em(ms){relogio=inicio+ms;}};
    }
    function comFalha(client,ponto,aposCommit=false){
        let falhou=false;
        return new Proxy(client,{get(alvo,k){
            if(k!=='$transaction'){const v=alvo[k];return typeof v==='function'?v.bind(alvo):v;}
            return async(fn,opcoes)=>{
                const r=await alvo.$transaction(async tx=>fn(new Proxy(tx,{get(tabela,chave){
                    const valor=tabela[chave];
                    if(chave!==ponto?.split('.')[0]||aposCommit)return typeof valor==='function'?valor.bind(tabela):valor;
                    return new Proxy(valor,{get(delegate,metodo){const f=delegate[metodo];if(metodo!==ponto.split('.')[1])return typeof f==='function'?f.bind(delegate):f;
                        return async(...args)=>{const retorno=await f.apply(delegate,args);if(!falhou){falhou=true;throw new Error('FALHA_INJETADA');}return retorno;};}});
                }})),opcoes);
                if(aposCommit&&!falhou){falhou=true;throw Object.assign(new Error('RESPOSTA_PERDIDA_INJETADA'),{code:'P1017'});}return r;
            };
        }});
    }
    async function rejeitar(fn,codigo){
        const abortar=Symbol('rollback');let reconhecido=false;
        try{await db.$transaction(async tx=>{try{await fn(tx);}catch(e){reconhecido=(e.code==='P2010'&&String(e.meta?.code)===codigo)||
            (codigo==='3819'&&violacaoCheck(e))||(codigo==='1452'&&e.code==='P2003')||(codigo==='1062'&&e.code==='P2002');}throw abortar;});}
        catch(e){if(e!==abortar)throw e;}assert.equal(reconhecido,true);
    }
    let limpeza='NAO_EXECUTADA';
    try {
        await caso('Integral: 10min, cobrança 3000 e nenhum movimento zero',async()=>{
            const f=await fixture();await f.iniciar();await f.atender(600000);const r=await f.s.liquidar(f.id);
            assert.equal(r.cobradoCentavos,3000);assert.equal(r.estornoCentavos,0);
            assert.equal(await db.movimentoCarteira.count({where:{idConsulta:f.id,tipo:'ESTORNO_CONSULTA'}}),0);
        });
        await caso('Parcial e replay: 3min, 900 cobrados, 2100 estornados uma vez',async()=>{
            const f=await fixture();await f.iniciar();await f.atender(180000);await f.finalizar();
            const r=await f.s.liquidar(f.id);assert.equal(r.estornoCentavos,2100);assert.deepEqual(await f.s.liquidar(f.id),r);
            assert.equal((await db.usuario.findUnique({where:{id:f.c.id}})).saldoCentavos,9100);
            assert.equal(await db.movimentoCarteira.count({where:{idConsulta:f.id,tipo:'ESTORNO_CONSULTA'}}),1);
        });
        await caso('Cancelamento e ausência: estorno integral, históricos preservados',async()=>{
            const a=await fixture();await a.cmd('CANCELAR',a.c,{revisao:await a.rev()});assert.equal((await a.s.liquidar(a.id)).estornoCentavos,3000);
            const b=await fixture();b.em(300000);await b.cmd('ATUALIZAR');assert.equal((await b.s.liquidar(b.id)).estornoCentavos,3000);
            assert.ok(await db.eventoAtendimento.count({where:{idConsulta:a.id}}));
        });
        await caso('CHECKs reais: tempo/resultado, presença, intervalo e evento; FK e unique',async()=>{
            const f=await fixture();await f.iniciar();await f.atender(5000);await f.finalizar();
            const [p]=await db.presencaAtendimento.findMany({where:{idConsulta:f.id}});
            const [i]=await db.intervaloAtendimento.findMany({where:{idConsulta:f.id}});
            const [e]=await db.eventoAtendimento.findMany({where:{idConsulta:f.id}});
            await rejeitar(tx=>tx.$executeRaw`UPDATE AtendimentoConsulta SET tempoFaturavelMs = -1 WHERE idConsulta = ${f.id}`,'3819');
            await rejeitar(tx=>tx.$executeRaw`UPDATE AtendimentoConsulta SET estornoCentavos = 3001 WHERE idConsulta = ${f.id}`,'3819');
            await rejeitar(tx=>tx.$executeRaw`UPDATE PresencaAtendimento SET papel = 'ADMIN' WHERE id = ${p.id}`,'3819');
            await rejeitar(tx=>tx.$executeRaw`UPDATE PresencaAtendimento SET sequencia = -1 WHERE id = ${p.id}`,'3819');
            await rejeitar(tx=>tx.$executeRaw`UPDATE IntervaloAtendimento SET fimEm = inicioEm WHERE id = ${i.id}`,'3819');
            await rejeitar(tx=>tx.$executeRaw`UPDATE EventoAtendimento SET sequencia = 0 WHERE id = ${e.id}`,'3819');
            await rejeitar(tx=>tx.$executeRaw`UPDATE PresencaAtendimento SET idUsuario = 2147483647 WHERE id = ${p.id}`,'1452');
            await rejeitar(tx=>tx.$executeRaw`INSERT INTO IntervaloAtendimento (idConsulta,ordem,inicioEm,fimEm,motivo) VALUES (${f.id},1,${i.inicioEm},${i.fimEm},'PERDA_PRESENCA')`,'1062');
        });
        await caso('Rollback MySQL real: falhas injetadas após carteira/movimento/evento',async()=>{
            for(const ponto of ['usuario.updateMany','movimentoCarteira.create','eventoAtendimento.create']){
                const f=await fixture();await f.iniciar();await f.atender(5000);await f.finalizar();
                await assert.rejects(f.servico(comFalha(db,ponto)).liquidar(f.id));
                assert.equal((await db.usuario.findUnique({where:{id:f.c.id}})).saldoCentavos,7000);
                assert.equal(await db.movimentoCarteira.count({where:{idConsulta:f.id,tipo:'ESTORNO_CONSULTA'}}),0);
                assert.equal((await f.s.liquidar(f.id)).estadoLiquidacao,'CONCLUIDA');
            }
        });
        await caso('Resposta perdida injetada após commit real: recuperação sem novo crédito',async()=>{
            const f=await fixture();await f.iniciar();await f.atender(5000);await f.finalizar();
            const r=await f.servico(comFalha(db,null,true)).liquidar(f.id);assert.equal(r.estornoCentavos,2975);
            assert.equal(await db.movimentoCarteira.count({where:{idConsulta:f.id,tipo:'ESTORNO_CONSULTA'}}),1);
        });
        await caso('Recriação do adaptador: invalida geração e não cobra indisponibilidade',async()=>{
            const f=await fixture();await f.iniciar();await f.atender(5000);f.em(900000);
            const novo=f.servico(db,randomUUID());await novo.comandar({idConsulta:f.id,tipo:'ATUALIZAR'});
            const r=await novo.liquidar(f.id);assert.equal(r.tempoFaturavelMs,5000);assert.equal(r.estornoCentavos,2975);
        });
        await caso('Concorrência real: conexões independentes, corte e estorno únicos',async()=>{
            assert.equal(typeof criarConexao,'function');
            const a=await criarConexao(),b=await criarConexao();
            try{
                const f=await fixture();await f.iniciar();await f.atender(5000);const revisao=await f.rev();
                const sa=f.servico(a),sb=f.servico(b);
                await Promise.all([sa,sb].map(s=>s.comandar({idConsulta:f.id,tipo:'FINALIZAR',ator:f.t,comando:{revisao}})));
                const [r1,r2]=await Promise.all([sa.liquidar(f.id),sb.liquidar(f.id)]);assert.deepEqual(r1,r2);
                assert.equal(await db.movimentoCarteira.count({where:{idConsulta:f.id,tipo:'ESTORNO_CONSULTA'}}),1);
                assert.equal((await db.usuario.findUnique({where:{id:f.c.id}})).saldoCentavos,9975);
            }finally{await a.$disconnect();await b.$disconnect();}
        });
    } finally {
        // Manifesto exato, sem DELETE genérico, desativação de FKs ou alteração de objetos preexistentes.
        try {
            await db.$transaction(async tx=>{
                const users=await tx.usuario.findMany({where:{email:{in:emails}},select:{id:true,nome:true,email:true}});
                assert.ok(users.every(u=>u.nome===prefixo&&(u.email.startsWith(prefixo+'-')||u.email===emailExclusivo&&u.id===exclusao.id)));const ids=users.map(u=>u.id);
                const consultas=await tx.consulta.findMany({where:{OR:[{idCliente:{in:ids}},{idTarologo:{in:ids}}]}});
                assert.ok(consultas.every(c=>ids.includes(c.idCliente)&&ids.includes(c.idTarologo)));const cids=consultas.map(c=>c.id);
                assert.equal(await tx.mensagem.count({where:{idConsulta:{in:cids}}}),0);
                assert.equal(await tx.avaliacao.count({where:{idConsulta:{in:cids}}}),0);
                const movimentos=await tx.movimentoCarteira.findMany({where:{idUsuario:{in:ids}}});
                const chaves=new Set(cids.flatMap(id=>[`consulta:${id}:debito`,`consulta:${id}:estorno`]));
                assert.ok(movimentos.every(m=>m.idConsulta===null?m.tipo==='CREDITO_DEMO'&&m.chaveIdempotencia===`${prefixo}:${m.idUsuario}:credito`:
                    cids.includes(m.idConsulta)&&chaves.has(m.chaveIdempotencia)));
                const operacoes=await tx.operacaoIdempotente.findMany({where:{idUsuario:{in:ids}}});
                assert.ok(operacoes.every(o=>o.idConsulta!==null&&cids.includes(o.idConsulta)&&o.escopo==='AGENDAR_V1'));
                await tx.eventoAtendimento.deleteMany({where:{idConsulta:{in:cids}}});
                await tx.intervaloAtendimento.deleteMany({where:{idConsulta:{in:cids}}});
                await tx.presencaAtendimento.deleteMany({where:{idConsulta:{in:cids}}});
                await tx.atendimentoConsulta.deleteMany({where:{idConsulta:{in:cids}}});
                await tx.operacaoIdempotente.deleteMany({where:{idUsuario:{in:ids}}});
                await tx.movimentoCarteira.deleteMany({where:{idUsuario:{in:ids}}});
                await tx.consulta.deleteMany({where:{id:{in:cids}}});
                await tx.perfilTarologo.deleteMany({where:{usuarioId:{in:ids}}});
                await tx.usuario.deleteMany({where:{id:{in:ids}}});
            },{isolationLevel:'Serializable',timeout:25000});
            assert.equal(await db.usuario.count({where:{email:{in:emails}}}),0);limpeza='CONFIRMADA';
        }catch{limpeza='PENDENTE_REVISAO';}
    }
    return {prefixo,resultados,aprovados:resultados.filter(r=>r.resultado==='APROVADO').length,
        falhos:resultados.filter(r=>r.resultado==='FALHOU').length,limpeza,
        limites:['Exceções e perda de resposta são injetadas sobre transações MySQL reais.',
            'Recriação do adaptador não prova interrupção física do processo ou da rede.']};
}
module.exports={executarCenarios};
