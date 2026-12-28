'use strict';
const { PNG } = require('pngjs');
const { apenasCampos, erroHttp, idPositivo } = require('../utils/validacao');
const { pagina, periodo } = require('./ficha/filtros');
function destino(valor) {
    if (typeof valor !== 'string' || valor.length>1024 || !/^https:\/\/[^/]/i.test(valor) ||
        /[\s\\\x00-\x1F\x7F]/.test(valor)) return null;
    try {
        const url = new URL(valor);
        if (url.username || url.password || url.href.length>1024 || !url.hostname.includes('.')) return null;
        return url.href;
    } catch { return null; }
}
function espacosValidos(espacos) {
    return Array.isArray(espacos) && espacos.length>0 && espacos.length<=2 &&
        new Set(espacos).size===espacos.length &&
        espacos.every(e=>e==='inicio'||e==='catalogo');
}
function logotipo(valor) {
    try {
        if (typeof valor==='string' && valor.length<=12288) {
            const bytes=Buffer.from(valor,'base64');
            if (bytes.toString('base64')===valor && bytes.readUInt32BE(16)<=512 && bytes.readUInt32BE(20)<=256 &&
                bytes[28]===0 && bytes.toString('ascii',12,16)==='IHDR' && bytes.indexOf('IHDR',16)===-1) {
                const normal=PNG.sync.write(PNG.sync.read(bytes,{checkCRC:true}));
                if (normal.length<=9216) return normal;
            }
        }
    } catch { /* formato inválido */ }
    throw erroHttp(422,'Use um PNG simples de até 512 × 256 e 9 KiB.');
}
function validar(b) {
    apenasCampos(b,['nome','destino','logo','inicio','fim','ativo','ordem','espacos']);
    const url=destino(b.destino);
    const {gte:inicio,lt:fim}=periodo(b);
    if (!inicio || !fim || !url || typeof b.nome!=='string' || !b.nome.trim() || b.nome.length>80 ||
        !espacosValidos(b.espacos) || typeof b.ativo!=='boolean' || !Number.isInteger(b.ordem) || b.ordem<0 || b.ordem>9999)
        throw erroHttp(422,'Confira nome, endereço HTTPS, datas, espaços e ordem.');
    return {nome:b.nome.trim(),destino:url,logo:logotipo(b.logo),inicio,fim,ativo:b.ativo,ordem:b.ordem,
        inicial:b.espacos.includes('inicio'),catalogo:b.espacos.includes('catalogo')};
}
const ordem=[{ordem:'asc'},{id:'asc'}];
function apresentar({logo,...campos}) { return {...campos,logo:Buffer.from(logo).toString('base64')}; }
function administrar(router,db) {
    const rota='/patrocinadores';
    router.use(rota,(_req,res,next)=>{
        res.set('Cache-Control','private, no-store');
        next(db?undefined:erroHttp(503,'Requer MySQL.'));
    });
    router.get(rota,async(req,res)=>{
        const pag=pagina(req.query);
        const itens=await db.patrocinador.findMany({orderBy:ordem,...pag,take:pag.take+1});
        res.json({itens:itens.slice(0,pag.take).map(apresentar),mais:itens.length>pag.take});
    });
    router.post(rota,async(req,res)=>{
        const data=validar(req.body);
        res.status(201).json(await db.patrocinador.create({data,select:{id:true}}));
    });
    router.put(rota+'/:id',async(req,res)=>{
        const where={id:idPositivo(req.params.id)};
        const r=await db.patrocinador.updateMany({where,data:validar(req.body)});
        if (!r.count) throw erroHttp(404,'Campanha ausente.');
        res.json(where);
    });
}
async function listar(db,espaco,agora=new Date()) {
    if (!espacosValidos([espaco])) throw erroHttp(400,'Espaço inválido.');
    if (!db) return [];
    return (await db.patrocinador.findMany({where:{ativo:true,inicio:{lte:agora},fim:{gt:agora},
        [espaco==='inicio'?'inicial':'catalogo']:true},orderBy:ordem,take:3,
        select:{nome:true,destino:true,logo:true}})).map(apresentar);
}
module.exports={administrar,listar,validar};
