'use strict';
const { idPositivo, apenasCampos } = require('../utils/validacao');
const caixas = new WeakMap();
const pendentes = new WeakMap();
let proximo = 0;
function chave(db,id,perfil) {
    return db ? id : require('./usuarios.service').contaDaSessao(perfil,id);
}
function caixa(conta) {
    if (!caixas.has(conta)) caixas.set(conta,[]);
    return caixas.get(conta);
}
function publicar(conta) {
    require('./sessoes.service').avisar(conta);
}
function iniciar(tx,destinos) { pendentes.set(tx,destinos); }
function avisar(db,conta) {
    const fila = db && pendentes.get(db);
    if (fila) fila.add(conta);
    else publicar(conta);
}
async function registrar(db,usuarioId,perfil,tipo,ref,quando=new Date()) {
    const conta = chave(db,usuarioId,perfil);
    if (!conta) return;
    const data = {usuarioId,tipo,chave:tipo+'_'+ref,quando};
    if (db) {
        // Adaptadores de ensaio anteriores à migração não têm este modelo.
        if (!db.notificacao?.createMany) return;
        const r = await db.notificacao.createMany({data:[data],skipDuplicates:true});
        if (!r.count) return;
    } else {
        const itens = caixa(conta);
        if (itens.some(n=>n.chave===data.chave)) return;
        itens.unshift({...data,id:++proximo,lidaEm:null});
        itens.splice(500);
    }
    avisar(db,conta);
}
async function consulta(db,c,status) {
    for (const [id,perfil] of [[c.idCliente,'CLIENTE'],[c.idTarologo,'TAROLOGO']]) {
        if (status==='AGENDADO') {
            const inicio = new Date(c.dataHora).getTime();
            if (inicio>Date.now()) await registrar(db,id,perfil,'PROXIMA',c.id,new Date(Math.max(Date.now(),inicio-15*60000)));
        } else {
            const filtro = {usuarioId:id,chave:'PROXIMA_'+c.id};
            if (db) await db.notificacao?.deleteMany?.({where:filtro});
            else {
                const conta = chave(null,id,perfil);
                if (conta) caixas.set(conta,caixa(conta).filter(n=>n.chave!==filtro.chave));
            }
        }
        await registrar(db,id,perfil,status,c.id);
    }
}
async function listar(db,u,q) {
    apenasCampos(q,['pagina']);
    const pagina = idPositivo(q.pagina??1), agora=new Date();
    const skip = Math.min(pagina-1,1000000)*10;
    const conta = chave(db,u.id,u.tipo);
    const where={usuarioId:u.id,quando:{lte:agora}};
    const locais=db?null:caixa(conta);
    const disponiveis=locais?.filter(n=>n.quando<=agora).sort((a,b)=>b.quando-a.quando || b.id-a.id);
    const [itens,naoLidas,proxima] = db ? await Promise.all([
        db.notificacao.findMany({where,orderBy:[{quando:'desc'},{id:'desc'}],take:11,skip}),
        db.notificacao.count({where:{...where,lidaEm:null}}),
        db.notificacao.findFirst({where:{usuarioId:u.id,quando:{gt:agora}},orderBy:{quando:'asc'},select:{quando:true}})
    ]) : [disponiveis.slice(skip,skip+11),disponiveis.filter(n=>!n.lidaEm).length,
        locais.filter(n=>n.quando>agora).sort((a,b)=>a.quando-b.quando)[0]];
    return {naoLidas,mais:itens.length>10,proxima:proxima?.quando??null,
        itens:itens.slice(0,10).map(({id,tipo,quando,lidaEm})=>({id,tipo,quando,lida:!!lidaEm}))};
}
async function ler(db,u,alvo) {
    const id=alvo==='todas'?undefined:idPositivo(alvo);
    const agora=new Date(), conta=chave(db,u.id,u.tipo);
    let quantidade=0;
    if (db) quantidade=(await db.notificacao.updateMany({
        where:{id,usuarioId:u.id,lidaEm:null,quando:{lte:agora}},data:{lidaEm:agora}})).count;
    else for (const n of caixa(conta)) if ((!id || id===n.id) && !n.lidaEm && n.quando<=agora) {
        n.lidaEm=agora;
        quantidade++;
    }
    if (quantidade) avisar(db,conta);
    return {quantidade};
}
module.exports={iniciar,publicar,registrar,consulta,listar,ler};
