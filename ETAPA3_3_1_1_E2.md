# Etapa 3.3.1.1-E2 — Ativação no MySQL de desenvolvimento

Base operacional: `4d502a37e95a26954cf8a0565aeb550afa0c19a1`.
Destino autorizado: MySQL 8.4.13, `127.0.0.1:3307/taromediunico_dev`.
Este relatório complementa a E1 e registra execução real, sem reutilizar
resultados simulados como prova MySQL.

**Resultado: APROVADO.** Proteção ativa somente no dev, API local iniciada após
recuperação, 15 cenários reais comprovados, 373 testes offline aprovados e
nenhum dado sintético remanescente. Backup e banco de restauração preservados.

## Preflight, backup e migration

- Escritores da API ausentes antes das operações; MySQL84 permaneceu ligado.
- Estado inicial agregado: 3 usuários, 1 perfil, nenhuma consulta, mensagem,
  movimentação, avaliação ou operação idempotente. Nenhuma consulta legada ativa.
- Migration inicial concluída e checksum conferido. Nenhuma migration foi editada.
- Backup privado de 14.022 bytes, SHA-256
  `a6431660b5ee3cd606009fc151f7e0a069d9b5f9876733c35365e84ef83913ce`.
- Restauração real em `taromediunico_restore_validacao`: estrutura, contagens,
  histórico e hashes de todos os registros das oito tabelas comparados com a
  origem. Triggers, rotinas e eventos: zero, com visibilidade administrativa.
- Arquivo e banco de restauração preservados. Backup fora do repositório,
  em pasta privada sob `%LOCALAPPDATA%\TaroMediunico\backups\`.
- Preflight de backup inicialmente recusou privilégios globais enumerados.
  O validador passou a reconhecer os direitos necessários, sem conceder direitos.
- Primeiro preflight de deploy foi interrompido com **zero** tentativas de DDL.
  Diagnóstico sanitizado por fase foi preparado; não houve retry de DDL parcial.
- A execução efetiva posterior usou o lançador E1 e `npm run db:deploy` protegido:
  **uma** tentativa, migration `20261113000000_atendimento_tempo_v1` concluída.
- Histórico final: duas migrations concluídas, sem rollback ou falha registrada.
  Checksum da nova migration:
  `b342e8f695c5658631c4c74771b7979b58839a666e694bf4a6ce94015a747597`.
- Estrutura validada: 11 tabelas da aplicação, mais `_prisma_migrations`,
  104 colunas da aplicação, 35 índices, 19 FKs e 30 CHECKs ENFORCED; InnoDB.
  A adição corresponde a quatro tabelas, 48 colunas, 15 índices, sete FKs e
  16 CHECKs. As sete tabelas anteriores foram preservadas.

## Schema, Client e bootstrap

`prisma/schema.prisma` foi promovido a partir do candidato de onze modelos.
O candidato foi mantido idêntico, com comentário atualizado para a promoção.
Validação e geração offline do Prisma Client 6.19.3 foram concluídas.

Foram acrescentadas somente as três configurações não secretas de ativação ao
ambiente local ignorado pelo Git; credenciais, URLs, porta e demais valores
anteriores foram preservados:

```text
ATENDIMENTO_PROTEGIDO=true
ATENDIMENTO_CONFIRMACAO=ATIVAR_TEMPO_V1_EM_TAROMEDIUNICO_DEV
ATENDIMENTO_INICIO_POLITICA=2026-11-13T19:47:10.966Z
```

O marco permanece fixo nos reinícios. Bootstrap real validou destino, histórico,
estrutura e Client antes da instalação do coordenador persistente. Recuperação
inicial obrigatória foi aguardada antes da liberação de HTTP e Socket.IO.
Exclusividade usa a sessão MySQL dedicada existente; uma instância processa prazos.
Nenhum fluxo de fixture foi utilizado para ativar o ambiente real.

Não havia consultas legadas. Finalizadas anteriores não recebem recálculo nem
estorno retroativo; legados ativos continuam bloqueando o bootstrap.

## Testes reais HTTP + Socket.IO + MySQL

Resultado consolidado: **15 aprovados, zero falhas na consolidação final**.
Os dez primeiros resultados vêm da execução real anterior, após a correção do
checkpoint. Os cinco últimos foram comprovados na revalidação dos prazos,
concluída em `2026-11-13T20:20:35.216Z`, sem falhas de heartbeat registradas.
As tentativas anteriores interrompidas permanecem registradas, sem serem
confundidas com uma execução integralmente aprovada.

| Nº | Cenário real | Resultado |
| --- | --- | --- |
| 1 | Bootstrap, cadastro sintético, autenticação e admin | Aprovado |
| 2 | Dois agendamentos simultâneos, um débito e replay | Aprovado |
| 3 | Prontidão bilateral e recusa de início antecipado | Aprovado |
| 4 | Mensagens, tempo confirmado e cronômetros Edge | Aprovado |
| 5 | Pausa na desconexão, intervalo sem cobrança e nova prontidão | Aprovado |
| 6 | Finalizações concorrentes e repetição após resposta descartada | Aprovado |
| 7 | Reinício físico, cursor preservado e presenças invalidadas | Aprovado |
| 8 | Falha injetada no estorno: rollback real e liquidação pendente | Aprovado |
| 9 | Reinício recupera pendência com um único crédito | Aprovado |
| 10 | Terceiro/perfil indevido, JWT inválido e bloqueio administrativo | Aprovado |
| 11 | Ausência do tarólogo: motivo correto e estorno integral após 5 min | Aprovado |
| 12 | Ausência do cliente: motivo correto e nenhuma penalidade financeira | Aprovado |
| 13 | Dez minutos reais: encerramento no limite e fórmula proporcional | Aprovado |
| 14 | Histórico e carteira consistentes após novo reinício | Aprovado |
| 15 | Limpeza exclusiva e bootstrap final sem pendências | Aprovado |

No Edge headless, duas sessões reais exibiram `00:08` simultaneamente; nenhum
erro JavaScript, console de erro ou violação CSP foi observado. Desktop:
1440×1000; viewport do cliente emulado: 390×844, sem overflow horizontal.
Isso não substitui teste em aparelho físico ou avaliação de desempenho móvel.

Exemplos reais, todos em centavos e confirmados por leitura MySQL:

| Cenário | Débito | Tempo confirmado (ms) | Cobrado | Estorno único | Saldo final a partir de 10.000 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Finalização antecipada concorrente | 3.000 | 9.270 | 46 | 2.954 | 9.954 |
| Recuperação de estorno pendente | 3.000 | 8.213 | 41 | 2.959 | 9.959 |
| Ausência do tarólogo | 3.000 | 0 | 0 | 3.000 | 10.000 |
| Ausência do cliente | 3.000 | 0 | 0 | 3.000 | 10.000 |
| Consulta até o limite contratado | 3.000 | 597.976 | 2.989 | 11 | 7.011 |

Na consulta integral, os 2.024 ms restantes não foram confirmados bilateralmente.
Os 11 centavos devolvidos decorrem da fórmula `floor(300 × 597976 / 60000)`;
não se cobrou tempo estimado pelo navegador. O contrato original permaneceu
em 3.000 centavos e a tarifa aplicada em 300 centavos/minuto. Débito, soma da
carteira, crédito de estorno e liquidação foram conferidos, inclusive unicidade.

A segunda execução comprovou os dez primeiros cenários, mas a consulta longa
perdeu as confirmações do cliente técnico e encerrou por interrupção prolongada.
O estorno permaneceu proporcional e a limpeza foi confirmada. Esse resultado
**não** aprovou atendimento integral nem a classificação de ausência do tarólogo.
O ACK de quatro segundos do cliente técnico e a interrupção silenciosa de seu
heartbeat não permitiam distinguir timeout de recusa. O harness passou a aceitar
ACK de até doze segundos, registrar essas falhas e conferir os motivos exatos
das ausências; os limites e a política financeira da aplicação não mudaram.
Somente os cenários de prazo e verificações finais são reexecutados. As dez
aprovações anteriores são reaproveitadas com origem e limpeza comprovadas.

Os testes usam prefixo UUID, nomes marcadores e e-mails `example.test` exclusivos.
Cadastro, login, aprovação e disponibilidade usam a API real. Uma conta admin
sintética interna autoriza apenas essas alterações e é removida ao final.
Crédito de R$ 100,00 por cliente sintético é criado em transação com movimento
`CREDITO_DEMO` e chave estável; não existe rota nova de recarga.

Uma falha controlada de estorno é injetada exclusivamente no processo filho IPC,
após validar os participantes sintéticos. A transação e o rollback são MySQL
reais; a causa da falha é simulada. Não representa queda real do serviço MySQL.
O runner descarta uma resposta confirmada e repete a operação; não simula
interrupção física da rede. Os reinícios da API são reais.

## Correção encontrada na validação

A primeira execução parou no cenário de desconexão após quatro aprovações.
A limpeza foi confirmada, sem alteração dos dados anteriores. O caso foi
reproduzido offline: fechar a aba que tinha a confirmação mais recente deixava
um cursor válido à frente das confirmações das abas restantes. A validação do
checkpoint rejeitava esse histórico e o processamento falhava de forma fechada.

`checkpoint.js` agora aceita também o testemunho de prontidão/presença já
persistido para cada papel. A próxima contagem continua exigindo presença válida
dos dois. Cursor sem prova suficiente continua sendo rejeitado. Regressões em
memória e persistência simulada cobrem a saída da aba; não houve mudança na
fórmula financeira, schema de tabelas ou SQL.

Os testes antigos que exigiam Client/schema ativo de sete modelos foram
atualizados para a promoção. A recusa de schema antigo continua testada por
leitura simulada; a correspondência dos sete contratos iniciais continua
conferida diretamente contra o SQL inicial. Nenhum teste foi excluído.

## Limpeza, operação e recuperação

O runner interrompe seus escritores e sockets antes da limpeza. Usa a limpeza
E1 das onze tabelas, com identidades e PKs exatas e validação de vínculos.
Admin sintético tem remoção separada por ID, nome, e-mail e papel, exigindo zero
dependências e outro administrador existente. Divergência interrompe a limpeza;
nenhum DELETE genérico, TRUNCATE ou DROP é utilizado.

Antes de começar, o runner também recusa consultas ativas ou liquidações
pendentes preexistentes, para que seu worker não as processe durante os testes.

Os hashes e contagens das onze tabelas anteriores aos testes são comparados
novamente ao término. Relatórios e backup privados não entram no Git.

Limpeza final **confirmada**. Uma segunda leitura comparou os hashes das sete
tabelas originais diretamente com o manifesto do backup, sem divergências:
3 usuários e 1 perfil preservados; consultas, mensagens, movimentos, avaliações,
operações idempotentes e as quatro tabelas novas: zero registros. Nenhuma
consulta ativa ou liquidação pendente. Histórico Prisma com duas migrations,
Client de onze modelos, exclusividade ativa e `/health` retornando HTTP 200.
A API protegida permaneceu iniciada em `http://127.0.0.1:3000`.

Validação final: `npm run test:offline` **373/373**, sem falhas, cancelamentos,
ignorados ou exclusões; `npm run check`, checks de sintaxe dos três runners,
parser PowerShell, `npm run db:validate:offline` e `git diff --check` aprovados.
Geração offline do Client foi realizada na promoção. As duas migrations foram
comparadas com os blobs da base E1 e permaneceram inalteradas. Varredura dos
arquivos da entrega não encontrou credenciais locais nem chaves privadas.

Para iniciar normalmente após a entrega, usar `npm start` somente quando não
houver outra instância escutando a porta existente. Não reaplicar o deploy.
Em falha de recuperação, preservar registros e diagnosticar a pendência; não
desativar o mecanismo para retomar cobrança antiga. Em DDL parcial, inventariar
metadados/histórico e preparar recuperação revisada. A restauração privada é
prova de recuperação, não autorização para sobrescrever o dev automaticamente.

O runner real não pertence à suíte offline. Sua execução requer confirmação
interativa, senha oculta de `taro_migrate` e backup E2 previamente aprovado:

```powershell
.\scripts\Testar-Ativacao-Dev.ps1 -Executar -PastaBackup '<pasta privada E2>'
```

Não repetir sem necessidade: cria dados sintéticos persistentes e leva cerca
de doze minutos. Senhas não são recebidas por argv, gravadas ou versionadas.

Para revalidar somente os prazos após uma execução que já aprovou os dez
primeiros cenários e comprovou a limpeza, o mesmo lançador aceita
`-SomentePrazos`. Ele valida o relatório anterior, mantém sua proveniência,
cria novas raízes sintéticas e grava outro resultado privado. Nunca recebe
credenciais antigas do relatório nem reusa usuários já excluídos.

## Arquivos desta consolidação

- `prisma/schema.prisma`: promoção dos onze modelos; candidato
  `prisma/atendimento.schema.prisma`: somente comentário de promoção.
- `src/services/atendimento/checkpoint.js`: testemunho histórico de presença.
- `scripts/Testar-Ativacao-Dev.ps1`: console protegido para testes E2.
- `tests/mysql-real/e2-fluxos.cjs`, `e2-servidor-falhas.cjs` e `e2-browser.cjs`:
  testes reais, injeção privada de falha e validação Edge.
- `tests/fixtures/socket-realtime.cjs`: prazo de ACK configurável e limitado,
  preservando o padrão anterior de quatro segundos para os demais testes.
- `tests/atendimento-e2-seguranca.test.js`: isolamento e entradas dos runners.
- `tests/atendimento-ativacao.test.js`, `atendimento-migration.test.js` e
  `integridade-offline.test.js`: cobertura da promoção sem remover validações.
- `tests/atendimento-protecao.test.js` e `atendimento-persistencia.test.js`:
  regressão da saída de uma aba com confirmação recente.
- Este relatório.

Preparações E2 anteriores já registradas: `3b76ccf` (backup/restauração),
`f53569c` (privilégios enumerados) e `4c51a67` (diagnóstico de deploy). Nenhum
desses commits contém backup, `.env` ou credenciais. Nenhum push foi executado.

## Pendências preservadas

- Operação restrita a uma instância local; múltiplas instâncias e produção não
  foram autorizadas. O lock é cooperativo; scripts antigos precisam ser parados.
- Timeout da sessão exclusiva: aproximadamente 24,8 dias; planejar reinício
  controlado. Não foi realizado teste de longa duração desse limite.
- Partição de rede real, queda do serviço MySQL e falhas de hardware não testadas.
- Equivalência parcial do harness de segurança; corridas de administração,
  desativação, avaliações e chat continuam pendências próprias. O teste de
  bloqueio desta entrega não comprova todas as interleavings possíveis.
- Três alertas altos da cadeia `deepmerge-ts` permanecem pendentes; nenhuma
  dependência foi instalada ou atualizada nesta entrega.
- O indicador administrativo soma valores contratados de consultas finalizadas;
  não representa receita líquida após estornos proporcionais. Alterá-lo exige
  entrega própria, sem sobrescrever `Consulta.valorCentavos`.
- Perfis temporários do Edge desta validação ficaram fora do repositório. A
  revisão automática recusou sua remoção; os usuários sintéticos associados
  foram excluídos pela limpeza controlada do MySQL.
- Nenhuma funcionalidade da Mesa Astral foi implementada.
