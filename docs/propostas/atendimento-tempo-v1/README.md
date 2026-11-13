# Proteção financeira TEMPO_V1 — proposta de persistência, não aplicada

Esta entrega implementa o motor isolado. **A sala e os controllers existentes ainda
não usam esse motor; o comportamento financeiro do MySQL não foi modificado.**
Não testar reembolso proporcional com dinheiro/dados persistidos supondo que a
proteção já esteja ativa. A integração depende da segunda fase autorizada.

## Artefatos para aprovação

- `schema.prisma.example`: fragmento com quatro modelos, dois enums e backrelations
  propostas. Não é o schema ativo nem um schema autônomo.
- `migration.sql.example`: DDL de revisão com quatro tabelas, sete FKs e dezesseis
  CHECKs. Não está na pasta de migrations e não foi executado.
- O fragmento foi composto com uma cópia do schema ativo em TEMP e validado pelo
  executor/guardião existente, somente com `validate`, ambiente fictício e rede
  Node bloqueada. Nenhum client foi gerado. Isso **não valida o SQL manual no MySQL**.

`Consulta`, `Usuario`, `MovimentoCarteira`, seus CHECKs, tarifas, contratos e
histórico existentes são preservados. Não adicionar coluna obrigatória às tabelas
existentes nem inventar tempos para consultas legadas. As backrelations propostas
no Prisma não acrescentam colunas às tabelas antigas.

## Modelo e integridade

| Registro | Responsabilidade |
| --- | --- |
| `AtendimentoConsulta` | Um por consulta; política, snapshots imutáveis do contrato/débito, revisão, relógio confirmado, estado e resultado único da liquidação. |
| `PresencaAtendimento` | Uma sessão interna por aba/conexão, vinculada ao usuário e papel; prontidão, sequência, prazo e geração do processo. Várias sessões do mesmo papel continuam sendo um participante. |
| `IntervaloAtendimento` | Segmentos fechados e confirmados, positivos, ordenados por consulta. O segmento aberto usa início/cursor no atendimento. |
| `EventoAtendimento` | Eventos com sequência única por consulta e chave hash única; ator opcional para ações do sistema. `publicadoEm` permite entrega posterior às telas, após commit. |

SQL exige InnoDB, DATETIME(3), contrato e cálculo local coerentes, tempo dentro do
contratado, soma cobrado+estorno igual ao débito, faixas de inteiros e estados/nulos
consistentes. Hashes têm comparação ascii_bin; nenhuma FK textual depende deles.
Presenças não admitem ADMIN. FKs usam RESTRICT; CHECKs não envolvem colunas de FK.

Continuam exigindo transação na aplicação: participante realmente vinculado à
consulta, snapshots iguais ao contrato e débito original, não sobreposição dos
intervalos, soma dos intervalos/cursor igual ao acumulado, limite de quatro sessões
por papel, monotonicidade de sequências e imutabilidade do resultado terminal.
CHECKs não fazem comparações entre linhas, não consultam o relógio atual e não
impedem sozinhos alterações posteriores de valores válidos.

O vínculo do movimento de estorno deve apontar para o mesmo cliente/consulta,
tipo e valor da liquidação; não pode existir quando o estorno é zero. Essas
verificações também são transacionais. Mantém-se a unicidade existente
`(idConsulta,tipo)` e a chave `consulta:{id}:estorno`, sem criar crédito arbitrário,
novo tipo financeiro, estornos incrementais ou alterar o débito original.

## Regras executáveis desta fase

`src/services/atendimento/motor.js` não importa Prisma, controllers, servidor,
JWT ou `.env`; não abre sockets, não cria timers e não movimenta carteiras.
Recebe contrato/débito do servidor e um relógio injetável. É síncrono; não é um
substituto de lock/transação no banco. `atualizar()` e os comandos processam os
prazos em ordem cronológica, mesmo se o chamador acordar atrasado.

- AGUARDANDO: nenhuma cobrança. Prontidão e presença de ambos não autorizam o
  início sozinhas; o tarólogo precisa iniciar, a partir do horário contratado.
- EM_ATENDIMENTO: acumula somente até a menor confirmação vigente entre os dois
  papéis. Não usa a validade futura da sessão para presumir atendimento prestado.
- PAUSADO: perda da última presença pronta de qualquer papel interrompe o segmento.
  A retomada antes de 60s abre outro segmento no instante atual, sem retroagir.
- ENCERRADO: corte e resultado financeiro congelados. Tolerância vencida encerra
  com `INTERRUPCAO_PROLONGADA`; não há retomada tardia ou extensão do horário.
- Após cinco minutos sem início: `AUSENCIA_TAROLOGO`, `AUSENCIA_CLIENTE`,
  `AUSENCIA_AMBOS` ou `NAO_INICIADO` se ambos estavam prontos, mas o profissional
  não iniciou. Todos têm tempo zero e devolução integral, sem multa ao cliente.
- Duração contratada/fimPrevisto encerram no primeiro limite; em empate com outros
  prazos, o fim da reserva prevalece. Não se ultrapassa a agenda seguinte.
- Cancelamento antes do início conserva devolução integral. Finalização manual
  exige tarólogo participante e atendimento iniciado, inclusive quando pausado.

Uma presença expira após **15s sem confirmação**, parâmetro técnico explícito
desta política. O adaptador futuro deve solicitar confirmações a cada no máximo
5s. Aos 15s a sessão expirada é invalidada, exigindo nova entrada e prontidão;
a tolerância de 60s começa na perda observada/expiração. A cauda desde a última
confirmação bilateral não é cobrada. Nenhum mecanismo detecta instantaneamente
uma queda física ainda não observada pelo servidor.

O lote de confirmações é uma operação **interna do servidor**, com um contexto
autenticado verificado para cada sessão. Não expor um array de identidades ao
navegador. No instante exato de fimPrevisto, um checkpoint bilateral válido pode
confirmar o último intervalo antes do corte; sem essa evidência, o restante não é
cobrado. Uma única confirmação não prova a presença do outro participante. O
arredondamento é feito uma única vez, depois de somar os milissegundos confirmados,
com multiplicação/divisão BigInt e resultados inteiros em centavos.

O relógio deve ser fonte de tempo do servidor: regressão causa recusa, sem crédito
ou cálculo negativo. Na integração, usar uma fonte coerente entre processos,
guardar UTC e converter somente na apresentação. O relógio visual do navegador
não terá autoridade sobre o cálculo.

## Contrato do adaptador autenticado

1. Revalidar JWT, conta ativa/aprovação e vínculo antes de cada comando.
2. Extrair somente `{ id, tipo }` do usuário autenticado; não copiar identidade do
   body. Guardar o handle da sessão no socket/contexto interno, associado à consulta.
3. Aceitar somente campos previstos. Sequência crescente evita replay/atraso na
   mesma sessão; sessão antiga/revogada não pode confirmar uma nova conexão.
4. Iniciar/finalizar/cancelar com revisão esperada. Resultados terminais repetidos
   retornam o mesmo corte/valores; uma revisão antiga não encerra um atendimento
   ainda ativo que já passou por outras transições.
5. Saída de sala, mudança de consulta, bloqueio, expiração JWT e desconexão devem
   revogar a presença correspondente. Uma aba sair não apaga outra aba válida.
6. Limitar frequência de comandos; não registrar JWT, senhas ou conteúdo de chat
   nos eventos financeiros. IDs, papel, instantes e motivos bastam para auditoria.

O snapshot bruto contém handles internos e eventos para o repositório/testes;
não devolvê-lo diretamente por HTTP/Socket.io. Publicar DTO mínimo com estado,
tempo confirmado, motivo, revisão e valores, sem lista interna de sessões/eventos.

## Liquidação e concorrência da segunda fase

O adaptador MySQL ainda precisa ser implementado e testado. Fluxo proposto:

1. Sob lock/versionamento da consulta e do atendimento, fechar o intervalo,
   persistir corte e resultado imutável e marcar ENCERRADO/PENDENTE. A sala deve
   impedir novas interações nesse estado, mesmo antes da conclusão financeira.
2. Outra transação Serializable lê o resultado e o débito original. Para estorno
   positivo, incrementa saldo com limite INT32, cria o movimento único e vincula-o.
   Registra conclusão, evento e status FINALIZADO (se iniciou) ou CANCELADO (se
   não iniciou), atomicamente. Estorno zero não cria movimento.
3. Uma falha na segunda transação conserva o corte PENDENTE; não retoma contagem,
   não perde o crédito devido e não anuncia sucesso. Worker repete o mesmo intento.
4. P2002 exige ler o resultado vencedor e comparar cliente/consulta/valor/chave,
   nunca presumir sucesso. P2034 permite retry limitado do mesmo comando. Perda
   de resposta após commit recupera o resultado persistido, sem creditar de novo.

Todas as operações da consulta, inclusive timers, presenças e cancelamento,
devem usar a mesma disciplina de lock/CAS, com ordem estável e transações curtas.
Não segurar transação aberta durante o atendimento. `AGENDAR_V1` permanece
específico do agendamento; não reutilizar sua interpretação de payload/HTTP 201
para liquidação. A chave e o registro único do atendimento controlam este fluxo.

No reinício, validar checkpoints, soma/ordem dos intervalos, débito e política;
invalidar sessões da geração antiga; conservar somente tempo confirmado persistido;
pausar sem cobrar a indisponibilidade e processar os prazos já vencidos. Uma
consulta EM_ANDAMENTO não pode virar um motor novo vazio. **A hidratação durável
ainda não faz parte deste módulo**: o construtor aceita apenas consultas AGENDADO.
Contagens em memória desta fase não sobrevivem ao encerramento do processo.

Depois de commit, usar os eventos persistidos para notificar a sala. A entrega
pode se repetir; consumidores deduplicam pela sequência. Polling/HTTP recupera
o estado quando uma notificação se perder. Sem novas dependências ou serviços
nesta fase; múltiplos processos exigirão coordenação explícita de presença/worker.

## Ativação e manutenção da migration

1. Aprovar esta proposta e definir a recuperação das consultas legadas/ativas.
   Não inferir tempo histórico a partir de `atualizadoEm` ou mensagens.
2. Com autorização separada, compor schema e gerar uma NOVA migration pelo
   guardião. Revisar diff exclusivamente aditivo, nomes e CHECKs manuais.
3. Validar em MySQL isolado os quatro CREATEs, sete FKs, dezesseis CHECKs ENFORCED,
   índices, collations e cenários concorrentes antes de aplicar no dev.
4. Implementar o adaptador/hidratação/worker e a integração autenticada. Ativar a
   política somente para consultas com registro de atendimento e política definidos;
   decidir explicitamente o destino das consultas legadas antes da ativação.
5. Integrar frontend: prontidão, presença, tempo confirmado, pausa, motivo de
   término, liquidação pendente/concluída e atualização de saldo/consultas.

Em migrations futuras, preservar os CHECKs e collations manuais deste roteiro e
da migration inicial. Diff Prisma não comprova presença/efetividade dos CHECKs;
conferir SHOW CREATE/information_schema e testes reais depois de autorização.
Não alterar a migration já aplicada, não executar seed ou corrigir saldos por SQL.

## Testes e limites

A fixture `tests/fixtures/atendimento-memory.cjs` guarda somente dados sintéticos
próprios. Serializa chamadas em Promise e faz cópia/commit da carteira simulada;
injeta rollback antes de commit e perda de resposta após commit. Não substitui o
backend memory ativo nem prova transações/locks do MySQL. O resultado separado
CONCLUIDA da fixture representa confirmação do repositório; o motor conserva seu
intento PENDENTE imutável, sem alegar que uma movimentação financeira ocorreu.

Testes cobrem integral, parcial, ausências, prontidão, abas, sequências, entrada
expirada, pausas/reconexão, fim da reserva, arredondamento, limites, cortes repetidos,
rollback e concorrência simulada. Nenhum teste novo usa MySQL simulado/real; os
testes MySQL simulados anteriores apenas compõem a regressão offline.

Pendentes para a fase seguinte: hidratação/reinício real, quedas entre commits,
concorrência em conexões independentes, limites de carteira, cancelamento versus
finalização/worker, preservação de CHECKs reais, vínculo e unicidade do estorno,
interações com bloqueios/desativação e observabilidade de liquidações pendentes.
Preservadas as pendências anteriores de corridas administrativas/avaliações/chat,
equivalência parcial do harness de segurança e três alertas altos deepmerge-ts.
