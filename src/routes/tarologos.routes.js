'use strict';
const router = require('express').Router();
const { usandoMySQL } = require('../db/client');
const tarologo = usandoMySQL ? require('../controllers/mysql/tarologos.controller') : require('../controllers/tarologos.controller');
const { autenticar, apenasAdmin, permitirPerfis } = require('../middlewares/auth.middlewares');
const agenda = require('../services/agenda');
const { prisma } = require('../db/client');
const { idPositivo, erroHttp } = require('../utils/validacao');
const dono = [autenticar,permitirPerfis('TAROLOGO'),(req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    if (req.usuario.statusProfissional!=='APROVADO') return next(erroHttp(403,'Perfil ainda não aprovado.'));
    next();
}];
router.get('/patrocinios',async(req,res)=>{
    res.set('Cache-Control','no-store');
    res.json(await require('../services/patrocinios').listar(prisma,req.query.espaco));
});
router.get('/indicadores',...dono,async(req,res)=>{
    res.json(await require('../services/ficha/consultas').indicadoresProfissionais(prisma,req.usuario.id));
});
router.get('/agenda',...dono,async (req,res)=>{
    const usuarioId = req.usuario.id;
    const dados = prisma ? (await prisma.perfilTarologo.findUnique({where:{usuarioId},select:{agenda:true}}))?.agenda :
        agenda.memoria.get(usuarioId);
    res.json({agenda:dados ?? null});
});
router.put('/agenda',...dono,async (req,res)=>{
    const usuarioId=req.usuario.id, dados=agenda.validar(req.body);
    if (prisma) await prisma.perfilTarologo.update({where:{usuarioId,status:'APROVADO'},data:{agenda:dados}});
    else agenda.memoria.set(usuarioId,dados);
    res.json({ok:true});
});
router.get('/:id/horarios',autenticar,permitirPerfis('CLIENTE','TAROLOGO'), async (req,res)=>{
    res.set('Cache-Control','private, no-store');
    res.json(await agenda.consultar(prisma,idPositivo(req.params.id),req.query));
});
router.get('/', tarologo.listarTarologos);
router.get('/meu-perfil', autenticar, permitirPerfis('TAROLOGO'), tarologo.buscarMeuPerfil);
if (usandoMySQL) router.get('/:id/foto', async (req, res) => {
    const usuarioId = require('../utils/validacao').idPositivo(req.params.id);
    const foto = await require('../db/client').prisma.arquivoProfissional.findFirst({
        where: { usuarioId, tipo: 'foto', cadastro: { estado: 'APROVADO', usuario: { ativo: true,
            tipo: { in: ['CLIENTE', 'TAROLOGO'] }, perfilTarologo: { status: 'APROVADO' } } } }, select: { conteudo: true }
    });
    res.set('Cache-Control', 'no-store');
    if (!foto?.conteudo) return res.sendStatus(404);
    res.type('png').send(Buffer.from(foto.conteudo));
});
router.get('/:id', tarologo.buscarTarologo);
router.post('/', tarologo.criarTarologo);
router.put('/:id', autenticar, permitirPerfis('TAROLOGO'), tarologo.atualizarTarologo);
router.delete('/:id', autenticar, apenasAdmin, tarologo.removerTarologo);
module.exports = router;
