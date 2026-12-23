'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {validarDump,validarPermissoes,executar}=require('../scripts/backup-atendimento-dev');
test('Backup E2: permissões globais enumeradas e ALL PRIVILEGES têm a mesma validação, sem conceder direitos',()=>{
    const lista='SELECT, SHOW VIEW, TRIGGER, EVENT, CREATE, INSERT, ALTER, INDEX, REFERENCES';
    for(const texto of ['ALL PRIVILEGES',lista])assert.equal(validarPermissoes([`GRANT ${texto} ON *.* TO \`root\`@\`localhost\``]).aprovado,true);
});
test('Backup E2: grants de outro escopo ou incompletos e revogação parcial continuam bloqueados',()=>{
    const insuficiente=validarPermissoes(['GRANT SELECT, CREATE ON *.* TO `root`@`localhost`']);
    assert.equal(insuficiente.aprovado,false);assert.ok(insuficiente.ausentes.includes('TRIGGER'));
    assert.equal(validarPermissoes(['GRANT ALL PRIVILEGES ON `outro`.* TO `root`@`localhost`']).aprovado,false);
    assert.equal(validarPermissoes(['GRANT ALL PRIVILEGES ON *.* TO `root`@`localhost`','REVOKE SELECT ON `taromediunico_dev`.* FROM `root`@`localhost`']).aprovado,false);
    assert.equal(JSON.stringify(insuficiente).includes('GRANT '),false);
});
const nomes=['Usuario','PerfilTarologo','Consulta','Mensagem','MovimentoCarteira','Avaliacao','OperacaoIdempotente','_prisma_migrations'];
const base=()=>nomes.map(n=>'CREATE TABLE `'+n+'` (`id` INT);').join('\n');
test('Backup E2: dump limitado a oito tabelas, dados como literais e SETs de sessão',()=>{
    const r=validarDump(base()+"/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;INSERT INTO `Usuario` VALUES ('USE mysql; DEFINER; DROP DATABASE');");
    assert.equal(r.tabelas,8);assert.equal(r.inserts,1);
});
for(const extra of ['USE taromediunico_dev;','DROP TABLE `Usuario`;','CREATE DATABASE outro;','/*!40101 USE mysql */;',
    'CREATE DEFINER=`root`@`localhost` PROCEDURE p() SELECT 1;','INSERT INTO `Usuario` SELECT * FROM outro.usuario;',
    'ALTER TABLE `Usuario` ADD COLUMN erro INT;','SET GLOBAL sql_mode="";','SET @erro=1;',
    'CREATE TABLE `intrusa` (`id` INT);','CREATE TABLE `x` (`id` INT REFERENCES taromediunico_dev.usuario(id));',
    'INSERT INTO `taromediunico_dev`.`Usuario` VALUES (1);','SOURCE outro.sql;'])test('Backup E2 recusa comando fora do escopo: '+extra.split(' ')[0],()=>assert.throws(()=>validarDump(base()+extra)));
test('Backup E2: tabela faltante/duplicada e string não terminada são recusadas',()=>{
    assert.throws(()=>validarDump(base().replace('CREATE TABLE `Usuario` (`id` INT);','')));
    assert.throws(()=>validarDump(base()+'CREATE TABLE `Usuario` (`id` INT);'));
    assert.throws(()=>validarDump(base()+"INSERT INTO `Usuario` VALUES ('aberto);"));
});
test('Backup E2: entrada inválida recusa antes de qualquer conexão',async()=>assert.equal((await executar({senha:'FICTICIA'})).resultado,'BLOQUEADO'));
