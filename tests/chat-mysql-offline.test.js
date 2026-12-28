'use strict';
process.env.DATABASE_MODE='memory';process.env.NODE_ENV='test';process.env.JWT_SECRET='FICTICIO_CHAT_MYSQL_SIMULADO_331_123456789';
const{test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),jwt=require('jsonwebtoken');
async function ambiente(){
    const db=require('../src/db/client'),anterior={...db};
    const estado={usuario:{sessoes:require('./fixtures/sessao.cjs').lista(),id:1,tipo:'CLIENTE',nome:'Cliente',email:'cliente@example.test',ativo:true},consulta:{id:7,idCliente:1,idTarologo:2,status:'EM_ANDAMENTO'},mensagens:[],tentativas:0,raiz:0,authTx:0,falha:null};
    const prisma={usuario:{findUnique:async()=>{estado.raiz++;return estado.usuario;}},async $transaction(fn,options){
        estado.tentativas++;assert.equal(options.isolationLevel,'Serializable');const antes=structuredClone(estado.mensagens);
        const tx={usuario:{findUnique:async()=>{estado.authTx++;return estado.usuario;}},consulta:{findUnique:async()=>estado.consulta},mensagem:{
            findMany:async args=>{assert.deepEqual(args.where,{idConsulta:7});assert.equal(args.take,100);assert.deepEqual(args.include.emissor.select,{nome:true,tipo:true,cadastroProfissional:{select:{nomeProfissional:true}}});return [...estado.mensagens].reverse().map(m=>({...m,emissor:{nome:'Cliente',tipo:'CLIENTE'}}));},
            create:async({data})=>{const m={id:estado.mensagens.length+1,...data,criadoEm:new Date()};estado.mensagens.push(m);return m;}}};
        try{const r=await fn(tx);if(estado.falha){const tipo=estado.falha;estado.falha=null;throw tipo==='P2034'?Object.assign(new Error('deadlock sintético'),{code:'P2034'}):new Error('SEGREDO_INTERNO_NAO_EXIBIR');}return r;}
        catch(e){estado.mensagens=antes;throw e;}
    }};
    db.usandoMySQL=true;db.prisma=prisma;
    const paths=['../src/middlewares/auth.middlewares','../src/services/chat.service'].map(p=>require.resolve(p));paths.forEach(p=>delete require.cache[p]);
    const{registrarChat}=require('../src/services/chat.service');
    const io=new EventEmitter();io.httpServer=new EventEmitter();io.use=fn=>{io.autenticar=fn;};io.transmissoes=[];
    io.to=sala=>({emit:(evento,dados)=>io.transmissoes.push({sala,evento,dados})});
    io.in=()=>({socketsLeave:sala=>io.socket?.rooms.delete(sala)});
    registrarChat(io);
    class Socket extends EventEmitter{
        constructor(){super();this.connected=true;this.rooms=new Set();this.enviados=[];this.handshake={auth:{token:jwt.sign({sid:require('./fixtures/sessao.cjs').sid,id:1,tipo:'CLIENTE',email:estado.usuario.email},process.env.JWT_SECRET,{expiresIn:'1h'})}};}
        emit(nome,dados){this.enviados.push({nome,dados});return true;}
        async join(sala){this.rooms.add(sala);}async leave(sala){this.rooms.delete(sala);}
        disconnect(){this.connected=false;super.emit('disconnect');}
        evento(nome,dados){return new Promise((resolve,reject)=>{this.listeners(nome)[0](dados,resolve).catch(reject);});}
    }
    const socket=new Socket();io.socket=socket;
    await new Promise((resolve,reject)=>io.autenticar(socket,e=>e?reject(e):resolve()));io.emit('connection',socket);
    return{estado,io,socket,fechar(){socket.disconnect();io.httpServer.emit('close');Object.assign(db,anterior);paths.forEach(p=>delete require.cache[p]);}};
}
test('Chat MySQL simulado: vínculo, conta e mensagens usam a mesma transação e histórico seleciona somente dados públicos',async()=>{
    const a=await ambiente();try{
        assert.equal((await a.socket.evento('entrar_sala',7)).ok,true);assert.equal(a.estado.authTx,1);assert.equal(a.estado.raiz,1);
        const r=await a.socket.evento('enviar_mensagem',{idConsulta:7,mensagem:'Mensagem transacional'});assert.equal(r.ok,true);
        assert.equal(a.estado.authTx,2);assert.equal(a.estado.mensagens.length,1);assert.equal(a.io.transmissoes.length,1);
        assert.equal(a.io.transmissoes[0].dados.id,r.mensagem.id);assert.equal(a.estado.raiz,1);
    }finally{a.fechar();}
});
test('Chat MySQL simulado: consulta encerrada ou conta bloqueada não grava nem transmite',async()=>{
    for(const condicao of ['FINALIZADO','BLOQUEADO']){const a=await ambiente();try{
        await a.socket.evento('entrar_sala',7);
        if(condicao==='FINALIZADO')a.estado.consulta.status='FINALIZADO';else a.estado.usuario.ativo=false;
        const r=await a.socket.evento('enviar_mensagem',{idConsulta:7,mensagem:'Não gravar'});assert.equal(r.ok,false);
        assert.equal(a.estado.mensagens.length,0);assert.equal(a.io.transmissoes.length,0);
    }finally{a.fechar();}}
});
test('Chat MySQL simulado: rollback não divulga falha interna e retry P2034 transmite somente depois do sucesso',async()=>{
    for(const falha of ['ERRO','P2034']){const a=await ambiente();try{
        await a.socket.evento('entrar_sala',7);a.estado.falha=falha;
        const r=await a.socket.evento('enviar_mensagem',{idConsulta:7,mensagem:'Teste de falha'});
        if(falha==='ERRO'){assert.equal(r.ok,false);assert.equal(a.estado.mensagens.length,0);assert.equal(a.io.transmissoes.length,0);assert.ok(!JSON.stringify(r).includes('SEGREDO'));}
        else{assert.equal(r.ok,true);assert.equal(a.estado.mensagens.length,1);assert.equal(a.io.transmissoes.length,1);assert.equal(a.estado.tentativas,3);}
    }finally{a.fechar();}}
});
