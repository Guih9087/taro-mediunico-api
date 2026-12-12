# Etapa 2.6.4-A2 — complementacao do preflight somente leitura

Parecer atual: **BLOQUEADO**. Nenhuma nova conexao MySQL foi feita nesta etapa.
HEAD de referencia: `d2ecab2ad09f70376aecc5771b3901fba109df6e`, branch `main`.

## Implementacao isolada

- `scripts/preflight-mysql.js`: reutiliza `criarUrl` e `validarMigracao`, fixa a conta
  `taro_migrate`, os dois bancos autorizados e a porta TCP 3307 em 127.0.0.1.
  Importa o Prisma Client 6.19.3 somente depois de validar os destinos.
  Nao executa o Prisma CLI. Os mecanismos anteriores permanecem intactos.
- `scripts/Preflight-MySQL.ps1`: exige Windows PowerShell 5.1 Desktop com entrada
  e saida de console nao redirecionadas; usa `Read-Host -AsSecureString`.
  Envia JSON ao Node exclusivamente pelo stdin anonimo do processo filho.
  A lista de variaveis herdadas contem somente variaveis de sistema necessarias.
  Nao carrega nem altera `.env`, nao gera arquivos com credenciais, nao recebe
  senhas por argumento e nao exibe erros nativos.
- `tests/preflight-mysql.test.js`: mocks isolados; nenhuma consulta a banco real.

Os BSTRs e buffers de envio sao limpos; o SecureString e descartado. Strings
gerenciadas e URLs existem apenas em memoria, podendo permanecer ate a coleta
de lixo. Nao se promete apagar imediatamente todas as copias gerenciadas.
O iniciador emite somente o relatorio selecionado e erros genericos.

## Consultas previstas, ainda nao executadas no servidor nesta etapa

Identidade antes/depois: VERSION, version_comment, porta, bind_address,
CURRENT_USER, USER, DATABASE, CURRENT_ROLE, mandatory_roles e partial_revokes.
Qualquer divergencia interrompe o procedimento e a conexao e encerrada.

SHOW GRANTS da propria conta: exige as mesmas concessoes restritas previstas
no verificador anterior, sem roles ou privilegios globais extras. No principal,
SELECT/INSERT/UPDATE/DELETE permitem o uso futuro do historico Prisma; CREATE,
ALTER, DROP, INDEX e REFERENCES cobrem o DDL previsto. Essa avaliacao por grants
nao substitui testes de aplicacao. O conjunto esperado no shadow e mais restrito.
Qualquer concessao divergente bloqueia; nenhuma concessao e modificada.

SHOW GLOBAL VARIABLES e SHOW SESSION VARIABLES usam listas literais, separando
os escopos. Incluem engine, sql_mode, fusos, charset/collation do servidor,
isolamento, autocommit, foreign_key_checks, unique_checks,
lower_case_table_names e bind_address, conforme o escopo disponivel.
Configuracoes essenciais ausentes sao marcadas como faltantes. Ausencia da
variavel check_constraint_checks nao comprova CHECKs desabilitados: ela nao e
uma variavel de controle documentada para MySQL 8.4. CHECKs reais continuam
dependendo da aplicacao e da verificacao individual de enforcement.

Inventario fixo em information_schema: schemas, tabelas/views com engines,
triggers, procedures/functions e events. Nenhuma definicao SQL ou conteudo de
tabela da aplicacao e lido. Se o historico existir no principal, somente nome
da migration, datas de inicio/fim/rollback e quantidade de passos sao lidos;
logs e checksums nao sao consultados. Objetos encontrados bloqueiam e impedem
abrir a conexao seguinte. A ausencia de historico nao prova que nunca houve
migrations posteriormente removidas.

## Limite de visibilidade

Os grants provisionados nao incluem EVENT nem privilegios que garantam enxergar
todas as rotinas de outros definers. Portanto, mesmo que o inventario devolva
zero linhas, rotinas e eventos continuam **NAO VERIFICADOS**, e o parecer
permanece BLOQUEADO. Nao foram ampliados grants para contornar essa limitacao.
Triggers exigem TRIGGER para inventario direto; se todas as tabelas dos dois
bancos forem comprovadamente ausentes, sua ausencia pode ser deduzida.

Referencias oficiais:
- https://dev.mysql.com/doc/refman/8.4/en/information-schema-routines-table.html
- https://dev.mysql.com/doc/refman/8.4/en/events-privileges.html
- https://dev.mysql.com/doc/refman/8.4/en/information-schema-triggers-table.html
- https://dev.mysql.com/doc/refman/8.4/en/server-system-variables.html

## Execucao protegida pendente

A automacao desta sessao tem stdin e stdout redirecionados. O teste real do
iniciador nesse ambiente recusou a execucao antes do prompt e da autenticacao.
Nao foi aberta janela alternativa nem tentada autenticacao por outro canal.
Nao envie a senha pelo chat ou pelo historico do terminal.

Em um console local interativo Windows PowerShell, na raiz do projeto:

```powershell
powershell.exe -NoProfile -File .\scripts\Preflight-MySQL.ps1
```

Somente digitar a senha existente no prompt oculto. O comando nao aplica
migration, nao cria objetos e nao configura contas. O codigo de saida zero
indica que a inspecao terminou; o parecer BLOQUEADO e separado e nao autoriza
migration. O inventario nao e um snapshot transacional de metadados: para uma
aplicacao futura, sera necessario repetir a verificacao sem outros executores
de DDL concorrentes.

## Evidencias atuais e testes

As evidencias reais disponiveis continuam sendo as da etapa 2.6.4-A: API
taro_dev no MySQL 8.4.13 local, principal existente, utf8mb4_unicode_ci,
nenhuma tabela/view visivel e grants esperados da API. Nao foram atualizadas
nesta etapa. Identidade taro_migrate, shadow, grants de migracao e novas
configuracoes reais permanecem **NAO VERIFICADOS**.

Validacoes offline executadas nesta etapa:
- Suite integral: 84 testes aprovados (59 anteriores e 25 novos), zero falhas,
  ignorados ou cancelados.
- `npm run check` aprovado.
- Sintaxe dos dois arquivos JavaScript novos aprovada.
- Parser PowerShell: zero erros.
- Iniciador com console redirecionado: recusa esperada, codigo 1, antes de
  autenticacao; nenhuma credencial fornecida.
- `git diff --check` aprovado.

Sem alteracoes de schema, migration, lock, guardiao, dependencias, `.env`,
credenciais ou servicos. Nenhuma migration, seed, DDL/DML de escrita, commit
ou push executado. Os unicos arquivos novos sao os quatro desta etapa.

## Pendencias preservadas

CHECKs reais; rollback e concorrencia MySQL; idempotencia sob concorrencia;
harness de seguranca parcialmente equivalente; corridas de administracao,
desativacao, avaliacoes e chat; tres alertas altos da cadeia deepmerge-ts.
O proximo passo e obter o relatorio da inspecao protegida e resolver a evidencia
de visibilidade sem ampliar privilegios ou executar escrita nesta autorizacao.
Aplicar a primeira migration continua exigindo outra autorizacao explicita.
