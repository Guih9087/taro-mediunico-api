'use strict';
process.env.DATABASE_MODE = 'memory'; process.env.NODE_ENV = 'test';
const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { criarPrismaMesaFake } = require('./fixtures/mesa-astral-prisma-fake.cjs');
const { criarServicoPersistente } = require('../src/services/mesa-astral/servico-persistente');
const { criarOutbox, sanearSnapshot } = require('../src/services/mesa-astral/outbox');
const { selecionarCatalogo } = require('../src/services/mesa-astral/catalogos');
function fixture() {
    const f = criarPrismaMesaFake();
    const autenticar = async token => {
        const identidades = { cliente: { id: 1, tipo: 'CLIENTE' }, prof: { id: 2, tipo: 'TAROLOGO' },
            terceiro: { id: 3, tipo: 'CLIENTE' }, outroProf: { id: 4, tipo: 'TAROLOGO' }, admin: { id: 5, tipo: 'ADMIN' } };
        if (!identidades[token]) throw new Error('Token inválido (autenticação SIMULADA)'); return identidades[token];
    };
    const ctx = token => ({ token, salaAutorizada: id => id === 7 });
    const montar = extra => criarServicoPersistente({ prisma: f.prisma, autenticar, ...extra });
    let servico = montar(), mesa;
    const abrir = async () => { mesa = (await servico.obter(ctx('prof'), 7)).mesa; return mesa; };
    const comando = (acao, extra = {}) => ({ idConsulta: 7, instancia: mesa.instancia, revisao: mesa.revisao,
        operacaoId: randomUUID(), acao, ...extra });
    const agir = async (acao, extra) => { const r = await servico.comandar(ctx('prof'), comando(acao, extra)); mesa = r.mesa; return r; };
    const distribuir = async () => { await abrir(); await agir('selecionar', { sistema: 'petit-lenormand', metodo: 'linha-tres', edicao: 'svg-inicial' }); await agir('embaralhar'); await agir('distribuir'); };
    return { f, ctx, montar, abrir, agir, comando, distribuir, get servico() { return servico; }, get mesa() { return mesa; }, reiniciar() { servico = montar(); } };
}
test('Persistência simulada: recuperação após reinício não depende do mapa, do TTL ou do catálogo atual', async () => {
    const x = fixture(); await x.distribuir(); await x.agir('revelar', { posicao: 1 });
    const antes = x.mesa, banco = x.f.ler();
    assert.equal(banco.cartaTiragemAstral.length, 36);
    assert.equal(new Set(banco.cartaTiragemAstral.map(c => c.cartaId)).size, 36);
    assert.equal(new Set(banco.posicaoMesaAstral.map(p => p.cartaId)).size, 3);
    const reiniciado = x.montar({ catalogoAtual() { throw new Error('Edição retirada do catálogo corrente'); } });
    assert.deepEqual((await reiniciado.obter(x.ctx('cliente'), 7)).mesa, antes);
    assert.equal(antes.expiraEm, null); assert.equal(antes.edicao, 'svg-inicial');
    assert.ok(antes.cartas[1].carta.nome);
    for (const i of [0, 2]) assert.equal(antes.cartas[i].carta, undefined);
    assert.equal('ordem' in antes, false);
});
test('Comandos repetidos, colisão de UUID, revisão antiga e perda de resposta após commit', async () => {
    const x = fixture(); await x.distribuir();
    const cmd = x.comando('revelar', { posicao: 0 });
    x.f.controle.perderResposta = true;
    await assert.rejects(x.servico.comandar(x.ctx('prof'), cmd), /Resposta perdida/);
    x.reiniciar();
    const repetida = await x.servico.comandar(x.ctx('prof'), cmd);
    assert.equal(repetida.alterou, false); assert.equal(repetida.mesa.revisao, 4);
    assert.equal(x.f.ler().operacaoMesaAstral.length, 4);
    await assert.rejects(x.servico.comandar(x.ctx('prof'), { ...cmd, posicao: 1 }), { codigo: 'OPERACAO_REUTILIZADA' });
    await assert.rejects(x.servico.comandar(x.ctx('prof'), { ...cmd, operacaoId: randomUUID() }), { codigo: 'REVISAO_DESATUALIZADA' });
});
test('Concorrência simulada: revisões disputadas e UUID idêntico em dois adaptadores', async () => {
    const x = fixture(); await x.distribuir(); const outro = x.montar();
    const a = x.comando('revelar', { posicao: 0 }), b = x.comando('revelar', { posicao: 1 });
    const resultados = await Promise.allSettled([x.servico.comandar(x.ctx('prof'), a), outro.comandar(x.ctx('prof'), b)]);
    assert.equal(resultados.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(resultados.find(r => r.status === 'rejected').reason.codigo, 'REVISAO_DESATUALIZADA');
    const repeticoes = await Promise.all([x.servico.comandar(x.ctx('prof'), a), outro.comandar(x.ctx('prof'), a)]);
    assert.ok(repeticoes.every(r => !r.alterou));
    assert.equal(x.f.ler().posicaoMesaAstral.filter(p => p.revelada).length, 1);
});
test('Rollback em cada fronteira mantém sorteio, posições, revisão e outbox atômicos', async () => {
    for (const [acao, extra, ponto] of [
        ['embaralhar', {}, 'tiragemAstral.create'], ['embaralhar', {}, 'cartaTiragemAstral.createMany'],
        ['distribuir', {}, 'posicaoMesaAstral.createMany'], ['revelar', { posicao: 0 }, 'posicaoMesaAstral.update'],
        ['encerrar', {}, 'tiragemAstral.update'], ['revelar', { posicao: 0 }, 'mesaAstral.updateMany'],
        ['revelar', { posicao: 0 }, 'operacaoMesaAstral.create']
    ]) {
        const x = fixture(); await x.abrir(); await x.agir('selecionar', { sistema: 'petit-lenormand', metodo: 'linha-tres' });
        if (acao !== 'embaralhar') await x.agir('embaralhar');
        if (['revelar', 'encerrar'].includes(acao)) await x.agir('distribuir');
        const antes = x.f.ler(); x.f.controle.falharEm = ponto;
        await assert.rejects(x.agir(acao, extra), /Falha privada/); assert.deepEqual(x.f.ler(), antes, ponto);
    }
});
test('Deadlock P2034 reexecuta apenas transações revertidas, sem duplicar operação ou cartas', async () => {
    const x = fixture(); await x.abrir(); x.f.controle.p2034 = 2;
    await x.agir('selecionar', { sistema: 'petit-lenormand', metodo: 'linha-tres' });
    await x.agir('embaralhar'); assert.equal(x.f.ler().operacaoMesaAstral.length, 2);
    assert.equal(x.f.ler().cartaTiragemAstral.length, 36);
});
test('Cliente, terceiros, outro tarólogo, admin, conta revogada e socket fora da sala são recusados', async () => {
    const x = fixture(); await x.distribuir(); const antes = x.f.ler();
    for (const token of ['cliente', 'terceiro', 'outroProf', 'admin', 'invalido']) {
        await assert.rejects(x.servico.comandar(x.ctx(token), x.comando('revelar', { posicao: 0 })));
        if (token !== 'cliente') {
            await assert.rejects(x.servico.obter(x.ctx(token), 7));
            await assert.rejects(x.servico.historico(x.ctx(token), 7));
        }
    }
    await assert.rejects(x.servico.comandar({ token: 'prof', salaAutorizada: () => false }, x.comando('revelar', { posicao: 0 })));
    assert.deepEqual(x.f.ler(), antes);
    x.f.adulterar(s => { s.usuario[1].ativo = false; });
    await assert.rejects(x.servico.obter(x.ctx('prof'), 7));
    await assert.rejects(x.servico.comandar(x.ctx('prof'), x.comando('revelar', { posicao: 0 })));
});
test('Histórico imutável mantém edição, metadados, ordem privada e somente cartas já reveladas', async () => {
    const x = fixture(); await x.distribuir(); await x.agir('revelar', { posicao: 1 });
    const carta = x.mesa.cartas[1].carta; await x.agir('encerrar'); const id = x.mesa.tiragemId;
    await x.agir('selecionar', { sistema: 'petit-lenormand', metodo: 'linha-tres' }); await x.agir('embaralhar');
    const h = await x.servico.historico(x.ctx('cliente'), 7);
    const anterior = h.tiragens.find(t => t.id === id);
    assert.equal(anterior.somenteLeitura, true); assert.deepEqual(anterior.cartas[1].carta, carta);
    assert.equal(anterior.cartas[0].carta, undefined); assert.equal(anterior.cartas[2].carta, undefined);
    assert.equal(x.f.ler().cartaTiragemAstral.length, 72);
    const pagina = await x.servico.historico(x.ctx('cliente'), 7, { limite: 1 });
    const segunda = await x.servico.historico(x.ctx('cliente'), 7, { cursor: pagina.proximoCursor, limite: 1 });
    assert.notEqual(pagina.tiragens[0].id, segunda.tiragens[0].id);
    await assert.rejects(x.servico.historico(x.ctx('cliente'), 7, { limite: 51 }));
});
test('Isolamento de sistemas/métodos/edições e snapshot histórico após substituição da arte', async () => {
    const x = fixture(); await x.distribuir(); await x.agir('revelar', { posicao: 0 }); await x.agir('encerrar');
    for (const extra of [{ sistema: 'tarot', metodo: 'linha-tres' }, { sistema: 'petit-lenormand', metodo: 'cruz-celta' },
        { sistema: 'petit-lenormand', metodo: 'linha-tres', edicao: 'inexistente' }]) await assert.rejects(x.agir('selecionar', extra));
    const antigo = (await x.servico.historico(x.ctx('cliente'), 7)).tiragens[0];
    const outraEdicao = x.montar({ catalogoAtual(id) { const c = selecionarCatalogo(id); c.edicao = 'arte-futura'; c.versaoArtes = '2'; c.cartas.forEach(k => { k.imagem = '/img/baralhos/arte-futura/carta.svg'; }); return c; } });
    await outraEdicao.comandar(x.ctx('prof'), x.comando('selecionar', { sistema: 'petit-lenormand', metodo: 'linha-tres', edicao: 'arte-futura' }));
    const historia = (await outraEdicao.historico(x.ctx('cliente'), 7)).tiragens[0];
    assert.deepEqual(historia, antigo);
});
test('Consulta encerrada e liquidação pendente bloqueiam comandos; histórico permanece somente leitura', async () => {
    for (const status of ['FINALIZADO', 'CANCELADO', 'PENDENTE_PROTEGIDA']) {
        const x = fixture(); await x.distribuir(); await x.agir('revelar', { posicao: 1 });
        x.f.adulterar(s => { if (status === 'PENDENTE_PROTEGIDA') { s.atendimentoConsulta[0].estado = 'ENCERRADO'; s.atendimentoConsulta[0].estadoLiquidacao = 'PENDENTE'; }
            else s.consulta[0].status = status; });
        const antes = x.f.ler(); await assert.rejects(x.agir('revelar', { posicao: 0 }), { codigo: 'CONSULTA_INATIVA' });
        const r = await x.servico.obter(x.ctx('cliente'), 7); assert.equal(r.mesa.somenteLeitura, true);
        const h = await x.servico.historico(x.ctx('cliente'), 7); assert.equal(h.tiragens[0].cartas.filter(c => c.carta).length, 1);
        assert.deepEqual(x.f.ler(), antes);
    }
});
test('Hook de encerramento: mesma transação, sem revelação extra, idempotente e sem escrita financeira', async () => {
    const x = fixture(); await x.distribuir(); await x.agir('revelar', { posicao: 1 });
    const fechar = tx => x.servico.registrarEncerramentoEmTransacao(tx, 7);
    await assert.rejects(x.f.prisma.$transaction(fechar, { isolationLevel: 'Serializable' }));
    x.f.adulterar(s => { s.atendimentoConsulta[0].estado = 'ENCERRADO'; });
    x.f.controle.escritas = [];
    await x.f.prisma.$transaction(fechar, { isolationLevel: 'Serializable' });
    assert.equal(x.f.ler().tiragemAstral[0].abertaParaConsulta, null);
    assert.equal((await x.servico.obter(x.ctx('cliente'), 7)).mesa.fase, 'ENCERRADA');
    const h = await x.servico.historico(x.ctx('cliente'), 7); assert.equal(h.tiragens[0].cartas.filter(c => c.carta).length, 1);
    const antes = x.f.ler(); await x.f.prisma.$transaction(fechar, { isolationLevel: 'Serializable' }); assert.deepEqual(x.f.ler(), antes);
    assert.ok(x.f.controle.escritas.every(e => /^(mesaAstral|tiragemAstral|operacaoMesaAstral)\./.test(e)));
});
test('Outbox: publicação após commit, falha de entrega, duplicação após falha de marcação e ordem entre workers', async () => {
    const x = fixture(); await x.distribuir(); const eventos = [];
    const publicar = async (sala, evento, dados) => { assert.equal(sala, 'consulta_7'); assert.equal(evento, 'mesa_atualizada'); eventos.push(dados); };
    await assert.rejects(criarOutbox({ prisma: x.f.prisma, publicar: async () => { throw new Error('Rede'); } }).processar());
    assert.equal(x.f.ler().operacaoMesaAstral.filter(e => e.publicadoEm).length, 0);
    const a = criarOutbox({ prisma: x.f.prisma, publicar }), b = criarOutbox({ prisma: x.f.prisma, publicar });
    x.f.controle.falharEm = 'operacaoMesaAstral.updateMany'; await assert.rejects(a.processar());
    await Promise.all([a.processar(), b.processar()]);
    assert.deepEqual(eventos.map(e => e.revisao), [1, 1, 2, 3]);
    assert.equal(eventos[0].eventoId, eventos[1].eventoId);
    assert.ok(eventos.every(e => !('ordem' in e) && e.cartas.every(c => !c.carta)));
    assert.equal(x.f.ler().operacaoMesaAstral.filter(e => e.publicadoEm).length, 3);
});
test('Outbox nunca publica mutações que sofreram rollback nem deixa passar identidade oculta', async () => {
    const x = fixture(); await x.distribuir(); const banco = x.f.ler();
    x.f.controle.falharEm = 'operacaoMesaAstral.create'; await assert.rejects(x.agir('revelar', { posicao: 0 }));
    assert.deepEqual(x.f.ler(), banco);
    const ultimo = banco.operacaoMesaAstral.at(-1).publico;
    assert.throws(() => sanearSnapshot({ ...ultimo, cartas: [{ ...ultimo.cartas[0], carta: { id: 'segredo' } }] }));
    assert.equal('ordem' in sanearSnapshot({ ...ultimo, ordem: ['segredo'] }), false);
});
test('Serviço não toca carteira, estornos, tempo faturável ou transições de consulta', async () => {
    const x = fixture(), antes = x.f.ler(); await x.distribuir(); await x.agir('revelar', { posicao: 0 }); await x.agir('encerrar');
    const depois = x.f.ler(); for (const nome of ['consulta', 'usuario', 'atendimentoConsulta', 'movimentoCarteira']) assert.deepEqual(depois[nome], antes[nome]);
    assert.ok(x.f.controle.escritas.every(e => /^(mesaAstral|tiragemAstral|cartaTiragemAstral|posicaoMesaAstral|operacaoMesaAstral)\./.test(e)));
});
test('Falha no hook reverte a transação chamadora inteira; nenhum encerramento parcial é confirmado', async () => {
    const x = fixture(); await x.distribuir(); const antes = x.f.ler();
    x.f.controle.falharEm = 'operacaoMesaAstral.create';
    await assert.rejects(x.f.prisma.$transaction(async tx => {
        // Representa o chamador protegido, SOMENTE na fixture simulada.
        await tx.atendimentoConsulta.update({ where: { idConsulta: 7 }, data: { estado: 'ENCERRADO' } });
        await x.servico.registrarEncerramentoEmTransacao(tx, 7);
    }, { isolationLevel: 'Serializable' }));
    assert.deepEqual(x.f.ler(), antes);
});
test('Corrupção de cartas ou de catálogo persistido falha fechada, sem expor o snapshot', async () => {
    for (const [corromper, historicoCorrompido] of [[s => { s.cartaTiragemAstral[1].cartaId = s.cartaTiragemAstral[0].cartaId; }, true],
        [s => { s.posicaoMesaAstral[0].cartaId = 'outro-sistema-1'; }, true],
        [s => { s.tiragemAstral[0].edicaoId = 'outra-edicao'; }, true],
        [s => { s.mesaAstral[0].catalogo.cartas[0].imagem = 'https://externo.test/carta.svg'; }, false]]) {
        const x = fixture(); await x.distribuir(); x.f.adulterar(corromper);
        await assert.rejects(x.servico.obter(x.ctx('cliente'), 7), { codigo: 'ESTADO_INVALIDO' });
        if (historicoCorrompido) await assert.rejects(x.servico.historico(x.ctx('cliente'), 7), { codigo: 'ESTADO_INVALIDO' });
        else assert.equal((await x.servico.historico(x.ctx('cliente'), 7)).tiragens.length, 1, 'Snapshot histórico independe do cabeçalho corrente');
    }
});
