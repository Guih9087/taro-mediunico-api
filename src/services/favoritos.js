'use strict';
const { erroHttp } = require('../utils/validacao');
const { transacaoSegura } = require('../db/helpers');
const { nomeProfissional, incluirNome } = require('./perfis.service');
const locais = new Map();

function resumo(id, ativo, nome, disponivel) {
    return { id, nome:ativo ? nome : null, ativo, disponivel:ativo && disponivel };
}
async function listar(db,idCliente) {
    if (!db) {
        const {tarologos} = require('../controllers/tarologos.controller');
        return [...(locais.get(idCliente) || [])].reverse().map(id=>{
            const t = tarologos.find(t=>t.id===id);
            return resumo(id,!!t && t.ativo!==false && t.status==='APROVADO',t?.nome,t?.disponivel);
        });
    }
    const lista = await db.favorito.findMany({where:{idCliente},orderBy:[{criadoEm:'desc'},{idTarologo:'desc'}],
        select:{tarologo:{select:{id:true,nome:true,tipo:true,ativo:true,...incluirNome,
            perfilTarologo:{select:{disponivel:true,status:true}}}}}});
    return lista.map(({tarologo:t})=>resumo(t.id,t.ativo && t.perfilTarologo?.status==='APROVADO',
        nomeProfissional(t),t.perfilTarologo?.disponivel));
}
async function alterar(db,idCliente,idTarologo,adicionar) {
    const where = { idCliente,idTarologo };
    if (!db) {
        if (!adicionar) return void locais.get(idCliente)?.delete(idTarologo);
        const t = require('../controllers/tarologos.controller').tarologos.find(t=>t.id===idTarologo);
        if (!t || t.ativo===false || t.status!=='APROVADO') throw erroHttp(404,'Perfil indisponível.');
        if (t.clienteId===idCliente) throw erroHttp(403,'Você não pode favoritar o próprio perfil.');
        if (!locais.has(idCliente)) locais.set(idCliente,new Set());
        locais.get(idCliente).add(idTarologo);
        return;
    }
    if (!adicionar) return void await db.favorito.deleteMany({where});
    if (idCliente===idTarologo) throw erroHttp(403,'Você não pode favoritar o próprio perfil.');
    await transacaoSegura(db, async tx=>{
        const t = await tx.usuario.findFirst({where:{id:idTarologo,ativo:true,
            tipo:{in:['CLIENTE','TAROLOGO']},perfilTarologo:{is:{status:'APROVADO'}}},select:{id:true}});
        if (!t) throw erroHttp(404,'Perfil indisponível.');
        await tx.favorito.createMany({data:[where],skipDuplicates:true});
    });
}
module.exports = { listar, alterar };
