# Etapa 3.3.1.1-C — plano operacional MySQL, sem execução

Estado: preparação disponível para revisão; **execução bloqueada até autorização
e provisionamento do ambiente descartável**. HEAD de partida d93a797. Nenhuma
conexão MySQL, migration, criação/remoção de banco, geração de Client ou alteração
financeira foi executada. Não foram alterados schema, migrations ou adaptadores.

## Revisão e bloqueios concretos

- Migration `20261113000000_atendimento_tempo_v1`: quatro tabelas, 48 colunas,
  quinze índices incluindo PKs, sete FKs RESTRICT, dezesseis CHECKs manuais.
  Compatibilidade estática com os onze modelos do candidato e as sete tabelas
  existentes; sem nova incompatibilidade de DDL identificada nesta inspeção.
- CHECKs locais não garantem relações entre linhas, monotonicidade ou imutabilidade.
  Continuam necessários lock/CAS, validação do débito e transação da liquidação.
- `validarMigracao` fixa `127.0.0.1:3307`, conta taro_migrate, principal dev e shadow
  distintos; `validarApi` fixa taro_dev/dev. A serialização canônica recusa URL
  alternativa, socket/parâmetros, outro host/porta/conta/banco. O executor também
  verifica identidade e privilégios antes de deploy e sanitiza erros.
- **Esse guardião não aceita um terceiro banco.** Não trocar URLs de dev/shadow,
  não reaproveitar o shadow e não executar Prisma direto para contorná-lo.
- O Client ativo tem sete modelos; não atende aos adaptadores novos. O preparo
  gera um Client separado em TEMP a partir do candidato, preservando o atual.
- O executor antigo Testar-MySQL lê `.env` do dev e a limpeza antiga conhece sete
  tabelas. Não serve para esta execução descartável de onze modelos.
- O deploy protegido do descartável e seu provisionamento ainda precisam de revisão
  e autorização específicas. Não existe comando de aplicação liberado para esse
  destino nesta entrega. O lançador Deploy-Inicial não deve ser reutilizado.

## Ambiente proposto e permissões

Usar **taromediunico_tempo_validacao**, vazio, dedicado a esta validação, no MySQL
local `127.0.0.1:3307`. Não é taromediunico_dev nem taromediunico_shadow. Não é
necessário mudar serviço/porta. MySQL **8.4.13**, a versão fixada nos guardiões;
outra revisão 8.4 requer revisão explícita, não relaxamento automático da proteção.

DBA autorizado deve criar banco e contas novas, sem ampliar contas existentes:

- `taro_tempo_migrate@127.0.0.1`: SELECT, INSERT, UPDATE, CREATE, ALTER, INDEX,
  REFERENCES somente neste banco; provisionamento do banco fica com o DBA.
- `taro_tempo_teste@127.0.0.1`: somente SELECT, INSERT, UPDATE, DELETE neste banco.
  Sem privilégios globais, roles ou acesso a dev/shadow. Senhas novas privadas,
  nunca no código, chat, argumentos, logs ou `.env`.
- Charset utf8mb4/collation utf8mb4_unicode_ci. Aplicar inicial e nova migration,
  sem seed, por uma entrada de deploy de teste revisada, com whitelist EXATA de
  banco/conta e das duas migrations/checksums. Não alterar a regra normal do dev.
- Antes dos testes: somente as onze tabelas de aplicação e `_prisma_migrations`,
  histórico das duas migrations concluído/checksum igual ao checkout, dados vazios.
  Qualquer resto anterior bloqueia; não limpar automaticamente dados desconhecidos.

Nenhum desses passos foi realizado. Criar banco/contas e executar DDL exige nova
autorização explícita. A ausência do deploy de teste aprovado é o bloqueio operacional.

## Comandos exatos preparados — somente depois da autorização e pré-condições

Na raiz do projeto, em PowerShell interativo:

```powershell
$taskClient = node .\scripts\atendimento-mysql-isolado.js --preparar-client | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Client isolado nao preparado.' }
powershell.exe -NoProfile -File .\scripts\Testar-Atendimento-MySQL.ps1 -Executar -Cliente $taskClient.cliente
```

O primeiro comando usa o executor/guardião existente, ambiente fictício e rede
Node bloqueada, somente para generate offline em TEMP. Não escreve o Client ativo.
O segundo exige confirmação digitada do banco e senha oculta da conta exclusiva
de testes. Entrada é enviada ao processo por stdin, sem `.env` ou senha em argv.

O novo executor tem uma política exclusivamente de TESTE: destino fixo, conta DML
exclusiva, identidade/grants conferidos antes de qualquer escrita, Client isolado
com onze modelos e recusa de ambiente com URLs/debug herdados. Não executa DDL,
não provisiona bancos/contas e não altera o guardião de deploy existente.

Preflight real preparado: histórico/checksums, tabelas/engines, trinta CHECKs
ENFORCED totais, dezenove FKs totais, colunas/tipos/defaults/collations, quinze
índices e sete relacionamentos novos. Identificadores de metadados toleram a
representação em minúsculas do Windows; valores, hashes e URLs não são normalizados.

## Testes reais preparados e aprovação

`tests/mysql-real/atendimento.cjs` prepara oito grupos:

1. Integral: 3000 centavos cobrados; nenhum estorno de valor zero.
2. Três minutos: 900 cobrados, 2100 estornados; replay imutável e saldo correto.
3. Cancelamento/ausência: devolução integral, estados e histórico preservados.
4. Rejeições reais por CHECKs (tempo, resultado, presença, intervalo, evento), FK
   e unique. DML inválido sempre dentro de transação revertida, mesmo se o teste falhar.
5. Exceções injetadas após saldo/movimento/evento: rollback MySQL real e recuperação
   do mesmo intento pendente. Nenhum crédito parcial confirmado.
6. Resposta perdida injetada depois do commit real: confirmação sem novo crédito.
7. Nova geração do adaptador: recupera checkpoint, revoga presença e não cobra offline.
8. Duas instâncias Prisma/conexões independentes disputam finalização/liquidação:
   um resultado, um estorno, nenhum débito adicional.

Datas/relógio controlados apenas para fixtures próprias. Cada usuário tem prefixo
`e331c-<UUID>` e email sintético. Um usuário sintético inativo, com email fixo e
nome da execução, funciona como marcador de exclusão por unique; não tem saldo
nem login utilizável e só seu criador pode limpá-lo. Crédito inicial e movimento são criados juntos
para usuários novos; agendamento usa o serviço existente. Limpeza por emails/IDs
do manifesto, valida vínculos, apaga em ordem de FKs e conserva dados desconhecidos.
Sem DELETE irrestrito, TRUNCATE, DROP ou desativação de FKs. Limpeza falha bloqueia
nova execução até inventário/revisão; não repetir automaticamente.

Aprovar só com oito grupos aprovados, nenhum bloqueio/falha, estrutura exata,
carteira/ledger coerentes e nenhum dado sintético remanescente. Exceções/perda de
resposta são injetadas sobre SQL real; recriação do adaptador **não comprova crash
físico de Node ou interrupção real de rede**. Esses testes de falha física e o ciclo
do worker continuam pendentes e devem ser exigidos antes da ativação financeira.

## Aplicação posterior no dev — outra autorização

1. Aprovar resultados descartáveis, SQL/checksums e política de consultas legadas;
   sem backfill de tempos por mensagens/atualizadoEm. Revisar o lançador protegido
   da segunda migration e impedir gravações da aplicação durante a janela.
2. Backup completo com conta aprovada e permissões de tabelas/metadados, em local
   privado, sem sobrescrever arquivo existente. Exemplo parametrizado para o binário
   local encontrado (não executado):

```powershell
$taskContaBackup = Read-Host 'Conta de backup aprovada'
$taskArquivoBackup = Read-Host 'Caminho absoluto privado para arquivo novo de backup'
if (-not [IO.Path]::IsPathRooted($taskArquivoBackup) -or (Test-Path -LiteralPath $taskArquivoBackup)) { throw 'Destino de backup recusado.' }
& 'C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqldump.exe' --protocol=TCP --host=127.0.0.1 --port=3307 "--user=$taskContaBackup" --password --single-transaction --routines --events --triggers --hex-blob --set-gtid-purged=OFF --no-tablespaces "--result-file=$taskArquivoBackup" taromediunico_dev
if ($LASTEXITCODE -ne 0) { throw 'Backup falhou; nao aplicar migration.' }
Get-FileHash -Algorithm SHA256 -LiteralPath $taskArquivoBackup
```

3. Comprovar integridade/restauração do backup em destino separado autorizado, não
   no banco de testes financeiros que precisa permanecer vazio/sintético. A conta
   e suas permissões de backup ainda não foram verificadas.
4. Promover schema candidato e gerar Client em mudança autorizada coordenada:
   `npm run db:validate:offline`, `npm run db:generate:offline`. Revisar o ajuste dos
   testes que ainda exigem Client ativo com sete modelos. Manter integração inativa.
5. Aplicar somente `npm run db:deploy` pelo guardião em contexto temporário seguro
   da conta migradora dev. Sem senha em `.env`/argv, sem Deploy-Inicial, seed ou reset.
6. Validar leitura do histórico/checksum, estrutura nova e preservação das tabelas
   anteriores. DDL MySQL não é rollback transacional integral: em falha parcial,
   interromper, inventariar e definir recuperação; sem repetir ou executar DROP.
7. Após validação autorizada no dev, ligar futuramente todas as entradas em conjunto
   (agendamento/status/sockets/revogações/worker/frontend). Não ativar nesta etapa.

## O que foi executado nesta preparação

Cinco testes novos das proteções locais passaram, com identidades/grants simulados,
sem MySQL. Sintaxe JS/CJS e análise sintática PowerShell aprovadas; lançador não
executado. Os 266 testes anteriores não foram repetidos. Geração isolada, oito
grupos reais, provisionamento, backup e deploy **não executados**.

Arquivos preparados: este plano, `scripts/atendimento-mysql-isolado.js`,
`scripts/Testar-Atendimento-MySQL.ps1`, `tests/mysql-real/atendimento.cjs` e
`tests/atendimento-mysql-preparacao.test.js`. Sem stage/commit. Preservados os riscos
anteriores e três alertas altos deepmerge-ts. Aguarda-se autorização para qualquer
operação de escrita MySQL, incluindo provisionamento do descartável.

## Complemento: execução agora autorizada, entrada administrativa protegida

O pedido posterior autorizou criar exclusivamente o descartável e duas contas
novas, aplicar as duas migrations e executar/limpar os oito grupos, preservando
o banco. O texto acima registra a primeira preparação; este complemento prepara
a execução autorizada, ainda sem afirmar resultados MySQL.

- `scripts/prisma-atendimento-isolado.js`: guardião adicional somente para deploy
  das duas migrations versionadas e sem alterações locais. Whitelist exata de
  endpoint, banco e taro_tempo_migrate; schema/migrations copiados byte a byte em
  TEMP, sem carregar `.env`. A configuração shadow é removida somente da cópia
  usada por migrate deploy. Guardiões normais permanecem intactos.
- `scripts/executar-atendimento-isolado.js`: preflight administrativo de leitura,
  conflito de banco/contas e permissões, provisionamento fechado, deploy único,
  estrutura/testes e comparação de metadados/histórico de dev/shadow antes/depois.
  Em falha, inventário parcial e parada; nunca DROP, reparo ou retry de DDL.
- `scripts/Executar-Atendimento-Isolado.ps1`: console interativo com confirmação
  exata do endpoint e senha administrativa oculta. Credenciais só por stdin/heap,
  contas novas com senhas aleatórias fortes não retidas. Nenhuma alteração de
  conta preexistente. O teste usa conta DML; o administrador não executa a suíte.
- `tests/atendimento-provisionamento.test.js`: testes simulados adicionais do
  guardião restrito e preflight sem escrita.

Entrada única, após o commit de preparação e em terminal protegido:

```powershell
powershell.exe -NoProfile -File .\scripts\Executar-Atendimento-Isolado.ps1 -Executar
```

Antes de qualquer escrita, o preflight exige versão 8.4.13, TCP local/3307, log
geral desligado, banco ausente, nenhuma conta planejada preexistente, permissões
administrativas suficientes e artefatos versionados preservados. Qualquer
divergência interrompe; não modifica configuração para contorná-la.

O relatório JSON sanitizado vai para TEMP, sem passwords/URLs. As duas contas e o
banco permanecem depois; as senhas geradas não são salvas e acesso futuro exige
gestão explícita pelo administrador. Evidência de preservação dos bancos existentes
combina comandos/grants restritos com comparação de metadados/histórico, sem uma
auditoria integral do conteúdo das tabelas de usuários.

Validação de preparação: oito testes de guardas locais aprovados e sintaxe
JS/PowerShell aprovada; não representam execução MySQL. O relatório posterior
deve registrar o preflight e resultados reais ou o bloqueio de autenticação.

Correção local posterior: o Windows forneceu TEMP em formato longo e abreviado
(`GUILHE~1`). A validação do relatório agora compara diretórios canônicos, ainda
restritos ao TEMP real, com teste de regressão. O console recebeu título único,
campos numerados e diagnóstico sanitizado da etapa local. Nove testes de guardas
passaram; um teste de transporte com console/worker sintéticos também passou,
sem importar driver ou conectar ao MySQL. As primeiras entradas não geraram
relatório nem chegaram ao preflight/autenticação; não demonstram senha incorreta.
A execução real continua dependente da entrada administrativa na janela protegida.
