# Etapa 3.3.1.1-E1 — Preparação operacional da ativação

Base: `3c12897aa140fb713c9c627dfae488fdd4ed8ef8`.
Os quatro bloqueios foram tratados em código e testes offline. A proteção
financeira continua inativa no dev. Nenhum comando desta entrega conectou ao
MySQL, aplicou migration, modificou dados, executou backup/restauração ou alterou
credenciais, portas ou serviços. Schema ativo/candidato e migrations preservados.

## 1. Bootstrap real e exclusividade

`runtime.js`, `bootstrap.js` e `preflight.js` agora oferecem o caminho real,
separado da instalação de fixtures. O runtime real utiliza o Prisma Client
obtido por `src/db/client.js`, que mantém a validação do destino antes de criar o
client. Não recebe adaptador simulado por configuração ou endpoint.

Por padrão, ausência de `ATENDIMENTO_PROTEGIDO` ou valor `false` conserva o modo
atual. Configuração parcial/inválida falha antes de importar o client. Uma futura
ativação exige, em ambiente temporário autorizado:

```text
DATABASE_MODE=mysql
ATENDIMENTO_PROTEGIDO=true
ATENDIMENTO_CONFIRMACAO=ATIVAR_TEMPO_V1_EM_TAROMEDIUNICO_DEV
ATENDIMENTO_INICIO_POLITICA=<marco UTC fixo no formato YYYY-MM-DDTHH:mm:ss.sssZ>
```

Esses valores NÃO foram configurados nesta entrega. O marco deve permanecer
estável nos reinícios, não ser recalculado a cada inicialização. Produção,
destino diferente e marco futuro/inválido são recusados. A configuração é
capturada antes de carregar os módulos: alterá-la depois não desarma a barreira.

O bootstrap exige Prisma 6.19.3, schema ativo igual ao candidato aprovado,
onze delegates/modelos e correspondência de campos, tipos, listas e nulabilidade.
No banco, confere conta `taro_dev`, endpoint local/3307, MySQL 8.4.13, histórico
completo/checksums, tabelas, estrutura antiga, metadados das quatro tabelas novas,
índices, FKs, CHECKs presentes/ENFORCED, política, estados de consultas,
ausência de legados ativos e reservas PROCESSANDO.

O verificador de colunas/índices/FKs das quatro tabelas foi extraído sem mudar
suas regras do harness aprovado para `src/db/estrutura-atendimento.js`. Tanto o
harness isolado quanto o novo preflight o reutilizam. A verificação de CHECKs
não se baseia em Prisma validate; consulta os metadados MySQL. Não substitui a
validação real já feita na Etapa C nem os testes integrados posteriores.

`exclusividade.js` mantém `GET_LOCK` em uma sessão dedicada, fixada por uma
transação interativa ReadCommitted. Essa sessão não lê/escreve tabelas e não é
o pool financeiro. API protegida, API MySQL inativa e deploy preparado cooperam
com o mesmo nome `taromediunico_dev:atendimento:TEMPO_V1`; outra instância é
recusada imediatamente. A API inativa também participa para não continuar
escrevendo durante deploy/ativação de outra instância desta versão.

Heartbeat verifica a sessão a cada 5s. Transações protegidas verificam o dono
depois do lock da Consulta; o registro de política também exige exclusividade
na transação do agendamento. Perda de sessão bloqueia operações e encerra a
aplicação, sem fallback financeiro. O client dedicado é desconectado mesmo se
RELEASE_LOCK não puder executar. Não há renovação/reconexão silenciosa do dono.

Essa sessão tem timeout máximo de 2.147.483.647 ms (aproximadamente 24,8 dias);
planejar reinício controlado antes disso. Esta entrega não modifica timeouts do
servidor. A semântica real do lease/timeout ainda requer teste MySQL autorizado.

Referência: [locks de sessão no MySQL 8.4](https://dev.mysql.com/doc/refman/8.4/en/locking-functions.html).
O lock é cooperativo: versões antigas ou scripts que não participam dele ainda
devem ser interrompidos operacionalmente antes da mudança.

## 2. Barreira e recuperação obrigatória

`inicializarAplicacao()` precisa concluir antes de `listen`. HTTP e Socket.IO
também recusam acesso quando um consumidor abre o listener antecipadamente,
inclusive no modo MySQL inativo. Fixtures só dispensam a barreira em
`NODE_ENV=test` + `DATABASE_MODE=memory`; isso não é caminho de ativação real.

O coordenador recupera todos os lotes de 50, com cursor crescente. Continua a
inspeção sobre falhas para contabilizar todas as pendências do ciclo. Qualquer
falha crítica ou liquidação ainda PENDENTE recusa a inicialização. O worker de
1s só é instalado após recuperação bem-sucedida; chamadas simultâneas compartilham
a mesma promessa. Não há retry automático de inicialização falha.

Mantida a recuperação do motor: geração nova invalida presenças antigas, fecha
intervalos no cursor confirmado e não cobra o período offline. Liquidação usa
o adaptador já existente e seu ledger/idempotência; nada é recalculado a partir
de mensagens ou timestamps de atualização. Legados finalizados não recebem motor
ou estorno retroativo; legados ativos impedem a ativação.

Falhas do processamento periódico também bloqueiam e encerram a aplicação. O
processo principal informa falha com código de saída 1; recuperação bloqueada
preserva diagnóstico agregado de processados/pendentes, sem dados pessoais ou
erros nativos. Fechamento externo do HTTP também libera worker, sessão exclusiva,
sockets e banco. No modo inativo, atendimento protegido persistido impede retorno
ao financeiro antigo. O runner dev passou a aguardar a inicialização e usar o
encerramento completo da aplicação.

## 3. Segurança e limpeza integrada

`mysql-integration-safety.js` atende às sete tabelas atuais e às onze futuras.
Valida conta `taro_migrate`, banco dev, host, porta e versão dentro da transação.
Exige emails exatos da execução com UUID, cuja ausência deve ser verificada
antes da criação pelo runner; nome marcador e papel dos usuários também são
conferidos. Nunca descobre dados para apagar por LIKE/prefixo.

Antes de qualquer DELETE, inventaria vínculos e recusa participantes, emissores,
avaliações, movimentos, operações idempotentes, presenças, atores ou estornos
externos. Confere chaves dos eventos de atendimento. Estrutura parcial ou client
sem os quatro modelos, quando as tabelas existem, bloqueia a limpeza.

Ordem: eventos, presenças, intervalos, mensagens, avaliações, idempotência,
atendimentos, movimentos, consultas, perfis e usuários. Cada exclusão usa PKs
exatas capturadas e escopo parental; atendimentos saem antes do movimento de
estorno referenciado. Count divergente ou falha aborta a transação Serializable
inteira. Não há TRUNCATE, reset, exclusão de banco ou DELETE genérico.

O runner deve registrar somente as raízes sintéticas que ele próprio criou e
interromper os writers desses registros antes da limpeza. Se uma relação externa
for detectada, conservar os registros e relatar o bloqueio. Não ampliar permissões
da API para limpar testes.

## 4. Deploy específico, preparado e NÃO EXECUTADO

Futura entrada, somente depois de autorização explícita, API/escritores parados
e backup privado/restauração verificados:

```powershell
powershell.exe -NoProfile -File .\scripts\Deploy-Atendimento-Dev.ps1 -Executar
```

O console exige destino exato `127.0.0.1:3307/taromediunico_dev`, confirmação
`APLICAR_ATENDIMENTO_TEMPO_V1_NO_DEV` e senha oculta da conta **taro_migrate**,
não taro_dev/root. Credencial apenas por stdin/memória; sem URL/senha em argv,
arquivo, relatório ou `.env`. O console não foi aberto nesta entrega.

`deploy-atendimento-dev.js` verifica branch main, artefatos versionados e sem
mudanças, lista exata das duas migrations, hashes aprovados, versão Prisma e
script db:deploy sem hooks. Histórico deve conter somente a inicial concluída,
estrutura de sete tabelas compatível e nenhum legado ativo/reserva pendente.
Migration já aplicada ou DDL parcial é motivo de recusa, sem tentar novamente.

O executor adquire a exclusividade, verifica permissões/identidade pelo guardião,
reconfere artefatos e executa UMA vez `npm run db:deploy` pelo executor protegido
existente. O guardião normal preserva suas checagens de leitura do shadow;
migrate deploy não escreve nele. Não se usa o executor do descartável, migrate
dev, db push, reset ou seed.

Depois, somente leituras de inventário, histórico e estrutura esperada. Falha,
timeout ou divergência retorna resultado sanitizado, sem DROP, reparo, resolve
ou segunda tentativa. Resultado não confirmado exige inventário humano, incluindo
eventuais processos filhos ainda ativos em caso de interrupção do console; nunca
repetir com base apenas em timeout ou mensagem de erro.

O deploy não promove schema, não gera Client, não cria contas e não liga a
proteção. CLI valida o histórico SQL independentemente do Client atual de sete
modelos. Falha parcial de DDL não pode ser tratada como rollback integral MySQL.

## Validação executada

- `npm run test:offline`: **347 aprovados**, zero falhas, cancelados, ignorados
  ou exclusões. Inclui configuração válida/inválida, Client/schema incompatíveis,
  migration ausente, checksum/estrutura/estado divergente, barreira, geração,
  lease simulado, limpeza das onze tabelas e deploy simulado único.
- Barreira simulada com **123 atendimentos em três lotes**, falhas em lotes
  diferentes, promessa compartilhada e worker não iniciado após falha.
- HTTP/Socket.IO reais sobre persistência simulada: acesso fechado antes da
  barreira e encerramento após recusa do Client, sem conectar MySQL; mantida a
  cobertura anterior de autenticação, sala, presença e finanças.
- Limpeza simulada com FKs e dados preexistentes: ordem, isolamento, rejeição de
  vínculos externos e rollback completo após falha/count divergente.
- `node tests/browser/atendimento-protegido.cjs`: **cinco grupos aprovados** no
  Edge headless, desktop/mobile emulado; nenhum erro JS/console ou violação CSP.
  Persistência fake; capturas somente no TEMP.
- `npm run check`, sintaxe dos arquivos JS/CJS alterados, parser PowerShell e
  verificações de diff aprovados.

Nenhum teste real MySQL foi executado; os oito grupos reais aprovados antes não
foram repetidos. Lease, novo bootstrap e limpeza reais permanecem NÃO VERIFICADOS
no MySQL até autorização específica. Não confundir a fila/fake com concorrência
real do banco.

## Pendências para ativação

1. Nova autorização para backup/restauração, aplicação no dev e posterior ativação;
   verificar o inventário novamente com todos os escritores interrompidos.
2. Executar/verificar backup privado e ensaio de restauração em destino autorizado.
3. Aplicar somente a migration pendente pelo lançador acima e validar o resultado.
4. Promover candidato, validar/gerar Client de onze modelos com os executores
   offline existentes, com a aplicação parada. Não há promoção automática.
5. Definir configuração explícita/marco UTC fixo, iniciar uma instância e conferir
   a recuperação antes de abrir operações. Validar lease/perda de conexão,
   bootstrap e limpeza reais antes de liberar testes financeiros persistentes.
6. Testar HTTP/Socket.IO/MySQL com dados sintéticos autorizados, inclusive resposta
   perdida, concorrência, reinício e limpeza. Não financiar contas existentes.

Permanecem as pendências anteriores de indicadores administrativos de receita,
corridas administrativas/desativação/avaliações/chat, equivalência parcial do
harness de segurança e três alertas altos da cadeia deepmerge-ts. Sem atualização
de dependências ou alteração das regras financeiras aprovadas.

## Arquivos deste checkpoint

- Aplicação: `server.js`, `src/services/chat.service.js` e
  `src/services/atendimento/{runtime,bootstrap,preflight,exclusividade,coordenador,servico-persistente}.js`.
- Metadados/execução: `src/db/estrutura-atendimento.js`,
  `scripts/{atendimento-mysql-isolado,mysql-integration-safety,testar-mysql,deploy-atendimento-dev}.js`
  e `scripts/Deploy-Atendimento-Dev.ps1`.
- Testes: `tests/atendimento-{ativacao,barreira,coordenador}.test.js`,
  `tests/deploy-atendimento-dev.test.js`, `tests/mysql-{integration-safety,limpeza-protegida}.test.js`
  e `tests/fixtures/{atendimento-integrado,limpeza-dev-fake,preflight-atendimento-fake}.cjs`.
- Documentação: este relatório. Nenhum schema, migration, `.env`, credencial ou
  artefato gerado faz parte do commit.
