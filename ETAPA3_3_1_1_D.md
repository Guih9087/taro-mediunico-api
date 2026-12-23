# Etapa 3.3.1.1-D — Integração preparada e inativa

Base: `21eae35cf9c946ea3a637ea7260c35c8c048d362`. Nenhuma conexão/operação
MySQL nesta entrega, nem no descartável. Os oito grupos reais da Etapa C não
foram repetidos. Schema ativo, candidato, migrations, guardiões, dependências e
credenciais preservados. Este checkpoint NÃO altera a cobrança atual no dev.

## Integração implementada

- `src/services/atendimento/coordenador.js`: orquestra o adaptador existente;
  vínculo socket/consulta/identidade, geração nova a cada entrada, sequência e
  replay de evento idêntico; presença/prontidão, transições e liquidação.
  A fila local não substitui locks MySQL. A sequência interna nunca vem do
  navegador; os handles persistidos não são expostos. Não há cálculo financeiro
  novo em sockets/controllers. O horário de recebimento individual vem do
  servidor; não se transforma duas confirmações assíncronas num lote bilateral.
- `servico-persistente.js`: leitura pública autorizada, capacidades calculadas no
  servidor, autorização de chat na mesma transação de escrita, revogação interna
  mesmo com JWT expirado/conta bloqueada, paginação do trabalho e revalidação de
  contas no worker. Mantidos Serializable, lock Consulta primeiro, CAS, retry
  P2034, tarifa aplicada, débito original e unique/chave estável do estorno.
- Agendamento registra a política no mesmo commit da consulta, débito e resposta
  idempotente; falha reverte todos. Replay não recria atendimento nem débito.
- PATCH status protegido exige `revisaoAtendimento`, deriva ator autenticado e
  impede desvio para finalização/cancelamento financeiro antigo. Antes do início,
  cancelamento continua integral; após início, finalização exclusiva do tarólogo.
- Corte/resultado PENDENTE são duráveis antes de tentar liquidação. HTTP **202**
  e valores financeiros públicos **null** enquanto não houver confirmação. Só
  após validar commit/ledger são publicados cobrança/estorno e status final.
  Falhas de limite da carteira permanecem pendentes, sem crédito parcial.
- Worker único sem sobreposição, ciclo de 1s/lotes de 50 e cursor que avança
  inclusive sobre falhas: prazos, ausências, encerramento automático e recuperação
  de pendências. Inicializa com uma passagem de recuperação; para no fechamento
  do servidor. Não existe worker na aplicação normal desta entrega.
- Reinício muda a geração, revoga presenças anteriores e fecha no último cursor
  confirmado; não cobra tempo offline. Novas sessões exigem nova prontidão.

## HTTP, Socket.IO e frontend

`GET /consultas/:id/atendimento` retorna `{ativo:false}` no modo atual, sem
consultar as quatro tabelas candidatas. Sob fixture protegida, exige participante
ativo e retorna `{ativo:true,atendimento}`; terceiros/admin não têm acesso.
Listagens protegidas acrescentam `protecaoAtendimento:true`. Legados sem política
retornam 409 e não passam para o código financeiro antigo.

Preservados `entrar_sala`, `historico_mensagens`, `enviar_mensagem`,
`receber_mensagem` e `consulta_atualizada`. ACK de entrada protegido acrescenta
`protecaoAtendimento`, `geracaoSala` e DTO. Novos eventos:

- `atendimento_pronto`: `{idConsulta,geracaoSala,sequencia,pronto}`.
- `atendimento_presenca`: `{idConsulta,geracaoSala,sequencia}`.
- `atendimento_atualizado`: DTO somente após persistência confirmada.

Sem identidade, tempo ou valor aceitos nos novos payloads. JWT revalidado em cada
evento e dentro das transações; desconexão/expiração/bloqueio revogam presença.
Evento atrasado, divergente ou forjado exige reentrada segura. Mensagens protegidas
só são gravadas com ambos prontos/presentes, atendimento ativo e dentro do prazo;
o histórico continua disponível durante espera/pausa. Histórico encerrado já
carregado é preservado; esta etapa não cria uma nova API de histórico fechado.

A sala exibe presença/prontidão dos dois, fase, tempo confirmado, restante e
resumo liquidado. Heartbeat único por conexão a cada 2s, sem fila offline ou
reenvio automático. Após desconexão/reentrada não restaura prontidão implicitamente.
O relógio é um snapshot do servidor, sem extrapolação faturável pelo navegador:
atualiza com eventos, com possíveis passos de aproximadamente 2s. O restante
considera duração e fim previsto; após encerramento fica zero. Poll de leitura
a cada 5s recupera liquidação não recebida por evento. Respostas antigas não
reabrem uma sala encerrada nem regridem uma liquidação confirmada.

Sem HTML injetado, scripts inline, CDN ou dependência nova. Botões preservam foco
durante atualizações; composição desabilitada em espera/pausa/encerramento.
Identidade Celestial Premium e espaço futuro da Mesa preservados, sem cartas.

## Ativação posterior: bloqueio e pré-condições

`runtime.js` não tem um habilitador de dev/produção nesta entrega. Ausência de
`ATENDIMENTO_PROTEGIDO` (ou `false`) conserva todos os fluxos atuais e o client de
sete modelos. Qualquer outro valor interrompe a inicialização **antes de importar
o client**. A única instalação disponível é interna a fixtures, exige
`NODE_ENV=test` e `DATABASE_MODE=memory`, sem endpoint de ativação. O harness usa
um provider Prisma simulado antes de carregar auth/rotas; não carrega `.env`.

Antes de uma futura autorização de ativação, será necessário:

1. Autorizar separadamente aplicação e ativação no `taromediunico_dev`. Preparar
   backup verificável e janela com suspensão de novos agendamentos/atendimentos;
   inventariar consultas e liquidações em curso. Nunca usar o shadow como teste.
2. Resolver explicitamente consultas legadas: finalizar/reconciliar pelo fluxo
   autorizado anterior, ou aprovar migração de dados própria. Sem backfill ou
   reconstrução de tempo por chat/`updatedAt`. Esta versão bloqueia todos os
   legados no caminho protegido, inclusive novos replays de reservas anteriores.
3. Aplicar a migration versionada pelo guardião/comando `npm run db:deploy`,
   somente após autorização e entrada segura de credencial. Conferir destino,
   histórico/checksums e os objetos reais da migration conforme plano C.
4. Promover o candidato de onze modelos de forma coordenada e autorizada;
   `npm run db:validate:offline` e `npm run db:generate:offline` apenas depois dessa
   promoção. O client atual não foi regenerado e permanece com sete modelos.
   Não basta existir o delegate: conferir schema, histórico e versão de política,
   além das permissões da conta da API nas quatro tabelas, sem ampliá-las agora.
5. Em uma mudança de bootstrap autorizada, implementar preflight real que recuse
   destino errado, client/schema incompatíveis, migration ausente/parcial,
   cutover inválido, legados ativos sem decisão e mais de um processo executor.
   Manter o bloqueio atual até esse preflight passar. Não usar `instalarFixture`
   como caminho de ativação real nem contornar o guardião.
6. Fixar `inicioPolitica` UTC, gerar UUID por inicialização e ativar agendamento,
   transições, sockets, worker e frontend em conjunto; primeiro recuperar prazos
   e pendências. Validar integração real com dados sintéticos autorizados e
   limpeza restrita, incluindo concorrência HTTP/socket/worker.

Não executar agora nenhum desses comandos de banco. `migrate dev`, reset,
`db push`, seed e alterações da migration inicial não fazem parte do procedimento.

Se aplicação DDL falhar, parar e inventariar sem retry/reparo automático. Se a
ativação falhar depois de novos atendimentos protegidos, suspender novas operações
e preservar checkpoints/PENDENTE, reconciliar ledger antes de reativar. **Não**
voltar cegamente ao fluxo antigo: ele não conhece o resultado protegido e poderia
finalizar/cancelar incorretamente. Não apagar tabelas, políticas ou movimentos.

## Validações desta entrega

- `npm run test:offline`: **292 aprovados**, zero falhas/ignorados/exclusões.
  Inclui HTTP/Socket.IO reais sobre driver Prisma **simulado**, tempo controlado,
  entrada dos participantes, permissões, bloqueio, replay/forja, mensagens,
  prontidão, sincronização, pausa/reconexão, corte antecipado, cancelamento,
  falha/rollback do agendamento, finalização concorrente, crédito único e reinício.
  Worker simulado cobre ausência, expiração, limite final, conta bloqueada e
  falha de persistência sem anúncio de início.
- Testes de frontend cobrem validação/ordenação do DTO, cronômetro sem extrapolar,
  prontidão explícita, heartbeat único, perda de ACK, geração nova e descarte.
- `node tests/browser/atendimento-protegido.cjs`: **cinco grupos aprovados** no
  Edge headless, desktop 1440x1000 e mobile emulado 390x844; login/duas salas,
  prontidão, início, relógio, XSS como texto, reconexão/histórico, pendência e
  confirmação financeira; nenhum erro JS/console ou violação CSP observado.
  Capturas somente em TEMP; nenhuma conta/saldo de desenvolvimento foi usada.
- `npm run check` e `git diff --check`: aprovados. Sintaxe dos módulos alterados
  conferida localmente. Validação offline do schema candidato incluída na suíte.

Os testes concorrentes desta etapa serializam transações em um fake e **não**
validam concorrência/locks MySQL reais. Não houve novo teste MySQL, aplicação de
migration, mudança de saldo real, seed ou push.

## Riscos e pendências

- A integração permanece inativa no dev; proteção financeira atual ainda não
  mudou. Ativação exige nova autorização e implementação do preflight acima.
- Ainda não verificados em MySQL: conjunto HTTP/socket/worker, revogação durante
  transação, queda de processo em fronteiras de commit e carga/latência real.
- Somente um processo por geração. Múltiplos servidores exigem coordenação
  distribuída, lease/fencing de executor e publicação entre instâncias.
- Eventos em tempo real não são entrega exatamente uma vez; leitura/reconexão
  recupera o estado durável. `publicadoEm` não virou outbox nesta fase.
- Validação do checkpoint relê eventos/intervalos; medir custo sob sessões de até
  quatro horas, múltiplas abas e polling antes de habilitar sob carga.
- O indicador administrativo atual soma `Consulta.valorCentavos` de finalizadas
  (`src/controllers/mysql/admin.controller.js`), que continuará sendo o valor
  contratado. Antes de ativar, revisar sua apresentação como bruto contratado
  ou preparar cálculo líquido a partir dos movimentos/liquidações; esta etapa
  não altera esse painel nem o contrato da consulta.
- Falha de rede não observada imediatamente expira em até 15s, mas não autoriza
  cobrança da cauda sem confirmação bilateral. No fim previsto, coração final
  ainda não confirmado gera estorno conservador (por exemplo 5s = 25 centavos
  a 300 centavos/minuto), sem fabricar evidência ou lote bilateral.
- Persistem as corridas anteriores de administração/desativação/avaliações/chat,
  equivalência parcial do harness de segurança e **três alertas altos na cadeia
  deepmerge-ts**. Esta etapa não altera autenticação geral ou essas dependências.

## Arquivos do checkpoint

Código: `server.js`; `src/controllers/mysql/consultas.controller.js`;
`src/routes/consultas.routes.js`; `src/services/agendamento.service.js`;
`src/services/chat.service.js`; `src/services/consulta-eventos.service.js`;
`src/services/atendimento/{coordenador,runtime,servico-persistente}.js`;
`public/js/celestial/{atendimento,atendimento-conexao,atendimento-tempo,consultas}.mjs`;
`public/css/atendimento.css`.

Testes: `tests/atendimento-{coordenador,integracao,visual}.test.js`;
`tests/fixtures/atendimento-{integrado,prisma-fake}.cjs`;
`tests/browser/atendimento-protegido.cjs`. Documento: este relatório.
