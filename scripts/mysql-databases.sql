-- TaroMediunico: proposta de provisionamento LOCAL para revisão.
-- Este arquivo NÃO foi executado. Destino exclusivo: MySQL84 em 127.0.0.1:3307.
-- Não usar --force, --verbose ou --tee. Não executar por SOURCE interativo.
-- Não reutilizar bancos/usuários existentes nem executar em MariaDB/XAMPP.
-- DDL não oferece rollback conjunto: em erro, parar e inspecionar; não apagar dados.

-- 1. PRÉ-VERIFICAÇÃO SOMENTE LEITURA, em uma futura etapa autorizada.
-- Abrir o mysql.exe oficial com --protocol=TCP --host=127.0.0.1 --port=3307
-- --user=root --password (sem valor após --password, para prompt mascarado).
-- Executar somente os SELECTs desta seção. Não selecionar authentication_string.
SELECT VERSION() AS versao,
       @@GLOBAL.port AS porta,
       @@GLOBAL.bind_address AS endereco_de_escuta,
       @@GLOBAL.partial_revokes AS partial_revokes;

SELECT SCHEMA_NAME
FROM information_schema.SCHEMATA
WHERE SCHEMA_NAME IN ('taromediunico_dev', 'taromediunico_shadow');

-- Conferir TODAS as origens para os nomes propostos, não somente o loopback.
SELECT User, Host, plugin, account_locked
FROM mysql.user
WHERE User IN ('taro_dev', 'taro_migrate')
ORDER BY User, Host;

-- PARAR se o servidor não for MySQL 8.4 local na porta 3307, se qualquer banco
-- ou usuário acima existir, ou se partial_revokes estiver ON.
-- Os GRANTs abaixo pressupõem partial_revokes=OFF: \_ representa sublinhado
-- literal. Se ON, revisar o modelo para nomes literais sem escapes; não alterar
-- a configuração global para adaptar o servidor a este arquivo.

-- 2. BLOQUEIO INTENCIONAL: a execução integral em lote deve parar aqui.
-- Remover este bloqueio SOMENTE numa futura execução expressamente autorizada,
-- após a pré-verificação. Nunca remover no arquivo versionado para inserir senhas.
SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'MODELO BLOQUEADO: revisar pre-condicoes e autorizar o provisionamento.';

-- 3. MODELO DE CRIAÇÃO, ainda não autorizado para execução.
-- As duas senhas abaixo são marcadores públicos; não devem ser usados como senha.
-- Não substituir marcadores neste arquivo, no Git ou em comandos do terminal.
-- No futuro aplicador revisado, coletar senhas distintas com
-- Read-Host -AsSecureString e renderizar o SQL somente em memória, com escaping
-- adequado ao sql_mode do servidor. Não imprimir o SQL já preenchido.
-- Não digitar CREATE USER com senhas em consoles com eco ou histórico.
-- Na aplicação em lote, planejar opções administrativas temporárias com ACL
-- exclusiva, criadas somente após autorização, e SQL via entrada padrão.
-- Remover o arquivo temporário em finally. Não usar MYSQL_PWD, senha em argumentos
-- ou --password interativo junto de SQL redirecionado: o prompt pode consumir
-- a entrada SQL. O prompt acima é somente para a pré-verificação interativa.

CREATE DATABASE `taromediunico_dev`
    CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE `taromediunico_shadow`
    CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER 'taro_dev'@'127.0.0.1'
    IDENTIFIED WITH caching_sha2_password BY '__TARO_API_PASSWORD_LOCAL__';
CREATE USER 'taro_migrate'@'127.0.0.1'
    IDENTIFIED WITH caching_sha2_password BY '__TARO_MIGRATE_PASSWORD_LOCAL__';

-- API: leitura, inclusão e atualização. Sem DELETE, DDL ou acesso ao shadow.
-- O código MySQL atual desativa contas com UPDATE, preservando o histórico.
GRANT SELECT, INSERT, UPDATE
    ON `taromediunico\_dev`.* TO 'taro_dev'@'127.0.0.1';

-- Migrações: dados e estrutura somente no banco principal.
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES
    ON `taromediunico\_dev`.* TO 'taro_migrate'@'127.0.0.1';

-- Shadow previamente criado: privilégios de estrutura exigidos pelo Migrate.
-- Se uma futura migration incluir DML no shadow, revisar privilégios antes dela.
GRANT CREATE, ALTER, DROP, INDEX, REFERENCES
    ON `taromediunico\_shadow`.* TO 'taro_migrate'@'127.0.0.1';

-- Sem ALL PRIVILEGES, GRANT OPTION, privilégios globais ou host remoto.
-- A credencial taro_migrate fica reservada aos processos de migração.
-- A API deve usar taro_dev em DATABASE_URL.
-- Ao migrar futuramente, DATABASE_URL e SHADOW_DATABASE_URL devem usar
-- taro_migrate, apontando respectivamente para principal e shadow distintos.

-- 4. CONFERÊNCIA FUTURA, apenas depois do provisionamento autorizado.
SHOW GRANTS FOR 'taro_dev'@'127.0.0.1';
SHOW GRANTS FOR 'taro_migrate'@'127.0.0.1';
