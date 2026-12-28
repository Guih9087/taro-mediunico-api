'use strict';
const { Router } = require('express');
const { prisma } = require('../db/client');
const { autenticar, apenasAdmin } = require('../middlewares/auth.middlewares');
const { apenasCampos, idPositivo, erroHttp } = require('../utils/validacao');
const { painel } = require('../services/painel-seguranca');
const { evento, revogar } = require('../services/seguranca-conta');
const { auditarFicha } = require('../services/auditoria-admin.service');

function montar(admin = false) {
    const router = Router({ mergeParams:true });
    if (admin) router.use(auditarFicha('sessoes'), autenticar, apenasAdmin);
    else router.use(autenticar);
    router.use(async (req,res,next) => {
        const perfil = req.usuario.tipo;
        if (admin) {
            const id = idPositivo(req.params.id);
            const alvo = await prisma.usuario.findFirst({where:{id, tipo:{in:['CLIENTE','TAROLOGO']}},select:{id:true}});
            if (!alvo) throw erroHttp(404,'Conta indisponível.');
            req.alvo = id;
        } else {
            req.alvo = req.usuario.id;
        }
        next();
    });
    router.get('/', async (req,res) => {
        const dados = await painel(prisma,req.alvo,req.usuario.tipo,req.sid,req.query,admin);
        if (admin) await evento(prisma,req.alvo,'CONSULTA_SEGURANCA',{administradorId:req.usuario.id});
        res.json(dados);
    });
    router.post('/revogar', async (req,res) => {
        apenasCampos(req.body, admin ? ['alvo','confirmar','justificativa'] : ['alvo']);
        const { alvo, confirmar, justificativa } = req.body;
        if (admin && (confirmar !== true || !['SOLICITACAO_TITULAR','RISCO_ACESSO','SUPORTE_A_CONTA'].includes(justificativa)))
            throw erroHttp(422,'Confirme e informe o motivo.');
        const grupo = alvo === (admin ? 'todas' : 'outras');
        if (!grupo && (typeof alvo !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(alvo) || alvo===req.sid))
            throw erroHttp(400,'Sessão inválida.');
        const quantidade = await revogar(prisma,req.alvo,req.usuario.tipo,{
            ...(grupo ? (admin ? {} : {exceto:req.sid}) : {id:alvo}),
            motivo: admin ? 'ADMIN' : 'TITULAR',
            ...(admin && {administradorId:req.usuario.id, justificativa})
        });
        res.json({quantidade});
    });
    if (!admin) router.post('/sair',async (req,res)=>{
        await revogar(prisma,req.alvo,req.usuario.tipo,{id:req.sid,motivo:'LOGOUT'});
        res.json({ok:true});
    });
    return router;
}
module.exports = { montar };
