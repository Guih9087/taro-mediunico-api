'use strict';
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {conectarSocket}=require('../fixtures/socket-realtime.cjs'),pausa=ms=>new Promise(r=>setTimeout(r,ms));
function verificarCartasPublicas(tiragem) {
    for (const [indice, p] of tiragem.cartas.entries()) {
        assert.equal(p.posicao, indice);
        assert.equal(typeof p.revelada, 'boolean');
        assert.equal(p.rotulo, tiragem.metodoDetalhes.posicoes[indice]);
        if (p.revelada) assert.ok(p.carta.id && p.carta.nome && p.carta.imagem);
        else assert.deepEqual(p, { posicao: indice, rotulo: p.rotulo, revelada: false });
    }
    for (const privado of ['ordem', 'catalogo', 'posicoes', 'cartaIds']) assert.ok(!Object.hasOwn(tiragem, privado));
}

module.exports = async db => {
    const destino = new URL(process.env.DATABASE_URL);
    assert.equal(destino.hostname, 'localhost');
    assert.match(destino.searchParams.get('socket'), /\/taro-cadastro-[^/]+\/mysql\.sock$/);
    const prefixo = 'mesa-' + randomUUID(), emails = [], sockets = [];
    let http, io, coord, c, t, sc, st, mesa, id;
    const cliente = require.resolve('../../src/db/client');
    require.cache[cliente] = {id:cliente,filename:cliente,loaded:true,exports:{usandoMySQL:true, prisma:db}};
    function token(u){return require('jsonwebtoken').sign({sid:u.sid,id:u.id,email:u.email,tipo:u.tipo},process.env.JWT_SECRET,{expiresIn:'1h'});}
    async function api(rota,usuario,body,chave,method=body?'POST':'GET'){
        const res=await fetch(http.base+rota,{method,headers:{Authorization:'Bearer '+token(usuario),...(body?{'Content-Type':'application/json'}:{}),...(chave?{'Idempotency-Key':chave}:{})},...(body?{body:JSON.stringify(body)}:{})});
        return{status:res.status,body:await res.json()};
    }
    async function entrar(u){const s=await conectarSocket(http.base,token(u),{timeoutAck:12000});sockets.push(s);const a=await s.emitir('entrar_sala',id);assert.equal(a.ok,true);s.geracao=a.geracaoSala;s.seq=0;return s;}
    async function pronto(s,valor){assert.equal((await s.emitir('atendimento_pronto',{idConsulta:id,geracaoSala:s.geracao,sequencia:++s.seq,pronto:valor})).ok,true);}
    const comando=(acao,extra={})=>({idConsulta:id,instancia:mesa.instancia,revisao:mesa.revisao,operacaoId:randomUUID(),acao,...extra});
    async function agir(acao,extra){await pausa(140);const a=await st.emitir('mesa_comando',comando(acao,extra));assert.equal(a.ok,true);mesa=a.mesa;return a;}

    try {
        const autenticar=(...a)=>require('../../src/middlewares/auth.middlewares').verificarToken(...a);
        const criarMesa=extra=>require('../../src/services/mesa-astral/servico-persistente').criarServicoPersistente({prisma:db,autenticar,...extra});
        const servico=criarMesa();
        const financeiro=require('../../src/services/atendimento/servico-persistente').criarServicoPersistente({prisma:db,habilitado:true,inicioPolitica:new Date(Date.now()-10000),
            aoEncerrarEmTransacao:servico.registrarEncerramentoEmTransacao});
        const eventos=require('../../src/services/consulta-eventos.service');
        coord=require('../../src/services/atendimento/coordenador').criarCoordenador({servico:financeiro,publicar:eventos.publicarAtendimento,publicarConsulta:eventos.publicarEstadoConsulta});
        http=await require('../fixtures/agendamento-http-transacional.cjs').abrirHTTP({prisma:db,protegido:coord,mesa:servico});
        io=new(require('socket.io').Server)(http.server);require('../../src/services/chat.service').registrarChat(io,{exigirPronto:()=>{}});
        async function usuario(tipo,sufixo){const email=prefixo+'-'+sufixo+'@example.test';const criado=await db.usuario.create({data:{nome:prefixo,email,senha:'SEM_LOGIN_SINTETICO',tipo,
            ...(tipo==='CLIENTE'?{saldoCentavos:100000}:{perfilTarologo:{create:{bio:'Sintetico Mesa 333A',status:'APROVADO',disponivel:true,valorMinutoCentavos:300}}})}});emails.push(email);return criado;}
        c=await usuario('CLIENTE','cliente');t=await usuario('TAROLOGO','tarologo');
        await require('../fixtures/sessao-prisma.cjs')(db, c, t);
        await db.movimentoCarteira.create({data:{idUsuario:c.id,tipo:'CREDITO_DEMO',valorCentavos:100000,chaveIdempotencia:prefixo+':credito'}});

        const body = {idTarologo:t.id, dataHora:new Date(Date.now()+2000).toISOString(), duracaoMinutos:10};
        const chave = randomUUID();
        const reserva = await api('/consultas', c, body, chave);
        assert.equal(reserva.status,201);
        id = reserva.body.consulta.id;
        assert.deepEqual(await api('/consultas', c, body, chave), reserva);
        sc=await entrar(c);st=await entrar(t);await pronto(sc,true);await pronto(st,true);await pausa(2100);
        let a=await api(`/consultas/${id}/atendimento`,t);assert.equal((await api(`/consultas/${id}/status`,t,{status:'EM_ANDAMENTO',revisaoAtendimento:a.body.atendimento.revisao},null,'PATCH')).status,200);
        await pronto(sc,false);await pronto(st,false);

        mesa = (await st.emitir('mesa_obter',{idConsulta:id})).mesa;
        await agir('selecionar',{sistema:'petit-lenormand',metodo:'linha-tres'});
        await agir('embaralhar');
        await agir('distribuir');
        await agir('revelar',{posicao:1});
        verificarCartasPublicas(mesa);
        assert.equal(mesa.cartas.filter(p=>!p.revelada).length,2);
        const cartas = cliente => cliente.cartaTiragemAstral.findMany({
            where:{idTiragem:mesa.tiragemId},orderBy:{ordem:'asc'}
        });
        const ordem = await cartas(db);
        assert.equal(ordem.length,36);
        const anterior = token(c);
        const {revogar} = require('../../src/services/seguranca-conta');
        assert.equal(await revogar(db,c.id,c.tipo,{id:c.sid,motivo:'TITULAR'}),1);
        await sc.esperar('fechado');
        await assert.rejects(conectarSocket(http.base,anterior));
        assert.equal(st.connected,true);
        await require('../fixtures/sessao-prisma.cjs')(db,c);
        sc = await entrar(c);
        for (const socket of [sc,st]) {
            const recuperada = await socket.emitir('mesa_obter',{idConsulta:id});
            assert.deepEqual(recuperada.mesa,mesa);
        }
        async function verificar(banco) {
            assert.deepEqual(await cartas(banco),ordem);
            for (const tipo of ['PRONTO','AGENDADO','REVOGACAO'])
                assert.equal(await banco.notificacao.count({where:{usuarioId:c.id,tipo}}),1);
            assert.equal((await banco.consulta.findUnique({where:{id}})).status,'EM_ANDAMENTO');
            assert.equal(await banco.movimentoCarteira.count({where:{idConsulta:id,tipo:'DEBITO_CONSULTA'}}),1);
            assert.equal(await banco.eventoSeguranca.count({where:{usuarioId:c.id,tipo:'REVOGACAO'}}),1);
            assert.ok((await banco.sessaoConta.findUnique({where:{id:require('jsonwebtoken').decode(anterior).sid}})).encerradaEm);
        }
        await verificar(db);
        return async banco => {
            await verificar(banco);
            const restaurada = require('../../src/services/mesa-astral/servico-persistente').criarServicoPersistente({
                prisma:banco, autenticar:(jwt,tx)=>autenticar(jwt,tx || banco)
            });
            assert.deepEqual((await restaurada.obter({token:token(c),salaAutorizada:q=>q===id},id)).mesa,mesa);
            console.log('OK revogação, reconexão, cartas ocultas, débito único e reinício de mysqld');
        };
    } finally {
        if (io) await Promise.all([...io.sockets.sockets.keys()].map(key => coord.sair(key)));
        sockets.forEach(s=>s.fechar());
        if (io) await new Promise(resolve=>io.close(resolve));
        coord?.dispose();
        await http?.encerrar();
    }
};
