'use strict';
// Processo novo, somente recuperação de uma fixture durável identificada.
// Nenhum bootstrap/worker financeiro, nenhum acesso de escrita solicitado.
process.once('message',async entrada=>{
    let db, http;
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
        let resultado;
        if (entrada.operacao === 'historico') {
            assert.equal(c.status, 'FINALIZADO');
            http = await require('../fixtures/agendamento-http-transacional.cjs').abrirHTTP({ prisma: db, mesa: servico });
            resultado = {};
            for (const perfil of ['CLIENTE', 'TAROLOGO']) {
                const token = entrada.tokens[perfil];
                const usuario = await require('../../src/middlewares/auth.middlewares').verificarToken(token, db);
                assert.equal(usuario.tipo, perfil);
                assert.equal(usuario.id, perfil === 'CLIENTE' ? c.idCliente : c.idTarologo);
                const resposta = await fetch(http.base + '/consultas/' + c.id + '/mesa/historico', {
                    headers: { Authorization: 'Bearer ' + token }
                });
                resultado[perfil] = { status: resposta.status, body: await resposta.json() };
            }
        } else {
            assert.equal(entrada.operacao, 'mesa');
            resultado = (await servico.obter({token:entrada.token},c.id)).mesa;
        }
        process.send({ok:true,resultado});
    }catch{process.send({ok:false});process.exitCode=1;}
    finally {
        try { await http?.encerrar(); } finally { await db?.$disconnect(); process.disconnect(); }
    }
});
