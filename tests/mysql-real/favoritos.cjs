'use strict';
const assert = require('node:assert/strict');
module.exports = async ({db,tc,adm,pedir,login},{dupla})=>{
    const outro = await login(dupla.email);
    const rota='/clientes/favoritos';
    const gravar=(token,method='PUT',status=200)=>pedir(token,rota+'/'+dupla.id,undefined,status,method);
    await gravar(adm,'PUT',403);
    await gravar(outro,'PUT',403);
    await Promise.all([gravar(tc),gravar(tc)]);
    assert.equal((await pedir(tc,rota)).length,1);
    assert.deepEqual(await pedir(outro,rota),[]);
    const where = { usuarioId:dupla.id };
    const p = await db.perfilTarologo.findUnique({where});
    try {
        await db.perfilTarologo.update({where,data:{disponivel:false}});
        assert.equal((await pedir(tc,rota))[0].disponivel,false);
        await db.perfilTarologo.update({where,data:{status:'BLOQUEADO'}});
        assert.deepEqual(await pedir(tc,rota),[{id:dupla.id,nome:null,ativo:false,disponivel:false}]);
        await gravar(tc,'PUT',404);
        await gravar(tc,'DELETE');
        await gravar(tc,'DELETE');
        assert.deepEqual(await pedir(tc,rota),[]);
    } finally {
        await db.perfilTarologo.update({where,data:{status:p.status,disponivel:p.disponivel}});
    }
    console.log('OK favoritos únicos, isolados, indisponíveis e removíveis');
};
