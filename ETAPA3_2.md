# Etapa 3.2 — agendamentos e gerenciamento visual de consultas

## Entrega

Catálogo → detalhes do profissional → login de cliente quando necessário →
agendamento → confirmação → resultado → painel com consultas e carteira.
Sem dependências novas, pagamentos, recargas fictícias, Mesa Astral ou interface
definitiva de atendimento/chat. A identidade Celestial Premium e o background
existente foram preservados.

### Cliente

- Detalhes públicos com nome, especialidade, apresentação, disponibilidade,
  tarifa por minuto e valor de referência da consulta. Somente aprovado,
  disponível e com tarifa positiva oferece agendamento.
- Data/hora local do navegador, fuso identificado e envio em ISO com UTC.
  Calendário inválido/horário local normalizado é recusado na interface;
  disponibilidade, duração, agenda, prazo, tarifa e saldo são validados pela API.
- Prévia da fórmula existente: tarifa por minuto × duração de 10 a 240 minutos.
  A prévia usa centavos para evitar ruído de ponto flutuante, mas não é uma cotação.
  Perfil e saldo são relidos antes do diálogo de confirmação; somente o backend
  autoriza o débito e determina o valor registrado. `valorConsulta` continua sendo
  referência e não substitui a tarifa por minuto.
- Saldo insuficiente, indisponibilidade, erros, carregamento e confirmação
  cancelada têm estados próprios. Não existe botão de crédito ou recarga livre.
- Resultado identifica consulta, data/duração e valor retornado pelo servidor;
  a carteira é relida. A listagem identifica profissional, data, duração, valor e
  estado. Cancelamento autorizado mostra o valor efetivamente estornado, atualiza
  a lista e a carteira. Resposta incerta de cancelamento exige conferir o estado,
  sem repetir automaticamente a escrita.

### Tarólogo

Consulta somente sua própria lista, com nome do cliente e dados da consulta.
Preservados cancelamento em AGENDADO, início no horário permitido e finalização
de EM_ANDAMENTO. Início futuro fica desabilitado; o botão Atualizar permite
reavaliar o horário. Toda ação exige confirmação e autorização no backend.
Não foram criadas sala de atendimento, integração de vídeo ou interface de chat.

### Administrador

Conteúdo administrativo ampliado até 1660px. As duas comunidades usam CSS Grid
com mínimo de 420px por coluna, respeitando a largura útil do corpo do painel.
Container queries reorganizam filtros e cartões conforme a coluna disponível.
Listas têm rolagem limitada, espaçamento e acesso por teclado; indicadores se
adaptam à largura. Busca, status, tamanho de página e paginação permanecem em
instâncias independentes. As demais funcionalidades administrativas não mudaram.

## Endpoints confirmados e integrados

| Método | Rota | Uso |
| --- | --- | --- |
| GET | `/tarologos` | Catálogo aprovado |
| GET | `/tarologos/:id` | Detalhes e nova conferência de disponibilidade/tarifa |
| GET | `/tarologos/meu-perfil` | Perfil/disponibilidade do profissional, fluxo anterior preservado |
| GET | `/clientes/saldo` | Carteira atual do cliente |
| POST | `/consultas` | `idTarologo`, `dataHora` ISO com fuso, `duracaoMinutos`; Idempotency-Key |
| GET | `/consultas/minhas` | Consultas do participante autenticado |
| PATCH | `/consultas/:id/status` | `status` CANCELADO, EM_ANDAMENTO ou FINALIZADO conforme permissões |
| POST | `/auth/login` | Login existente; retorno visual ao agendamento para cliente |

Rotas visuais novas: `#/profissional/:id` e `#/agendar/:id`. A segunda exige
CLIENTE. Tarólogos e administradores são direcionados ao próprio painel;
o backend continua recusando agendamento nesses perfis.

Alterações aditivas nas respostas: `/consultas/minhas` inclui `nomeCliente` e
`nomeTarologo`, selecionando apenas nome nas relações; cancelamento concluído
inclui `valorEstornado`, somente depois da transação/estorno bem-sucedidos.
Conflito definitivo de agenda inclui `codigo: HORARIO_INDISPONIVEL`. Não foi
removido campo, endpoint, status ou permissão existente.

## Idempotência e recuperação

- O frontend gera uma chave opaca com `crypto.randomUUID`, antes do POST e após
  a confirmação. Não envia preço/saldo como autoridade para o cálculo.
- Chave e payload canônico ficam associados ao ID do cliente no sessionStorage
  desta aba; não contêm token, senha, nome, e-mail ou saldo. Uma única promessa
  em curso por cliente impede POSTs simultâneos por cliques repetidos.
- Reenvio e recuperação após reload usam exatamente a mesma chave e payload.
  Mudança de dados enquanto o resultado é incerto é recusada. O painel oferece
  Retomar a mesma solicitação. Não há retry automático de escritas.
- Falha de rede/timeout, 401, 429, 5xx e conflito sem confirmação preservam o
  pedido. Rejeições definitivas 400/403/404/422 ou HORARIO_INDISPONIVEL liberam a
  edição. Sucesso guarda o ID confirmado; outra operação exige ação explícita.
- Se o navegador bloquear armazenamento, a recuperação fica na memória da aba e
  a interface pede para mantê-la aberta. Fechar a aba/apagar dados do navegador
  pode perder a chave; não se promete recuperação entre abas, aparelhos ou após
  encerramento da sessão de armazenamento.
- Replay pode trazer o snapshot original, inclusive saldoRestante e estado já
  históricos. O frontend não usa esse saldo como carteira atual: relê saldo e
  consultas. Um 401 de requisição antiga não encerra uma nova sessão de outro
  usuário iniciada enquanto aquela requisição estava em andamento.

O serviço MySQL existente continua responsável pela reserva, transação,
unicidade, débito, snapshot de tarifa e resultado persistido. A regra financeira
e as constraints não mudaram. O modo memory agora reconhece Idempotency-Key com
o mesmo escopo/hash/validação e snapshot JSON, somente após sucesso síncrono.
Seu mapa é volátil e não equivale à persistência/transação MySQL.

## Validação executada

- **193 testes offline aprovados**, zero falhas, ignorados ou cancelados.
  Incluem 20 novos testes/subtestes sobre operações visuais, replay após perda
  de resposta/reload, isolamento por cliente, concorrência de cliques, rejeição
  definitiva versus resultado incerto, storage restrito, datas/fuso, prévia,
  ações por perfil/estado, cabeçalho e 401 tardio.
- HTTP real do Express em memory: indisponível/não aprovado, saldo zero,
  agendamento válido, duas chamadas iguais, chave divergente, conflito de agenda,
  listagem isolada com nomes, cancelamento/estorno único, replay após cancelamento,
  chave igual de outro cliente, início/finalização e recusas por papel.
- A consulta MySQL com nomes foi testada com driver injetado, sem conexão, para
  conferir filtros de participante e seleção mínima nas relações.
- Edge headless com WebGL2/SwiftShader: 13 cenários de regressão anteriores e
  nove grupos novos. Os novos cobrem catálogo/detalhes/login de retorno,
  prévia/fuso/confirmar-voltar, POST com resposta perdida após débito, reload e
  replay de chave idêntica, cancelamento com atualização de saldo, isolamento
  entre clientes, ações profissionais, saldo zero e indisponibilidade.
- Layout administrativo confirmado em duas colunas a 1440 e 1280px, empilhado a
  1024 e 390px. Campos permanecem dentro de cada coluna; busca e paginação foram
  alteradas independentemente. Booking desktop/mobile sem overflow. Screenshots
  da home/booking/admin foram inspecionados fora do Git. Sem erros JS/console/CSP.
- Valores positivos e alterações de consultas ocorreram **somente nas fixtures
  memory isoladas**, encerradas ao finalizar os processos de teste.
- Três verificações **reais somente de leitura** no MySQL de desenvolvimento:
  lista do cliente, lista do tarólogo com as novas relações e conferência da
  carteira/perfil conhecidos. Destino e identidade foram confirmados pelo
  guardião antes da leitura. O cliente real continua com saldo zero; o tarólogo
  conhecido está aprovado. Nenhum dado persistido foi alterado.
- `npm run check`, sintaxe dos arquivos alterados e `git diff --check` aprovados.

## Limitações e pendências

- Não foram executados novos agendamentos, débitos ou estornos reais MySQL.
  A validação positiva nesta etapa é de integração memory e testes offline;
  não substitui teste transacional/concorrente MySQL com dados isolados autorizados.
- Sem saldo disponível não é possível concluir um agendamento real. Nenhum saldo
  de desenvolvimento foi ajustado e nenhum seed/reset foi executado.
- Tarifa/disponibilidade podem mudar entre a conferência visual e o POST; a
  tarifa efetivamente aplicada é a do backend. Uma cotação com preço bloqueado
  precisaria de contrato próprio. Datas usam o fuso local do navegador; não há
  seletor de outro fuso nem escolha de ocorrência em horário ambíguo de DST.
- Sessão de armazenamento, mapa memory e navegadores/dispositivos físicos têm
  os limites de recuperação descritos acima. Resultado incerto não é descartado
  automaticamente para permitir uma nova cobrança.
- Corridas já documentadas em administração, desativação, avaliações e chat,
  auditoria durável/distribuída, equivalência parcial do harness de segurança e
  três alertas altos da cadeia deepmerge-ts permanecem pendentes.

Schema, migrations, .env, credenciais, portas, serviços e dependências foram
preservados. Sem seed, reset, db push, migrations, SQL de escrita, push ou dados
sintéticos persistentes. Reinicie o servidor Node para carregar os campos novos
do backend e atualize o navegador para carregar os módulos visuais.

## Arquivos desta entrega

- `public/css/paineis.css`
- `public/js/celestial/admin.mjs`
- `public/js/celestial/agendamento.mjs`
- `public/js/celestial/agendamento-operacao.mjs`
- `public/js/celestial/api.mjs`
- `public/js/celestial/app.mjs`
- `public/js/celestial/auth.mjs`
- `public/js/celestial/catalogo.mjs`
- `public/js/celestial/consultas.mjs`
- `public/js/celestial/paineis.mjs`
- `public/js/celestial/session.mjs`
- `public/js/celestial/ui.mjs`
- `src/controllers/consultas.controller.js`
- `src/controllers/mysql/consultas.controller.js`
- `src/middlewares/erro.middleware.js`
- `src/services/agendamento.service.js`
- `tests/agendamento-visual.test.js`
- `tests/consultas-frontend-http.test.js`
- Este relatório.
