'use strict';
const { erroHttp, apenasCampos } = require('../utils/validacao');
const { instanteISO } = require('../utils/agendamento');
const memoria = new Map();
const minuto = 60000;
function exigir(ok) {
    if (!ok) throw erroHttp(422,'Confira o fuso, os dias e os intervalos da agenda.');
}
function validar(a) {
    apenasCampos(a,['fuso','semanal','excecoes','ativa']);
    exigir(typeof a.ativa==='boolean' && typeof a.fuso==='string' && /^[a-zA-Z_0-9+/-]{1,64}$/.test(a.fuso));
    try { new Intl.DateTimeFormat('en',{timeZone:a.fuso}); } catch { exigir(false); }
    for (const grupo of ['semanal','excecoes']) {
        const itens = a[grupo];
        exigir(Array.isArray(itens) && itens.length<=100);
        for (const r of itens) {
            const semanal = grupo==='semanal';
            apenasCampos(r,semanal?['dia','inicio','fim']:['data','inicio','fim','abrir']);
            if (semanal) exigir(Number.isInteger(r.dia) && r.dia>=0 && r.dia<=6);
            else {
                exigir(typeof r.data==='string' && /^\d{4}-\d\d-\d\d$/.test(r.data) && typeof r.abrir==='boolean');
                instanteISO(r.data+'T00:00:00Z');
            }
            exigir(Number.isInteger(r.inicio) && Number.isInteger(r.fim) && r.inicio>=0 && r.inicio<r.fim && r.fim<=1440);
        }
    }
    return a;
}
// Intervalos locais semiabertos. Avaliar instantes em UTC evita criar horários
// inexistentes em mudanças de fuso e permite distinguir as duas horas repetidas.
function regra(agenda) {
    if (!agenda) return ()=>true;
    const formato = new Intl.DateTimeFormat('sv-SE',{timeZone:agenda.fuso,year:'numeric',
        month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    const dias = new Map();
    return ms => {
        const texto = formato.format(ms);
        const data = texto.slice(0,10), hora = Number(texto.slice(-5,-3))*60+Number(texto.slice(-2));
        if (!dias.has(data)) {
            const dia = new Date(data+'T00:00:00Z').getUTCDay();
            const permitidos = new Uint8Array(1440).fill(agenda.ativa?0:1);
            for (const r of agenda.semanal) if (r.dia===dia) permitidos.fill(1,r.inicio,r.fim);
            for (const abrir of [true,false]) for (const r of agenda.excecoes)
                if (r.data===data && r.abrir===abrir) permitidos.fill(+abrir,r.inicio,r.fim);
            dias.set(data,permitidos);
        }
        return !!dias.get(data)[hora];
    };
}
function conferir(agenda,inicio,fim) {
    if (!agenda) return;
    const livre = regra(agenda);
    for (let ms=Math.floor(+inicio/minuto)*minuto;ms<+fim;ms+=minuto)
        if (!livre(ms)) throw Object.assign(erroHttp(409,'O período está fora da agenda profissional.'),{codigo:'HORARIO_INDISPONIVEL'});
}
async function consultar(db,id,query) {
    apenasCampos(query,['inicio','fim','duracao']);
    const inicio = +instanteISO(query.inicio), fim = +instanteISO(query.fim);
    const duracao = Number(query.duracao);
    exigir(inicio<fim && fim-inicio<=32*86400000 && inicio%minuto===0 &&
        typeof query.duracao==='string' && Number.isInteger(duracao) && duracao>=10 && duracao<=240);
    const perfil = db ? await db.perfilTarologo.findFirst({where:{usuarioId:id,status:'APROVADO',usuario:{ativo:true}},
        select:{agenda:true,disponivel:true}}) : require('../controllers/tarologos.controller').tarologos
        .find(t=>t.id===id && t.status==='APROVADO' && t.ativo!==false);
    if (!perfil) throw erroHttp(404,'Profissional indisponível.');
    if (!perfil.disponivel) return [];
    const agora = Date.now();
    const a = Math.max(inicio,Math.ceil((agora+1)/(15*minuto))*15*minuto);
    if (a>=fim) return [];
    const b = fim+duracao*minuto;
    const estados = ['AGENDADO','EM_ANDAMENTO'];
    const ocupados = db ? await db.consulta.findMany({where:{OR:[{idTarologo:id},{idCliente:id}],
        status:{in:estados},dataHora:{lt:new Date(b)},fimPrevisto:{gt:new Date(a)}},
        select:{dataHora:true,fimPrevisto:true}}) :
        require('../controllers/consultas.controller').consultas.filter(c=>estados.includes(c.status) &&
            (c.idTarologo===id || c.idCliente===perfil.clienteId));
    const livre = regra(db?perfil.agenda:memoria.get(id));
    const bloqueio = new Uint8Array(Math.ceil((b-a)/minuto));
    for (const c of ocupados) {
        const de = +new Date(c.dataHora);
        const ate = c.fimPrevisto ? +new Date(c.fimPrevisto) : de+c.duracaoMinutos*minuto;
        if (de<b && ate>a) bloqueio.fill(1,Math.max(0,Math.floor((de-a)/minuto)),Math.ceil((ate-a)/minuto));
    }
    const slots=[];
    let restantes=0;
    for (let i=bloqueio.length-1;i>=0;i--) {
        const ms=a+i*minuto;
        restantes=livre(ms)?restantes+1:0;
        if (ms<fim && i%15===0 && restantes>=duracao)
            slots.push({inicio:new Date(ms).toISOString(),ocupado:bloqueio.subarray(i,i+duracao).includes(1)});
    }
    return slots.reverse();
}
module.exports={validar,conferir,consultar,memoria};
