'use strict';
const assert = require('node:assert/strict');
const { amostra } = require('../../src/services/cadastro/arquivos');
const { expurgar, politica } = require('../../src/services/cadastro/retencao');

module.exports = async function central(ctx) {
    const { db, pedir, admin, adm, outroAdm, tc, login } = ctx;
    const logo = await require("./patrocinadores.cjs")(ctx);
    ctx.logo=logo;
    const casos = await require('./central-dados.cjs')(ctx);
    const { dupla, editando, candidataNova, bloqueada, recebida, feita } = casos;
    {
        const rota='/admin/relatorio';
        await pedir(tc,rota,undefined,403);
        for (const q of ['limite=51','ordem=invalida','status=foo','inicio=2026','email=a']) await pedir(adm,rota+'?'+q,undefined,400);
        const rel=await pedir(adm,rota+'?limite=2&ordem=asc');
        assert.deepEqual(Object.keys(rel.itens[0]).sort(),['dataHora','duracaoMinutos','status']);
        assert.equal(rel.total,await db.consulta.count());
        assert.equal(rel.aprovados,await db.perfilTarologo.count({where:{status:'APROVADO',usuario:{ativo:true}}}));
        assert.equal((await pedir(adm,rota+'?fim=2000-01-01T00:00:00.000Z')).total,0);
        const fim=await pedir(adm,rota+'?status=FINALIZADO');
        assert.equal(fim.total,await db.consulta.count({where:{status:'FINALIZADO'}}));
        assert.ok(fim.itens.every(c=>c.status==='FINALIZADO'));
        assert.deepEqual((await pedir(adm,rota+'?ordem=asc&pagina=2&limite=1')).itens,rel.itens.slice(1));
    }
    const id = dupla.id, raiz = (i,rota) => '/admin/usuarios/' + i + '/' + rota;
    const motivo = { justificativa: 'AUDITORIA_INTERNA' };
    const ler = (rota, i = id, body, status = 200, token = adm) => pedir(token, raiz(i,rota), body, status);
    const logs = [], info = console.info;
    console.info = s => { if (typeof s === 'string' && s.includes('ADMIN_FICHA')) logs.push(JSON.parse(s)); else info(s); };
    const segredo = /senha|token|chaveIdempotencia|desafio|versaoSessao|codigo|sha256|\bhash\b|Carta oculta|Histórico sintético|RASCUNHO-SECRETO|INEDITO|Identidade inédita|data:image/i;
    const semSegredos = r => assert.doesNotMatch(JSON.stringify(r), segredo);
    try {
        const alteracao = '/cadastro/revisoes/' + candidataNova.id + '/decisao';
        for (const itens of [[],[''],['desconhecido'],null]) await pedir(adm, alteracao,
            { revisao: 8, estado: 'CORRECAO', motivo: 'Teste', itens }, 422);
        assert.equal(await db.eventoProfissional.count({ where: { usuarioId: candidataNova.id } }), 0);
        console.log('OK 04 · backend exige item válido');
        const tt = await login(candidataNova.email);
        const rotas = ['resumo','dados','profissional','documentos','historico','seguranca','versoes/8','consultas','consultas/' + feita,
            'financeiro','avaliacoes','contatos','nome-civil','documentos/8/documento','documentos/8/comprovante'];
        for (const rota of rotas) {
            const body = /^(contatos|nome-civil|documentos\/)/.test(rota) ? motivo : undefined;
            for (const [token, codigo] of [[tc,403],[tt,403],[null,401],['invalido',401]]) await ler(rota, id, body, codigo, token);
            if (/^(documentos|versoes|nome-civil)/.test(rota)) await ler(rota, id, body, 403, outroAdm);
            if (rota !== 'documentos/8/documento') semSegredos(await ler(rota, id, body));
        }
        const semRevisao = await ler('profissional', id, undefined, 200, outroAdm);
        assert.equal(semRevisao.ultimo, undefined);
        assert.equal((await ler('historico', id, undefined, 200, outroAdm)).dados.length, 1);
        await ler('resumo', admin.id, undefined, 404);
        await ler('resumo', 2147483647, undefined, 404);
        await db.usuario.update({ where: { id: admin.id }, data: { ativo: false } });
        await ler('resumo', id, undefined, 401);
        await db.usuario.update({ where: { id: admin.id }, data: { ativo: true } });
        console.log('OK 21–24 · todas as rotas, sessão inválida, admin inativo, revisor e projeções');
        const cliente = await db.usuario.findUnique({ where: { id: 2 }, include: { acessoConta: true } });
        assert.equal((await ler('resumo',2)).nomeExibicao, cliente.nome);
        assert.equal((await ler('resumo',bloqueada.id)).ativo,false);
        const dados = await ler('dados', 2);
        assert.ok(!dados.email.includes('@example.test') && !dados.telefone.includes('90000'));
        assert.deepEqual(await ler('contatos', 2, motivo), { email: cliente.email, telefone: cliente.acessoConta.celular });
        assert.equal((await ler('nome-civil',id,motivo)).nomeCompleto, 'Nome Civil Sintético');
        assert.equal((await ler('seguranca',2)).celularVerificadoEm, cliente.acessoConta.celularVerificadoEm.toISOString());
        assert.equal((await ler('profissional')).atual.valorMinutoCentavos, 500);
        assert.equal((await ler('versoes/8')).perfil.valorMinutoCentavos, 275);
        assert.equal((await ler('versoes/5')).perfil.experiencia, 'Primeira versão');
        const h = await ler('historico');
        assert.deepEqual(h.dados.find(e => e.acao === 'CORRECAO').itens,['documento','experiencia']);
        assert.ok(h.dados.some(e => e.acao === 'REENVIO'));
        const filtrado = await ler('historico?eventos=CANDIDATURA');
        assert.deepEqual(filtrado.dados.map(e => e.acao), ['APROVADO','REENVIO','CORRECAO','ENVIO','CONTA']);
        assert.equal((await ler('historico?limite=1&pagina=2')).dados[0].acao, h.dados[1].acao);
        console.log('OK 05, 10, 13–15 · histórico, conta bloqueada, contatos, catálogo e versões');
        assert.equal((await ler('resumo',2)).saldoCentavos, 12345);
        const f = await ler('financeiro',2);
        assert.equal(f.gastoCentavos,1375);
        assert.deepEqual(f.valores, { CREDITO_DEMO: 13720, DEBITO_CONSULTA: -2750, ESTORNO_CONSULTA: 1375 });
        assert.equal((await ler('financeiro?tipo=ESTORNO_CONSULTA',2)).total, 1);
        assert.equal((await ler('financeiro?pagina=2&limite=1',2)).dados[0].centavos, -2750);
        const lista = await ler('consultas?papel=TAROLOGO&status=FINALIZADO');
        assert.equal(lista.total,1);
        assert.equal(lista.dados[0].participante, cliente.nome);
        assert.equal(lista.tempoMs,300000);
        assert.equal(lista.cobradoCentavos,1375);
        assert.equal(lista.mediaCentavos,1375);
        assert.equal(lista.estornoCentavos,1375);
        const concluida = await db.atendimentoConsulta.findUnique({ where: { idConsulta: recebida } });
        await db.atendimentoConsulta.update({ where: { idConsulta: recebida },
            data: { estadoLiquidacao: 'PENDENTE', liquidadoEm: null, idMovimentoEstorno: null } });
        assert.equal((await ler('financeiro',2)).cobrancaPendenteCentavos,1375);
        assert.equal((await ler('consultas?papel=TAROLOGO')).cobradoCentavos,null);
        await db.atendimentoConsulta.update({ where: { idConsulta: recebida }, data: { estadoLiquidacao: 'CONCLUIDA',
            liquidadoEm: concluida.liquidadoEm, idMovimentoEstorno: concluida.idMovimentoEstorno } });
        assert.equal((await ler('consultas')).cobradoCentavos,2750);
        assert.equal((await ler('consultas/1',2)).cobradoCentavos,null);
        const tiragem = await ler('consultas/' + recebida + '?papel=TAROLOGO');
        semSegredos(tiragem);
        assert.match(tiragem.tiragens[0].metodo, /três/);
        await ler('consultas/' + recebida, id, undefined, 404);
        await ler('consultas/' + feita, 2, undefined, 404);
        assert.equal((await ler('consultas?ordem=asc&limite=1',2)).dados[0].id, recebida);
        assert.equal((await ler('consultas?inicio=2029-01-01T00:00:00.000Z',2)).total,1);
        assert.equal((await ler('financeiro?fim=2000-01-01T00:00:00.000Z',2)).total,0);
        for (const rota of ['consultas?status=OUTRO','consultas?limite=9999','financeiro?inicio=x','financeiro?tipo=abc',
            'avaliacoes?papel=ADMIN','consultas?pagina=1&pagina=2']) await ler(rota,id,undefined,400);
        const notas = await ler('avaliacoes?papel=TAROLOGO');
        assert.equal(notas.media,5);
        assert.deepEqual(notas.distribuicao,[0,0,0,0,1]);
        assert.equal((await ler('avaliacoes')).media,4);
        assert.equal((await ler('avaliacoes',bloqueada.id)).media,null);
        console.log('OK 16–18 · centavos, liquidação, estorno, legado, filtros, papéis e avaliações');
        const docs = await ler('documentos');
        assert.equal(docs.dados[0].imagens.find(a => a.tipo === 'documento').substituido,true);
        assert.equal(docs.dados[1].imagens.find(a => a.tipo === 'documento').disponivel,false);
        await ler('documentos/5/documento',id,motivo,404);
        await ler('documentos/8/selfie',id,{},422);
        await ler('contatos',2,{ justificativa: 'email@example.test' },422);
        assert.deepEqual(await ler('documentos/8/documento',id,motivo), amostra('documento',2));
        assert.ok(await db.eventoProfissional.count({where:{usuarioId:id,acao:'FICHA_documento',revisorId:admin.id}}));
        assert.ok(logs.some(l => l.tipo === 'documento' && l.resultado === 200 && l.alvoId === id &&
            l.administradorId === admin.id && l.justificativa === motivo.justificativa && l.ocorridoEm));
        assert.ok(logs.some(l => l.resultado === 403));
        semSegredos(logs);
        assert.doesNotMatch(JSON.stringify(logs), /@|Nome Civil Sintético|Ótima experiência|90000-000/);
        for (const rota of ['profissional','resumo','historico','documentos','dados','versoes/8']) semSegredos(await ler(rota,editando.id));
        await ler('documentos/8/selfie',editando.id,motivo,404);
        assert.equal((await ler('documentos',1)).dados.length,0);
        assert.equal((await ler('profissional',1)).ultimo,null);
        console.log('OK 19, 20, 26, 27, 29 · acesso auditado, versões substituídas, isolamento e legado');
        if (!process.argv.includes('--api')) await require('../browser/central.cjs')(ctx, casos);
        await expurgar(db,politica(), new Date(Date.now() + 10 * 86400000));
        await ler('documentos/8/documento',id,motivo,404);
        await ler('nome-civil',id,motivo,404);
        assert.equal((await ler('documentos/8/comprovante',id,motivo)).nomeCompleto,null);
        await expurgar(db,politica(), new Date(Date.now() + 95 * 86400000));
        await ler('documentos/8/comprovante',id,motivo,404);
        const expirado = (await ler('documentos')).dados[0];
        assert.ok(expirado.assinadoEm && !expirado.comprovante);
        assert.ok(await db.eventoSeguranca.count({ where: {
            usuarioId: id, administradorId: admin.id, tipo: { startsWith: 'FICHA_' }, motivo: motivo.justificativa
        } }));
        const recente = await login('c@example.test');
        await require('./agenda.cjs')({...ctx,tc:recente}, casos);
        await require('./favoritos.cjs')({...ctx,tc:recente}, casos);
        await require('./reputacao.cjs')({...ctx,tc:recente}, casos);
        const revogadas = await pedir(adm, '/admin/usuarios/2/sessoes/revogar',
            { alvo: 'todas', confirmar: true, justificativa: 'SUPORTE_A_CONTA' });
        assert.ok(revogadas.quantidade >= 1);
        await pedir(recente, '/auth/sessao', undefined, 401);
        assert.equal(await db.sessaoConta.count({where:{usuarioId:2, encerradaEm:null, expiraEm:{gt:new Date()}}}),0);
        console.log('OK auditoria de consulta protegida e revogação administrativa em grupo');
        console.log('OK retenção · comprovante e identidade têm prazos distintos');
    } finally { console.info = info; }
};
