'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {conectarSocket}=require('../fixtures/socket-realtime.cjs');
const pausa=ms=>new Promise(resolve=>setTimeout(resolve,ms));

// Processo exclusivo do runner de cadastro. Os dois serviços usam a mesma transação de encerramento.
function preparar(db) {
    const destino=new URL(process.env.DATABASE_URL);
    assert.equal(destino.hostname,'localhost');
    assert.match(destino.searchParams.get('socket'),/\/taro-cadastro-[^/]+\/mysql\.sock$/);
    const autenticar=(...args)=>require('../../src/middlewares/auth.middlewares').verificarToken(...args);
    const mesa=require('../../src/services/mesa-astral/servico-persistente').criarServicoPersistente({prisma:db,autenticar});
    const servico=require('../../src/services/atendimento/servico-persistente').criarServicoPersistente({
        prisma:db,habilitado:true,inicioPolitica:new Date(Date.now()-10000),aoEncerrarEmTransacao:mesa.registrarEncerramentoEmTransacao});
    const eventos=require('../../src/services/consulta-eventos.service');
    const coord=require('../../src/services/atendimento/coordenador').criarCoordenador({servico,
        publicar:eventos.publicarAtendimento,publicarConsulta:eventos.publicarEstadoConsulta});
    require('../../src/services/atendimento/runtime').obterAtendimento=()=>coord;
    require('../../src/services/mesa-astral/runtime').obterMesa=()=>mesa;
    return coord;
}

async function cadastrar({db,pedir,senha,login,mensagens,avancar}) {
    const email='jornada@example.test', celular='(11) 90000-0042';
    const {cliente:{id}}=await pedir(null,'/clientes',{email,celular,senha,nome:'Pessoa fictícia'},201);
    const token=await login(email);
    for (const [canal,destino] of [['email',email],['sms',celular]]) {
        avancar();
        await pedir(token,'/auth/contatos',{canal,destino,senhaAtual:senha});
        await pedir(token,'/auth/contatos/confirmar',{canal,codigo:mensagens.at(-1).codigo});
    }
    const r=await pedir(token,'/auth/contatos');
    assert.ok(r.emailVerificado && r.celularVerificado);
    await db.$transaction([
        db.usuario.update({where:{id},data:{saldoCentavos:10000}}),
        db.movimentoCarteira.create({data:{idUsuario:id,tipo:'CREDITO_DEMO',valorCentavos:10000,chaveIdempotencia:randomUUID()}})
    ]);
    console.log('OK cadastro do cliente e dois contatos simulados');
    return {token,id};
}

async function consultar({base,db,pedir,adm,comprador,a,tc}) {
    const c=comprador.token,t=a.token;
    await pedir(c,'/clientes/favoritos/'+a.id,undefined,200,'PUT');
    await pedir(t,'/tarologos/'+a.id,{disponivel:true},200,'PUT');
    const semanal=Array.from({length:7},(_,dia)=>({dia,inicio:0,fim:1440}));
    await pedir(t,'/tarologos/agenda',{fuso:'UTC',ativa:true,semanal,excecoes:[]},200,'PUT');
    const inicio=Date.now()+3000, chave=randomUUID();
    const reserva=()=>fetch(base+'/consultas',{method:'POST',headers:{authorization:'Bearer '+c,'Content-Type':'application/json','Idempotency-Key':chave},
        body:JSON.stringify({idTarologo:a.id,dataHora:new Date(inicio).toISOString(),duracaoMinutos:10})});
    const primeira=await reserva();
    const r=await primeira.json();
    assert.equal(primeira.status,201,r.mensagem);
    assert.deepEqual(await (await reserva()).json(),r);
    const id=r.consulta.id, rota='/consultas/'+id;
    assert.ok((await pedir(c,'/auth/notificacoes')).itens.some(n=>n.tipo==='AGENDADO'));
    console.log('OK favorito, agenda, reserva idempotente e notificação');
    const sockets=[];
    async function conectar(token) {
        const s=await conectarSocket(base,token,{timeoutAck:12000});
        sockets.push(s);
        const sala=await s.emitir('entrar_sala',id);
        assert.ok(sala.ok && sala.mesaAstral);
        assert.ok((await s.emitir('atendimento_pronto',{idConsulta:id,geracaoSala:sala.geracaoSala,sequencia:1,pronto:true})).ok);
        return s;
    }
    const mudar=async status=>{
        const {atendimento}=await pedir(t,rota+'/atendimento');
        return pedir(t,rota+'/status',{status,revisaoAtendimento:atendimento.revisao},200,'PATCH');
    };
    try {
        const sc=await conectar(c), st=await conectar(t);
        await pausa(Math.max(100,inicio-Date.now()+200));
        await mudar('EM_ANDAMENTO');
        const msg=await sc.emitir('enviar_mensagem',{idConsulta:id,mensagem:'Leitura sintética'});
        assert.ok(msg.ok);
        assert.deepEqual(await st.esperar('receber_mensagem'),msg.mensagem);
        let mesa=(await st.emitir('mesa_obter',{idConsulta:id})).mesa;
        for (const [acao,extra] of [['selecionar',{sistema:'tarot-marselha',metodo:'marselha-cruz'}],['embaralhar'],['distribuir'],['revelar',{posicao:0}]]) {
            await pausa(150);
            const x=await st.emitir('mesa_comando',{idConsulta:id,instancia:mesa.instancia,revisao:mesa.revisao,operacaoId:randomUUID(),acao,...extra});
            assert.ok(x.ok,acao);
            mesa=x.mesa;
        }
        sc.fechar();
        await pausa(300);
        const volta=await conectar(c);
        assert.deepEqual((await volta.emitir('mesa_obter',{idConsulta:id})).mesa,mesa);
        assert.equal(mesa.cartas.filter(p=>!p.revelada).length,4);
        console.log('OK sala, mensagem, Cruz de Marselha e reconexão');
        const fim=await mudar('FINALIZADO');
        assert.equal(fim.atendimento.estadoLiquidacao,'CONCLUIDA');
        await mudar('FINALIZADO');
        await pedir(c,'/avaliacoes',{idConsulta:id,nota:5,comentario:'Experiência fictícia'},201);
        await pedir(c,'/avaliacoes',{idConsulta:id,nota:5},409);
        assert.ok((await pedir(c,'/consultas/minhas?grupo=historico')).dados.some(q=>q.id===id));
        assert.ok((await pedir(adm,'/admin/relatorio?status=FINALIZADO')).acertos>=1);
        const seguranca=await pedir(adm,'/admin/usuarios/'+comprador.id+'/sessoes');
        assert.ok(seguranca.sessoes.length);
        for (const token of [t,tc,c]) {
            await pedir(token,'/auth/seguranca/sair',{});
            await pedir(token,'/auth/sessao',undefined,401);
        }
        console.log('OK acerto, avaliação única, histórico, administração e logout');
    } finally { for (const s of sockets) s.fechar(); }
    return async banco=>{
        const where={idConsulta:id};
        const acerto=await banco.atendimentoConsulta.findUnique({where});
        assert.equal(acerto.estadoLiquidacao,'CONCLUIDA');
        assert.equal(await banco.movimentoCarteira.count({where:{...where,tipo:'DEBITO_CONSULTA'}}),1);
        assert.equal(await banco.movimentoCarteira.count({where:{...where,tipo:'ESTORNO_CONSULTA'}}),acerto.estornoCentavos>0?1:0);
        assert.equal(acerto.estornoCentavos+acerto.cobradoCentavos,acerto.debitoOriginalCentavos);
        assert.equal((await banco.usuario.findUnique({where:{id:comprador.id}})).saldoCentavos,10000-acerto.cobradoCentavos);
        for (const [usuarioId,tipo] of [[a.id,'AVALIACAO'],[a.id,'FINALIZADO'],[comprador.id,'FINALIZADO']])
            assert.equal(await banco.notificacao.count({where:{usuarioId,tipo}}),1);
        assert.equal(await banco.mensagem.count({where}),1);
        assert.equal(await banco.avaliacao.count({where}),1);
        assert.ok(await banco.eventoSeguranca.count({where:{usuarioId:comprador.id,tipo:'LOGOUT'}}));
        console.log('OK saldo reconciliado, histórico e auditoria após reinício real de mysqld');
    };
}
module.exports={preparar,cadastrar,consultar};
