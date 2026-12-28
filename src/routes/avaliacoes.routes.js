'use strict';
const router = require('express').Router();
const { usandoMySQL } = require('../db/client');
const avaliacoes = usandoMySQL ? require('../controllers/mysql/avaliacoes.controller') : require('../controllers/avaliacoes.controller');
const { autenticar, permitirPerfis } = require('../middlewares/auth.middlewares');
router.post('/', autenticar, permitirPerfis('CLIENTE'), avaliacoes.criarAvaliacao);
const { prisma } = require('../db/client');
const { idPositivo } = require('../utils/validacao');
const { listar, alterar } = require('../services/reputacao');
const admin = permitirPerfis('ADMIN');
const contas = permitirPerfis('CLIENTE','TAROLOGO');
router.use((req,res,next)=>{res.set('Cache-Control','private, no-store'); next();});
router.get('/tarologo/:idTarologo', async (req,res)=>{
    const idTarologo = idPositivo(req.params.idTarologo);
    res.json({idTarologo,...await listar(prisma,{idTarologo},req.query,'PUBLICO')});
});
router.get('/minhas',autenticar,contas,async (req,res)=>{
    const {id,tipo} = req.usuario;
    const dados = await listar(prisma,tipo==='CLIENTE'?{idCliente:id}:{idTarologo:id},req.query,tipo);
    if (tipo==='CLIENTE') {
        const janela = require('../services/reputacao').pagina(req.query);
        const pendentes = prisma ? await prisma.consulta.findMany({
            where:{idCliente:id,status:'FINALIZADO',avaliacao:null},select:{id:true},
            orderBy:{id:'desc'},skip:janela.skip,take:janela.take+1
        }) : require('../controllers/consultas.controller').consultas.filter(c=>
            c.status==='FINALIZADO' && c.idCliente===id &&
            !avaliacoes.avaliacoes.some(a=>a.idConsulta===c.id)).reverse()
            .slice(janela.skip,janela.skip+janela.take+1).map(({id})=>({id}));
        dados.mais ||= pendentes.length>janela.take;
        dados.pendentes = pendentes.slice(0,janela.take);
    }
    res.json(dados);
});
router.get('/denuncias',autenticar,admin,async (req,res)=>{
    res.json(await listar(prisma,{moderacao:'PENDENTE'},req.query,'ADMIN'));
});
for (const [rota,perfil] of [['denunciar',contas],['moderar',admin]]) {
    router.post('/:id/'+rota,autenticar,perfil,async (req,res)=>{
        res.json(await alterar(prisma,idPositivo(req.params.id),req.usuario,req.body,rota==='moderar'));
    });
}
module.exports = router;
