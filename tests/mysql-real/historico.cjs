'use strict';
// Somente no banco descartável criado por cadastro.cjs --historico.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { documentos, hash } = require('../../src/services/cadastro/termos');
const { expurgar, politica } = require('../../src/services/cadastro/retencao');

module.exports = async function testar({ base: origem, db, a, b, tc, admin, adm, outroAdm, saldo, historico, conta,
    pedir, consultar, salvar, enviar, anexar, amostra, dados, confirmar, codigo, email, aceite, textos, alterarTextos }) {
    const meu = '/cadastro/meu', fila = '/cadastro/revisoes', ficha = fila + '/' + a.id;
    const ler = (revisao, token = adm) => pedir(token, ficha + (revisao ? '?revisao=' + revisao : ''));
    const decidir = (revisao, estado, status = 200, extra = {}) => pedir(adm, ficha + '/decisao', { revisao, estado, ...extra }, status);
    const arquivo = (tipo, rev) => ficha + '/arquivos/' + tipo + '?revisao=' + rev;
    const perfil = '/tarologos/' + a.id;
    const protocolo = async () => {
        const revisao = (await consultar()).revisao;
        const enviarUmaVez = () => pedir(a.token, meu + '/enviar', { revisao }, 0);
        assert.deepEqual((await Promise.all([enviarUmaVez(), enviarUmaVez()])).sort(), [200, 409]);
        assert.equal(await enviarUmaVez(), 409);
        return (await consultar()).revisao;
    };
    const base = { ...dados, experiencia: '5 anos', baralhos: 'Tarot de Marselha, Cigano', especialidade: 'Amor, Trabalho',
        valorMinuto: 2.75, valorConsulta: 55 };
    await salvar(a, base);
    await pedir(adm, ficha, undefined, 403);
    const rascunhos = (await pedir(adm, fila + '?estado=RASCUNHO')).dados;
    assert.ok(rascunhos.some(r => r.usuarioId === a.id && !r.nomeProfissional && !r.revisao));
    const r1 = await protocolo();
    const primeira = await ler();
    assert.equal(primeira.revisao, r1);
    assert.equal(primeira.versaoTermos, textos.termos.versao);
    assert.equal(primeira.versaoAviso, textos.aviso.versao);
    assert.equal(primeira.comprovanteId, (await consultar()).comprovantes[0].id);
    assert.ok(primeira.assinaturaValida && primeira.assinadoEm && primeira.enviadoEm);
    assert.doesNotMatch(JSON.stringify(primeira), /@|codigo|desafio|token|conteudo|sha256|emailVerificado/i);
    const itens = ['experiencia','especialidade','baralhos','valorMinuto','valorConsulta','documento','foto'];
    const motivo = 'Conferir os sete itens';
    await decidir(r1, 'CORRECAO', 422, { itens: [...itens,'senha'], motivo });
    await decidir(r1, 'CORRECAO', 200, { itens, motivo });
    const antes = await ler();
    assert.equal(antes.estado, 'CORRECAO');
    const aba = (await consultar()).revisao;
    const salvarAba = experiencia => pedir(a.token, meu, { revisao: aba, experiencia }, 0, 'PUT');
    assert.deepEqual((await Promise.all([salvarAba('6 anos'),salvarAba('7 anos')])).sort(), [200,409]);
    await pedir(a.token,meu,{revisao:(await consultar()).revisao,baralhos:'Outro'},422,'PUT');
    const semMetodo = { ...dados.oferta, metodos:[] };
    await salvar(a, { oferta:semMetodo, experiencia: '6 anos', valorMinuto: 4, valorConsulta: 60, especialidade: 'Nova', baralhos: 'Outro' });
    for (const tipo of ['documento','foto']) await anexar(a, tipo, amostra(tipo, 2));
    assert.equal((await consultar()).corrigido, true);
    await salvar(a, { ...base, experiencia: ' 5   anos ', especialidade: 'trabalho ; Amor', baralhos: 'cigano; Marselha' });
    for (const tipo of ['documento','foto']) await anexar(a, tipo, amostra(tipo, 1));
    const revertido = await consultar();
    assert.equal(revertido.corrigido, false);
    assert.deepEqual(revertido.pendencias.sort(), [...itens].sort());
    assert.match((await enviar(a,422)).mensagem, /experiência.*especialidades.*baralhos.*tarifa.*referência.*documento.*foto/);
    console.log('OK 06, 08 · reversão de sete itens, duas abas, equivalência e mensagem');
    await salvar(a, { nomeProfissional: 'RascunhoSecreto', experiencia: '6 anos', apresentacao: 'Texto reservado',
        especialidade: 'Fase privada', baralhos: 'Cigano', oferta:semMetodo, valorMinuto: 3.25, valorConsulta: 60 });
    await anexar(a, 'documento', amostra('documento',2));
    assert.deepEqual((await consultar()).pendencias,['foto']);
    await enviar(a,422);
    await anexar(a, 'foto', amostra('foto',2));
    assert.deepEqual(await ler(), antes);
    assert.equal((await pedir(adm,fila+'?estado=CORRECAO')).dados[0].nomeProfissional, base.nomeProfissional);
    for (const rota of ['/admin/tarologos','/admin/tarologos/paginados']) {
        const lista = await pedir(adm, rota);
        const t = (lista.dados || lista).find(t => t.id === a.id);
        assert.ok(t && !t.especialidade && !t.nome && !t.valorMinuto);
    }
    assert.equal((await pedir(adm,'/admin/tarologos/paginados?busca=RascunhoSecreto')).total,0);
    assert.equal((await fetch(origem + perfil + '/foto')).status,404);
    for (const tipo of ['documento','foto']) await pedir(adm, arquivo(tipo,r1), undefined,409);
    console.log('OK 04 · ficha, filas, busca, anexos e foto sem rascunho');
    const r2 = await protocolo();
    const segunda = await ler();
    assert.equal(segunda.revisao, r2);
    assert.equal(segunda.nomeProfissional,'RascunhoSecreto');
    assert.equal(segunda.experiencia,'6 anos');
    assert.equal(segunda.valorMinuto,3.25);
    assert.deepEqual((await ler(r1)).indisponiveis.sort(), ['documento','foto']);
    await pedir(adm, arquivo('documento',r1), undefined,409);
    assert.deepEqual(await pedir(adm, arquivo('documento',r2)), amostra('documento',2));
    await decidir(r1,'APROVADO',409);
    await decidir(r1,'RECUSADO',409,{motivo:'Aba antiga'});
    await decidir(r2,'CORRECAO',200,{ item:'valorMinuto', motivo:'Reveja a tarifa' });
    await salvar(a, { ...base, experiencia: '6 anos', baralhos: 'Cigano', oferta:semMetodo });
    await enviar(a);
    const r3 = (await consultar()).revisao;
    assert.ok(r3 > r2 && r2 > r1);
    await decidir(r3,'APROVADO',409);
    for (const t of ['foto','documento','selfie']) {
        const rota = arquivo(t,r3);
        for (const token of [null, a.token, b.token, tc, outroAdm]) await pedir(token,rota,undefined,token ? 403 : 401);
        assert.deepEqual(await pedir(adm,rota),amostra(t,t === 'selfie' ? 1 : 2));
    }
    assert.deepEqual((await Promise.all([decidir(r3,'APROVADO',0), decidir(r3,'APROVADO',0)])).sort(),[200,409]);
    const aprovada = await ler();
    assert.equal(aprovada.revisao,r3);
    assert.deepEqual(aprovada.historico.map(h => [h.revisao,h.decisao,h.revisorId]), [
        [r1,'CORRECAO',admin.id],[r2,'CORRECAO',admin.id],[r3,'APROVADO',admin.id]]);
    const [h1,h2] = aprovada.historico;
    assert.deepEqual(h1.itens,itens);
    assert.equal(h1.motivo,motivo);
    assert.equal(h1.revisaoReenvio,r2);
    assert.equal(h1.resultado,'CORRECAO');
    assert.equal(h2.resultado,'APROVADO');
    assert.equal(h2.revisaoReenvio,r3);
    assert.ok(h2.reenviadoEm && h1.decididoEm && h1.reenviadoEm);
    const orientacoes = (await consultar()).historico;
    assert.equal(orientacoes[1].motivo,'Reveja a tarifa');
    assert.ok(orientacoes.every(h => !('revisorId' in h)));
    console.log('OK 05, 07, 09–11, 14 · reenvios, orientações, leituras privadas, decisões concorrentes');
    const novos = { valorMinuto:5, valorConsulta:100, especialidade:'Carreira' };
    await pedir(a.token,perfil,novos,200,'PUT');
    for (const publico of [await pedir(null,perfil),(await pedir(null,'/tarologos')).find(p => p.id === a.id)]) {
        for (const [k,v] of Object.entries(novos)) assert.equal(publico[k],v);
        assert.doesNotMatch(JSON.stringify(publico),/assinatura|comprovante|documento|selfie|motivo|@/i);
    }
    assert.equal(aprovada.valorMinuto,2.75);
    assert.equal((await consultar()).valorMinuto,2.75);
    assert.equal(aprovada.valorConsulta,55);
    assert.equal(aprovada.especialidade,base.especialidade);
    assert.equal(aprovada.baralhos,'Cigano');
    assert.equal((await ler(r1)).baralhos,base.baralhos);
    await pedir(a.token,perfil,{baralhos:'Outro'},400,'PUT');
    await pedir(a.token,perfil,{bio:'Outra'},403,'PUT');
    assert.deepEqual(await ler(),aprovada);
    const versoes = await db.envioProfissional.findMany({ where:{usuarioId:a.id},orderBy:{revisao:'asc'} });
    assert.equal(versoes.length,3);
    for (const tipo of ['documento','foto']) assert.deepEqual(versoes.map(v=>v.arquivos[tipo]),[1,2,2].map(n=>hash(amostra(tipo,n))));
    assert.deepEqual(await pedir(null,perfil+'/foto'),amostra('foto',2));
    alterarTextos(documentos(politica({ CADASTRO_APROVADO_IDENTIDADE_DIAS:'9' })));
    const antiga = await ler();
    assert.equal(antiga.assinaturaValida,false);
    assert.equal(antiga.versaoAviso,primeira.versaoAviso);
    assert.equal(antiga.comprovanteId,primeira.comprovanteId);
    alterarTextos(textos);
    assert.deepEqual(await pedir(tc,'/clientes/saldo'),saldo);
    assert.deepEqual(await pedir(tc,'/consultas/minhas'),historico);
    assert.deepEqual(await db.usuario.findUnique({where:{id:a.id}}),conta);
    console.log('OK 01–03, 12, 13, 17 · R$ 2,75 → 5,00, especialidades, baralhos, arquivos, termos, conta');
    for (let i=0; i<2; i++) {
        const resposta = execFileSync(process.execPath,[__filename],{input:JSON.stringify({adm,ficha}),timeout:15000});
        assert.deepEqual(JSON.parse(resposta),aprovada);
    }
    console.log('OK 18 · ficha idêntica em processos HTTP independentes');
    const legado = await pedir(adm,fila+'/1');
    assert.ok(legado.legado && legado.semFicha && !('valorMinuto' in legado));
    assert.equal((await pedir(null,'/tarologos/1')).nome,'Antiga');
    // Simular uma submissão anterior ao versionamento, já assinada e bloqueada.
    await salvar(b,dados);
    await confirmar(b,await codigo(b,email));
    await confirmar(b,await codigo(b,aceite()));
    for (const tipo of ['documento','selfie']) await anexar(b,tipo,amostra(tipo,1));
    const where = { usuarioId:b.id };
    await db.cadastroProfissional.update({where,data:{estado:'ENVIADO',revisao:9}});
    const url = fila+'/'+b.id;
    const pendente = await pedir(adm,url);
    assert.ok(pendente.legado && !pendente.enviadoEm && pendente.revisao === 9);
    assert.equal(await db.envioProfissional.count({where}),0);
    await pedir(adm,url+'/decisao',{revisao:9,estado:'CORRECAO',item:'experiencia',motivo:'Detalhe'});
    await salvar(b,{experiencia:'Detalhe novo'});
    assert.equal((await pedir(adm,url)).experiencia,dados.experiencia);
    await enviar(b);
    const novo = await pedir(adm,url);
    assert.ok(!novo.legado && novo.historico[0].legado);
    await pedir(adm,url+'/decisao',{revisao:novo.revisao,estado:'RECUSADO',motivo:'Simulação'});
    assert.equal((await pedir(adm,url)).historico[0].resultado,'RECUSADO');
    await expurgar(db,politica(),new Date(Date.now()+8*86400000));
    const expurgada = await ler();
    assert.deepEqual(expurgada.indisponiveis.sort(),['documento','selfie']);
    assert.ok(!expurgada.nomeCompleto && !expurgada.historico[0].motivo);
    assert.equal(expurgada.revisao,r3);
    assert.equal(expurgada.valorMinuto,2.75);
    assert.deepEqual(await pedir(null,perfil+'/foto'),amostra('foto',2));
    await expurgar(db,politica(),new Date(Date.now()+91*86400000));
    const semComprovante = await ler();
    assert.equal(semComprovante.assinaturaValida,false);
    assert.equal(semComprovante.comprovanteDisponivel,false);
    assert.equal(semComprovante.assinadoEm,primeira.assinadoEm);
    assert.equal(semComprovante.historico[0].revisaoReenvio,r2);
    assert.equal(semComprovante.versaoAviso,primeira.versaoAviso);
    assert.deepEqual((await consultar()).comprovantes,[]);
    console.log('OK 16 · legado aprovado e pendente, recusa e retenção');
};

// Nova instância de Express e Prisma, sem compartilhar cache de módulos ou objetos.
async function reabrir() {
    const { adm, ficha } = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
    const url = new URL(process.env.DATABASE_URL);
    assert.match(url.searchParams.get('socket'), /\/taro-cadastro-[^/]+\/mysql\.sock$/);
    const db = new (require('@prisma/client').PrismaClient)({datasources:{db:{url:url.href}}});
    const cliente = require.resolve('../../src/db/client');
    require.cache[cliente] = { id:cliente,filename:cliente,loaded:true,exports:{usandoMySQL:true,prisma:db} };
    const app = require('express')();
    app.use('/cadastro',require('../../src/routes/cadastro.routes').montar(db));
    const server = await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
    try {
        const r = await fetch('http://127.0.0.1:'+server.address().port+ficha,{headers:{Authorization:'Bearer '+adm}});
        assert.equal(r.status,200);
        process.stdout.write(await r.text());
    } finally { server.close(); await db.$disconnect(); }
}
if (require.main === module) reabrir().catch(() => { process.exitCode = 1; });
