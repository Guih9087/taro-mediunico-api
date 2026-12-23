# Etapa 3.3.1 — sala de atendimento em tempo real

## Interface e integração

Rota `#/atendimento/:id`, acessível pelo botão Abrir sala/Ver atendimento nas
consultas do cliente ou tarólogo. Login pode retornar à sala solicitada; ADMIN
é direcionado ao painel. A interface consulta `/consultas/minhas` e confirma o
vínculo antes de abrir o socket, além da autorização obrigatória no servidor.

Sala Celestial Premium com identificação dos participantes, data, duração,
valor e estado; conversa com mensagens próprias/recebidas, autoria por ID **e
tipo**, rolagem, contador/limite de 2000 caracteres e estados de conexão,
sincronização, erro e encerramento. Novas mensagens não obrigam a rolar quem
estiver lendo mensagens antigas. O rascunho permanece na queda de conexão.

O tarólogo pode iniciar/finalizar conforme as regras HTTP existentes, incluindo
a espera pelo horário. Cancelamento continua delegado ao endpoint já existente.
A finalização/cancelamento é comunicada aos dois participantes; composer e socket
são encerrados. Atualização HTTP a cada 15 segundos visíveis e ao retomar a aba
funciona como reconciliação do estado. Polling, listeners e socket são descartados
ao sair da rota, encerrar, expirar sessão ou bloquear acesso.

Nenhuma regra financeira, tarifa, saldo, horário ou elegibilidade foi alterada.
Como antes, **AGENDADO e EM_ANDAMENTO** permitem mensagens; isso não permite
iniciar atendimento antes do horário. A página `/teste-chat.html` e seu script
foram preservados sem alterações. APIs e regras de avaliação permanecem intactas.

## Contratos Socket.IO

Cliente ESM local já distribuído pelo Socket.IO instalado, carregado somente
na sala via `/socket.io/socket.io.esm.min.js`. Sem CDN, script inline, dependência
nova ou relaxamento de CSP. JWT fica exclusivamente em `auth.token`, sem URL/log.

| Evento | Direção | Contrato |
| --- | --- | --- |
| `entrar_sala` | cliente → servidor | ID da consulta; ACK `{ ok, idConsulta }` |
| `enviar_mensagem` | cliente → servidor | `{ idConsulta, mensagem }`; ACK `{ ok }` |
| `receber_mensagem` | servidor → sala | ID da mensagem/consulta, autoria, texto e horário |
| `historico_mensagens` | servidor → participante | Array das últimas 100 mensagens autorizadas |
| `consulta_atualizada` | servidor → sala | Novo evento `{ idConsulta, status }`, após mudança HTTP concluída |

Extensões aditivas: ACK de entrada informa `historicoDisponivel` e
`limiteHistorico`; ACK de envio bem-sucedido inclui o payload em `mensagem`.
Consumidores antigos continuam compatíveis. Histórico e IDs também existem em
memory, em armazenamento volátil limitado a 100 mensagens por consulta.

Histórico, transmissão ao vivo e ACK são mesclados pelo ID da mensagem; a UI
mantém até 300 mensagens recentes. Há identificação alternativa para payload
legado sem ID. Mensagens de outra consulta, autores/tipos inválidos ou payloads
malformados são ignorados. Texto e nomes são renderizados via DOM/textContent.

Não há envio otimista nem fila/reenvio automático de mensagens: o envio exige
entrada autorizada e conexão ativa e usa emit volátil com timeout de ACK.
Um ACK perdido pode representar mensagem já entregue; a UI mantém o rascunho e
pede para conferir o histórico antes de reenviar. Não se afirma idempotência de
conteúdo no servidor nem entrega exatamente uma vez.

## Segurança e ciclo de vida

- JWT revalidado no handshake, na entrada e em cada envio. O prazo de expiração
  também desconecta sockets que estejam somente recebendo mensagens.
- Participação e estados continuam sendo autoridade do backend. Terceiros e
  administradores não recebem entrada, histórico ou mensagens da consulta.
- No MySQL, autenticação vigente, vínculo, estado e gravação da mensagem usam a
  mesma transação Serializable do helper existente, com retry apenas de P2034.
  A transmissão e o ACK ocorrem após sucesso; uma falha revertida não transmite.
- A entrada/histórico também usa validação transacional; a associação à sala é
  conferida antes da resposta. Trocar de consulta deixa a sala anterior.
- Mudanças HTTP de estado publicam `consulta_atualizada` após a operação concluída;
  FINALIZADO/CANCELADO remove os sockets da sala. Não há novo evento de cliente
  para alterar estado e não são enviados dados privados nessa notificação.
- Bloqueio administrativo continua desconectando sockets do perfil/ID bloqueado.
  O frontend revalida o acesso ao desligamento do servidor, sem reconexão
  automática cega. Falhas do driver/auth não divulgam detalhes internos.
- Um socket exclusivo por componente, sem multiplexar com outras telas. Listeners
  são instalados uma vez, reutilizados na reconexão e removidos no dispose;
  callbacks antigos não reabrem a sala. Limite prévio de 300ms por socket mantido.

Os testes simulados verificam uso/ordem da transação; **não comprovam locks e
concorrência reais MySQL**. Múltiplos processos exigirão transmissão/revogação
distribuída. A implementação atual continua destinada a um processo local.

## Preparação da futura mesa

Composição separa informações/ações, conversa e `data-mesa-host`, reservado à
mesa compartilhada. Nenhuma carta, baralho, sorteio, tiragem ou tabela foi criada.

Uma futura integração deverá receber contexto de consulta/papel e um
identificador explícito de sistema oracular. Tarot de Marselha e Baralho Cigano
devem ter regras, catálogos e renderizadores próprios; a camada comum deve
transportar apenas estado/eventos autorizados da consulta. Controles exclusivos
do tarólogo e visualização do cliente deverão ser autorizados no servidor.
Nenhum desses comandos ou algoritmos é simulado nesta entrega.

## Validação realizada

- **212 testes offline aprovados**, zero falhas, ignorados ou cancelados.
- Oito testes/subtestes exercitam Socket.IO real sobre WebSocket nativo do Node,
  com servidor Express/Socket.IO e fixtures memory: handshake sem JWT/inválido,
  entrada autorizada, terceiro/admin recusados, tentativa antes de entrar,
  troca bidirecional, autoria não forjável, histórico após reconexão, mudança de
  estado, finalização, envio/entrada encerrados, avaliação após finalização,
  limite de histórico, bloqueio administrativo e expiração JWT.
- O teste de histórico com 102 mensagens usa relógio simulado apenas para o
  limitador de envio; não altera datas das consultas nem a regra de horário.
- Oito testes visuais de unidade: deduplicação histórico/evento/ACK, IDs iguais
  em papéis distintos, texto XSS, limite de memória, reconexão sem listeners
  duplicados, ACK incerto sem retry, dispose, validações obsoletas, encerramento,
  bloqueio e controle de rota/estados.
- Três testes com **driver MySQL simulado**, sem conexão: todas as verificações
  e mensagem na transação, histórico com seleção mínima, recusa de conta/consulta
  indisponível, rollback sem vazamento e retry P2034 com transmissão única.
- Nove grupos no Edge headless/WebGL2/SwiftShader com duas abas participantes e
  uma administrativa: acesso pelos painéis, identidade, troca de mensagens,
  XSS como texto, autoria por papel, ACK sem duplicação, interrupção real do
  transporte e rede, reconexão automática, recuperação de mensagem perdida
  durante queda, rascunho preservado, três ciclos sair/voltar sem acumular sockets,
  início/finalização nos dois lados, terceiro recusado, administrador recusado,
  bloqueio fechando sessão, horário futuro sem início antecipado e mobile 390px
  sem overflow. Sem erros JavaScript, console ou CSP; nenhum JWT em URLs.
- Screenshots desktop/mobile inspecionados em TEMP, fora do Git.
- Nove grupos de regressão da Etapa 3.2 também passaram no Edge: agendamento,
  Idempotency-Key/replay após resposta perdida, cancelamento/estorno, permissões,
  início/finalização e layout administrativo em duas colunas/mobile. Todos com
  fixtures memory, sem dados financeiros persistidos.
- `npm run check`, sintaxe dos arquivos alterados e `git diff --check` aprovados.

**MySQL real não foi acessado nesta etapa.** Todas as consultas/mensagens de
teste e mudanças de estado/bloqueio ocorreram somente em memory isolada, encerrada
com os processos. Nenhum dado persistido de desenvolvimento foi alterado.

## Pendências e limites

- Integração MySQL real de persistência, reconexão/histórico, bloqueio e disputa
  entre finalização e gravação exige dados isolados e autorização de testes.
- A autorização histórica existente foi preservada: entrada/histórico somente
  em AGENDADO/EM_ANDAMENTO. Ao encerrar, mensagens já carregadas ficam visíveis;
  reabrir a rota encerrada mostra os dados da consulta, sem buscar histórico.
  Leitura de histórico após encerramento requer contrato próprio em outra etapa.
- História memory se perde ao reiniciar o processo. Recuperação de rede retorna
  até 100 mensagens recentes; não há busca/paginação de mensagens anteriores.
- ACK perdido não implica falha definitiva. Reenviar manualmente uma mensagem
  já entregue pode criar outro registro legítimo com ID diferente.
- Auditoria/revogação distribuída, testes em aparelhos físicos/outros navegadores,
  corridas de administração/desativação/avaliações, equivalência parcial do harness
  de segurança e três alertas altos deepmerge-ts continuam pendentes.

Schema, migrations, carteira/pagamentos, .env, credenciais, portas, serviços e
dependências preservados. Sem seed, reset, db push, migration, SQL em banco real
ou push. Reinicie o servidor Node e atualize o navegador para carregar a entrega.

## Arquivos

- `public/css/atendimento.css`
- `public/index.html`
- `public/js/astral/background.mjs`
- `public/js/celestial/atendimento.mjs`
- `public/js/celestial/atendimento-conexao.mjs`
- `public/js/celestial/atendimento-mensagens.mjs`
- `public/js/celestial/app.mjs`
- `public/js/celestial/consultas.mjs`
- `public/js/celestial/session.mjs`
- `src/controllers/consultas.controller.js`
- `src/controllers/mysql/consultas.controller.js`
- `src/middlewares/auth.middlewares.js`
- `src/services/chat.service.js`
- `src/services/consulta-eventos.service.js`
- `tests/atendimento-realtime.test.js`
- `tests/atendimento-visual.test.js`
- `tests/chat-mysql-offline.test.js`
- `tests/fixtures/socket-realtime.cjs`
- Este relatório.
