# Mesa Astral — entrega 3.3.2-A

Base inspecionada: `5aa3750b0c0a85f3acd3133fb3f3e5cf6c272d38`.

## Inspeção direcionada e integração

- `src/services/chat.service.js`: JWT no handshake, revalidação de conta/token a cada operação, autorização por vínculo na consulta e salas `consulta_<id>`. A mesa reutiliza `comConsulta` e exige a participação na sala antes de ler ou alterar estado.
- Eventos existentes preservados: `entrar_sala`, `historico_mensagens`, `enviar_mensagem`, `receber_mensagem`, `consulta_atualizada`, `atendimento_pronto`, `atendimento_presenca`, `atendimento_atualizado`.
- Consultas usam `AGENDADO`, `EM_ANDAMENTO`, `FINALIZADO`, `CANCELADO`. O encerramento existente publica `consulta_atualizada` e remove participantes da sala. A mesa permite snapshot nos dois estados abertos, mas comandos somente em `EM_ANDAMENTO`.
- O atendimento protegido possui motor/coordenador/persistência e liquidação próprios. Esses módulos não foram modificados. A mesa não é registrada quando a flag está desativada; a tentativa de ativar o adaptador temporário em MySQL é recusada.
- Frontend: sala modular em `atendimento.mjs`, transporte em `atendimento-conexao.mjs`, mensagens e cronômetro em módulos próprios. `mesa-astral.mjs` cuida apenas da mesa; compartilha o mesmo socket e libera seu listener e diálogo na desmontagem.

## Arquivos

Criados:

- `src/services/mesa-astral/biblioteca.js`: catálogo versionado e imutável por sistema.
- `src/services/mesa-astral/motor.js`: estados, permissões, sorteio, projeção pública, idempotência e repositório temporário.
- `src/services/mesa-astral/socket.js`: trava de ambiente e eventos autenticados.
- `public/js/celestial/mesa-astral.mjs`, `public/css/mesa-astral.css`: mesa 2D responsiva, controles, animações, diálogo de ampliação e movimento reduzido.
- `public/img/mesa-astral/verso.svg` e `lenormand-1.svg` a `lenormand-36.svg`: 37 imagens vetoriais próprias, locais, sem dependências externas.
- `scripts/gerar-cartas-mesa.js`: fonte reproduzível das ilustrações.
- `scripts/executar-mesa-astral-isolada.js`: demonstração com contas fictícias e consulta sintética em memória.
- `tests/mesa-astral.test.js`, `tests/mesa-astral-realtime.test.js`, `tests/browser/mesa-astral.cjs`.
- Este relatório e `docs/propostas/mesa-astral-v1/README.md`.

Modificados:

- `src/services/chat.service.js`: registro condicional da mesa e capacidade `mesaAstral` no ACK de entrada.
- `public/js/celestial/atendimento-conexao.mjs`: informa a capacidade da sala e expõe `salaAutorizada` independentemente de envio de chat em andamento.
- `public/js/celestial/atendimento.mjs`: monta a mesa e comunica autorização/estado da consulta.
- `public/index.html`: folha de estilos local da mesa.

Sem mudanças em Prisma, migrations, `.env`, carteira, cobrança, tempo faturável, pagamentos ou saques. Nenhuma operação MySQL foi executada nesta entrega.

## Biblioteca e fluxo

Cada definição contém `id`, `nome`, `versao`, `quantidade`, `cartas` com número/identidade/imagem/texto alternativo, `verso`, `metodos` com quantidade/disposição/posições/descrição e `regras` próprias. Sistemas futuros devem acrescentar suas definições e validar suas regras sem reutilizar implicitamente regras do Lenormand.

Sistema funcional: `petit-lenormand`, 36 cartas. Método: `linha-tres`, três posições em linha sem atribuição obrigatória a passado/presente/futuro. Não usa arcanos, cartas invertidas ou regras de outros sistemas.

Fluxo: selecionar sistema/método → `PREPARADA` → embaralhar (`EMBARALHADA`) → distribuir (`DISTRIBUIDA`) → revelar individualmente → encerrar (`ENCERRADA`). Só depois do encerramento é possível preparar outra tiragem. Encerrar não revela as cartas restantes; suas identidades privadas são descartadas. É permitido encerrar uma tiragem ainda não distribuída.

O tarólogo atribuído controla todas as ações. O cliente só acompanha e amplia cartas reveladas. Ampliação é local e não modifica o estado compartilhado.

## Protocolo Socket.IO

| Evento | Direção | Contrato |
| --- | --- | --- |
| `entrar_sala` | participante → servidor | Existente. ACK adiciona `mesaAstral: boolean`; não altera prontidão ou regras financeiras. |
| `mesa_obter` | participante → servidor | `{ idConsulta }`; ACK `{ ok, mesa, sistemas }`. Requer JWT revalidado, vínculo e sala aberta. Recupera após reconexão. |
| `mesa_comando` | tarólogo → servidor | `{ idConsulta, operacaoId, instancia, revisao, acao, ...parametros }`; ACK `{ ok, mesa }` ou `{ ok: false, codigo, mensagem }`. |
| `mesa_atualizada` | servidor → sala autenticada | Snapshot público completo após comando confirmado, com revisão crescente e UUID do evento. Sem broadcast extra em repetição idêntica. |

Ações: `selecionar` recebe `sistema` e `metodo`; `revelar` recebe `posicao` (0 a 2). As demais são `embaralhar`, `distribuir`, `encerrar`.

Snapshots têm `idConsulta`, `instancia`, `revisao`, `eventoId`, `acao`, `fase`, `sistema`, `metodo`, `tiragemId`, `expiraEm` e `cartas`. Carta oculta contém somente `posicao`, `rotulo` e `revelada: false`. Somente uma carta revelada ganha o campo `carta` com identidade, nome, número e imagem. O catálogo completo informa o conjunto público possível, nunca sua ordem sorteada ou a correspondência entre cartas ocultas e posições.

Fisher–Yates usa `node:crypto.randomInt`; a tiragem retira três identidades diferentes da permutação. Nenhum perfil recebe a ordem embaralhada. Revisão otimista impede comandos de abas desatualizadas; UUID e assinatura do comando impedem repetição e reutilização de ID. Cada mesa guarda as últimas 128 operações; duplicatas mais antigas são recusadas pela revisão. Após expiração/reinício, a instância UUID impede aplicar comandos de uma mesa anterior.

O frontend descarta snapshots/eventos repetidos, revisões antigas e outras consultas. Uma nova instância só entra por recuperação autorizada. Comando com ACK perdido não é reenviado automaticamente; recupera-se o estado antes de liberar novas operações. O servidor limita a uma operação em trânsito por socket e intervalo mínimo de 100 ms entre comandos; não há fila de comandos offline.

## Executar sem banco

```powershell
node scripts/executar-mesa-astral-isolada.js
```

Abrir `http://127.0.0.1:3103/#/atendimento/7` em dois perfis de navegador:

- Cliente fictício: `cliente.demo@exemplo.test` / `demo12345`.
- Tarólogo fictício: `astra@taro.com` / `demo12345`.

O iniciador não lê `.env`, substitui as configurações herdadas neste processo, gera uma chave JWT efêmera, desativa o atendimento financeiro no processo isolado e cria somente uma consulta sintética em memória. O servidor MySQL existente não é reiniciado nem reconfigurado. Encerrar com Ctrl+C. Não usar `npm start` para abrir esta demonstração: esse comando carrega o `.env` normal.

A ativação manual requer simultaneamente `MESA_ASTRAL_DEV=true`, `DATABASE_MODE=memory`, `NODE_ENV=development` ou `test` e `HOST=127.0.0.1`/`localhost`. O padrão é desativado. Configuração incompatível falha ao inicializar; não existe habilitação automática em consultas persistidas.

## Persistência temporária e limites

- Um único processo, sem Redis, banco, arquivo ou histórico durável. Reconexão conserva estado somente enquanto o processo e a mesa existirem.
- Validade fixa de quatro horas desde a criação; limpeza preguiçosa no próximo acesso. Expiração, reinício e encerramento do processo descartam a mesa; o próximo snapshot começa outra instância vazia.
- Até 1.000 mesas em memória. Ao atingir a capacidade, novas mesas são recusadas até haver expiração; mesas válidas não são expulsas silenciosamente.
- Só a tiragem corrente é mantida. Preparar outra apaga a anterior; o encerramento da consulta bloqueia qualquer acesso, e o objeto temporário fica inacessível até a limpeza pelo TTL.
- Nenhuma garantia de entrega durável de broadcast. Snapshot autorizado recupera o estado atual, sem replay de animações antigas. Não há suporte a múltiplas instâncias ou retomada após queda do servidor.
- Esta entrega não valida nem autoriza a mesa sobre consultas MySQL com proteção financeira. A proposta separada descreve a integração e os testes exigidos antes disso.

## Validação

Resultados reais em 14/11/2026:

| Comando | Resultado |
| --- | --- |
| `npm test` | 390 testes passaram; 0 falhas, 0 ignorados. Inclui 17 verificações novas da mesa, com subtestes Socket.IO reais. |
| `node tests/browser/mesa-astral.cjs` | 5 grupos passaram: dois perfis autenticados; chat e mesa juntos; embaralhamento/distribuição/revelação/ampliação; reconexão; 320/390/768 px, movimento reduzido e encerramento. Zero erros JavaScript/CSP/console. |
| `node tests/browser/atendimento-protegido.cjs` | 5 grupos existentes passaram: prontidão, início, tempo confirmado, presença/reconexão, mobile e liquidação pendente/confirmada. Zero erros JavaScript/CSP/console. |
| `node --check` nos módulos alterados/novos e iniciadores | Sintaxe válida. |
| `git diff --check` | Sem erros de whitespace; apenas avisos locais do Git sobre normalização LF/CRLF. |

Os testes padrão usam memória e adaptadores simulados, sem servidor MySQL. O cenário da proteção financeira usa Prisma simulado; não é uma revalidação financeira em banco real. Os testes de navegador usam Edge instalado, HTTP e Socket.IO reais com contas sintéticas. As capturas de desktop/mobile/tablet foram inspecionadas localmente e ficam no diretório temporário informado pelo teste, fora do repositório.

Cobertura nova: permissões para cada ação, tarólogo de outra consulta, cliente/admin/terceiro, revalidação de conta já conectada, seleção de sistema/método, fases e índices inválidos, 100 tiragens sem cartas duplicadas, cartas ocultas sem identidade, revelação sincronizada, eventos identificados e ordenados, duplicação de comandos, colisão de UUID, abas com revisão antiga, nova instância após TTL/reinício, limite de memória, reconexão e consulta finalizada. O ensaio no navegador também confirma que enviar uma mensagem não bloqueia os controles da mesa.

Plano de persistência definitiva: [proposta separada](propostas/mesa-astral-v1/README.md).
