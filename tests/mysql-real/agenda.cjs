'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
module.exports=async ({db,tc,pedir,senha,base},{dupla})=>{
    const tp=(await pedir(null,'/auth/login',{email:dupla.email,senha,perfil:'TAROLOGO'})).token;
    const rota='/tarologos/agenda';
    await pedir(tc,rota,undefined,403);
    const data=new Date(Date.now()+10*86400000).toISOString().slice(0,10);
    const a={fuso:'UTC',ativa:true,semanal:[],excecoes:[{data,inicio:600,fim:660,abrir:true}]};
    const salvar = agenda=>pedir(tp,rota,agenda,200,'PUT');
    await salvar(a);
    assert.deepEqual((await pedir(tp,rota)).agenda,a);
    const query = new URLSearchParams({inicio:data+'T00:00:00Z',fim:data+'T23:59:00Z',duracao:'10'});
    const horarios=()=>pedir(tc,'/tarologos/'+dupla.id+'/horarios?'+query);
    assert.equal((await horarios()).length,4);
    const saldo=async ()=>(await db.usuario.findUnique({where:{id:2}})).saldoCentavos;
    const antes=await saldo();
    const reservar=hora=>require('../../src/services/agendamento.service').agendar(db,2,
        {idTarologo:dupla.id,dataHora:data+'T'+hora+':00Z',duracaoMinutos:10},randomUUID());
    await assert.rejects(reservar('10:55'),e=>e.codigo==='HORARIO_INDISPONIVEL');
    const socket=await require('../fixtures/socket-realtime.cjs').conectarSocket(base,tc);
    try {
    const r=await Promise.allSettled([reservar('10:00'),reservar('10:00')]);
    assert.equal(r.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(r.find(x=>x.status==='rejected').reason.codigo,'HORARIO_INDISPONIVEL');
    // A tarifa histórica era 275. A atual da fixture é 500 centavos por minuto.
    assert.equal(antes-await saldo(),500*10);
    const criado = r.find(x=>x.status==='fulfilled').value.resposta.consulta.id;
    assert.equal(await db.movimentoCarteira.count({where:{idConsulta:criado,tipo:'DEBITO_CONSULTA'}}),1);
    assert.equal((await horarios())[0].ocupado,true);
    const movimentos = await pedir(tc,'/clientes/movimentos?limite=1');
    assert.equal(movimentos.dados[0].idConsulta,criado);
    assert.equal(movimentos.dados[0].valorCentavos,-5000);
    assert.ok(!('chaveIdempotencia' in movimentos.dados[0]));
    await pedir(tp,'/clientes/movimentos',undefined,403);
    assert.ok((await pedir(tc,'/consultas/minhas?grupo=ativas')).dados.some(c=>c.id===criado));
    assert.ok((await pedir(tc,'/consultas/minhas?grupo=historico')).dados.every(c=>c.status==='FINALIZADO'));
    await pedir(tc,'/clientes/movimentos?idUsuario=1',undefined,400);
    await salvar({...a,excecoes:[]});
    assert.equal(await db.consulta.count({where:{idCliente:2,idTarologo:dupla.id,status:'AGENDADO',dataHora:new Date(data+'T10:00:00Z')}}),1);
    assert.equal(await socket.esperar('notificacoes_alteradas'),undefined);
    const caminho='/auth/notificacoes';
    const lista=await pedir(tc,caminho);
    assert.equal(lista.itens.filter(n=>n.tipo==='AGENDADO').length,1);
    assert.ok(lista.proxima);
    assert.ok(lista.itens.every(n=>!('usuarioId' in n) && n.tipo!=='PROXIMA'));
    const ler=caminho+'/'+lista.itens[0].id+'/lida';
    assert.equal((await pedir(tp,ler,{})).quantidade,0);
    assert.equal((await pedir(tc,ler,{})).quantidade,1);
    assert.equal((await pedir(tc,ler,{})).quantidade,0);
    await pedir(tc,caminho+'/todas/lida',{});
    assert.equal((await pedir(tc,caminho)).naoLidas,0);
    assert.ok((await pedir(tp,caminho)).naoLidas);
    } finally { socket.fechar(); }
    console.log('OK notificações, isolamento e atualização no socket após confirmação');
    console.log('OK agenda e concorrência com débito único, sem cancelamento retroativo');
};
