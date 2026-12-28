'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {criarLimpezaFake}=require('./fixtures/limpeza-dev-fake.cjs');
const {limparProprios}=require('../scripts/mysql-integration-safety');
test('Limpeza simulada das onze tabelas respeita FKs, apaga somente dados próprios e admite repetição vazia',async()=>{
    const f=criarLimpezaFake();const preexistente=f.ler().usuario.at(-1);
    assert.equal(await limparProprios(f.db,f.emails,f.prefixo),2);
    assert.deepEqual(f.ler().usuario,[preexistente]);assert.ok(Object.entries(f.ler()).filter(([n])=>n!=='usuario').every(([,r])=>!r.length));
    assert.deepEqual(f.controle.deletes,['eventoAtendimento','presencaAtendimento','intervaloAtendimento','mensagem','avaliacao','operacaoIdempotente','atendimentoConsulta','movimentoCarteira','consulta','perfilTarologo','usuario']);
    assert.equal(await limparProprios(f.db,f.emails,f.prefixo),0);
});
for(const [nome,alterar]of [
    ['conta',f=>{f.controle.identidade.conta='root@localhost';}],['banco',f=>{f.controle.identidade.banco='taromediunico_shadow';}],
    ['porta',f=>{f.controle.identidade.porta=3306;}],['administrador',f=>f.alterar(e=>{e.usuario[0].tipo='ADMIN';})],
    ['consulta externa',f=>f.alterar(e=>{e.consulta[0].idTarologo=99;})],['emissor externo',f=>f.alterar(e=>{e.mensagem[0].idEmissor=99;})],
    ['avaliação externa',f=>f.alterar(e=>{e.avaliacao[0].idCliente=99;})],['movimento externo',f=>f.alterar(e=>{e.movimentoCarteira[0].idUsuario=99;})],
    ['idempotência externa',f=>f.alterar(e=>{e.operacaoIdempotente[0].idConsulta=99;})],['estorno externo',f=>f.alterar(e=>{e.atendimentoConsulta[0].idMovimentoEstorno=99;})],
    ['presença externa',f=>f.alterar(e=>{e.presencaAtendimento[0].idUsuario=99;})],['ator externo',f=>f.alterar(e=>{e.eventoAtendimento[0].idAtor=99;})],
    ['evento forjado',f=>f.alterar(e=>{e.eventoAtendimento[0].chaveEvento='f'.repeat(64);})],['schema parcial',f=>{f.controle.quantidade=2;}]
])test('Limpeza simulada recusa '+nome+' antes de qualquer DELETE',async()=>{
    const f=criarLimpezaFake();alterar(f);const antes=f.ler();await assert.rejects(limparProprios(f.db,f.emails,f.prefixo));
    assert.deepEqual(f.controle.deletes,[]);assert.deepEqual(f.ler(),antes);
});
for(const parcial of [false,true])test('Limpeza simulada reverte todas as exclusões após '+(parcial?'count divergente':'falha injetada'),async()=>{
    const f=criarLimpezaFake(),antes=f.ler();f.controle[parcial?'countDivergente':'falharEm']='movimentoCarteira';
    await assert.rejects(limparProprios(f.db,f.emails,f.prefixo));assert.deepEqual(f.ler(),antes);
});

test('Limpeza sintética preserva sessões externas e recusa auditoria administrativa', async () => {
    const f = criarLimpezaFake();
    f.alterar(e => {
        e.sessaoConta = [{id:'a', usuarioId:1}, {id:'b', usuarioId:99}];
        e.eventoSeguranca = [{id:1, usuarioId:2, administradorId:99}];
    });
    await assert.rejects(limparProprios(f.db,f.emails,f.prefixo), /SEGURANCA_EXTERNA_RECUSADA/);
    assert.deepEqual(f.controle.deletes, []);
    f.alterar(e => { e.eventoSeguranca[0].administradorId = null; });
    assert.equal(await limparProprios(f.db,f.emails,f.prefixo), 2);
    assert.deepEqual(f.ler().sessaoConta, [{id:'b', usuarioId:99}]);
    assert.deepEqual(f.ler().eventoSeguranca, []);
});
