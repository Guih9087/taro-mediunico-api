'use strict';
process.env.DATABASE_MODE='memory';process.env.NODE_ENV='test';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {criarUrl,validarMigracao}=require('../src/db/destinos');
const {BANCO,CONFIRMACAO}=require('../scripts/atendimento-mysql-isolado');
const {MIGRADOR,validarContexto}=require('../scripts/prisma-atendimento-isolado');
const {preflight,validarPedido,ENDPOINT}=require('../scripts/executar-atendimento-isolado');
test('Guardião isolado só aceita confirmação, TCP e banco/conta de migration exatos',()=>{
    const c={host:'127.0.0.1',porta:3307,banco:BANCO,confirmacao:CONFIRMACAO,url:criarUrl(MIGRADOR,BANCO,'FICTICIA')};
    assert.equal(validarContexto(c).database,BANCO);
    for(const extra of [{host:'localhost'},{porta:3306},{banco:'taromediunico_dev'},{confirmacao:'x'},{shadow:'qualquer'},
        {url:criarUrl('taro_migrate','taromediunico_dev','FICTICIA')}])assert.throws(()=>validarContexto({...c,...extra}));
    assert.throws(()=>validarMigracao({DATABASE_URL:c.url})); // guardião normal não foi ampliado.
});
function adminFake({banco=false,conta=false,privilegio=true,porta=3307}={}){
    let n=0;return {$queryRaw:async()=>{n++;if(n===1)return[{versao:'8.4.13',porta,host:'127.0.0.1',conta:'root@localhost',papeis:'',revogacoes:0,logGeral:0}];
        if(n===2)return[{g:privilegio?'GRANT ALL PRIVILEGES ON *.* TO `root`@`localhost` WITH GRANT OPTION':'GRANT USAGE ON *.* TO `root`@`localhost`'}];
        if(n===3)return banco?[{SCHEMA_NAME:BANCO}]:[];if(n===4)return conta?[{User:MIGRADOR,Host:'127.0.0.1'}]:[];throw new Error('consulta inesperada');},
        $executeRawUnsafe(){throw new Error('Preflight não pode escrever');}};
}
test('Preflight administrativo simulado usa só leitura e exige ausência do banco e de ambas as contas',async()=>{
    assert.equal((await preflight(adminFake(),'root')).permissoesVerificadas,true);
    for(const cfg of [{banco:true},{conta:true},{privilegio:false},{porta:3306}])await assert.rejects(preflight(adminFake(cfg),'root'));
});
test('Entrada protegida rejeita alteração do endpoint e argumentos extras sem conectar',()=>{
    assert.throws(()=>validarPedido({endpoint:ENDPOINT,senhaAdministrador:'ficticia'}));
    assert.throws(()=>validarPedido({endpoint:'127.0.0.1:3307/taromediunico_dev',administrador:'root',senhaAdministrador:'ficticia',confirmacao:CONFIRMACAO,relatorio:'x'}));
});
test('Entrada protegida aceita o caminho TEMP canônico do Windows e preserva a restrição de diretório',()=>{
    const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
    const e={administrador:'root',senhaAdministrador:'FICTICIA',endpoint:ENDPOINT,confirmacao:CONFIRMACAO,
        relatorio:path.join(fs.realpathSync.native(os.tmpdir()),'taro-atendimento-execucao-11111111-1111-4111-8111-111111111111.json')};
    assert.doesNotThrow(()=>validarPedido(e));
    assert.throws(()=>validarPedido({...e,relatorio:path.join(process.cwd(),path.basename(e.relatorio))}),/RELATORIO/);
});
test('Erros anteriores à autenticação distinguem nome com host e senha vazia sem expor valores',()=>{
    const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
    const e={administrador:'root',senhaAdministrador:'FICTICIA',endpoint:ENDPOINT,confirmacao:CONFIRMACAO,
        relatorio:path.join(fs.realpathSync(os.tmpdir()),'taro-atendimento-execucao-11111111-1111-4111-8111-111111111111.json')};
    assert.throws(()=>validarPedido({...e,administrador:'root@localhost'}),/NOME_ADMIN_INVALIDO/);
    assert.throws(()=>validarPedido({...e,senhaAdministrador:''}),/SENHA_ADMIN_NAO_PREENCHIDA/);
});
