'use strict';
// Processo novo, somente recuperação de uma fixture durável identificada.
// Nenhum bootstrap/worker financeiro, nenhum acesso de escrita solicitado.
process.once('message',async entrada=>{
    let db;
    try{
        const assert=require('node:assert/strict');
        assert.match(entrada.prefixo,/^e331e1-[a-f0-9-]{36}$/);assert.ok(Number.isSafeInteger(entrada.idConsulta)&&entrada.idConsulta>0);
        assert.ok(typeof entrada.jwtSecret==='string'&&entrada.jwtSecret.length>32);
        process.env.NODE_ENV='test';process.env.DATABASE_MODE='memory';process.env.JWT_SECRET=entrada.jwtSecret;
        const o=require('../../scripts/mesa-dev-operacoes'),cfg=o.cfg();
        db=new(require('@prisma/client').PrismaClient)({datasources:{db:{url:cfg.DATABASE_URL}},log:[]});await o.identidade(db,'taro_dev');
        // Mesmo ponto de injeção de client do harness HTTP; autenticação JWT
        // real deve consultar o MySQL, não o repositório em memória do teste.
        const client=require.resolve('../../src/db/client');
        require.cache[client]={id:client,filename:client,loaded:true,exports:{usandoMySQL:true,prisma:db}};
        const c=await db.consulta.findUnique({where:{id:entrada.idConsulta}});assert.ok(c);
        for(const id of[c.idCliente,c.idTarologo]){const u=await db.usuario.findUnique({where:{id}});assert.equal(u.nome,entrada.prefixo);assert.ok(u.email.startsWith(entrada.prefixo+'-'));}
        assert.ok(await db.mesaAstral.findUnique({where:{idConsulta:c.id}}));
        const servico=require('../../src/services/mesa-astral/servico-persistente').criarServicoPersistente({prisma:db,autenticar:require('../../src/middlewares/auth.middlewares').verificarToken});
        const {mesa}=await servico.obter({token:entrada.token},c.id);
        await db.$disconnect();db=null;process.send({ok:true,mesa});process.disconnect();
    }catch{await db?.$disconnect();process.send({ok:false});process.disconnect();process.exitCode=1;}
});
