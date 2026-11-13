# Etapa 3.3.1.1-A — motor isolado de proteção financeira

Marco independente: regras de presença/tempo e cálculo proporcional implementados
em módulos novos, sem alterar o comportamento da sala, carteira, API ou MySQL atuais.
**A proteção ainda não está ativa nas consultas reais.** Nenhum dado persistido foi
modificado; não houve conexão MySQL, migration, seed, reset ou db push nesta etapa.

## Implementação

- `src/services/atendimento/motor.js`: máquina síncrona de estados, relógio injetável,
  sessões por identidade/papel, prontidão, confirmações, expiração, pausas/retomadas,
  corte de tempo, motivos de encerramento, eventos e snapshots imutáveis.
- `src/services/atendimento/liquidacao.js`: cálculo inteiro em centavos/ms com BigInt,
  validação do contrato/débito e arredondamento único após acumular intervalos.
- `tests/fixtures/atendimento-memory.cjs`: repositório financeiro sintético separado,
  fila de comandos, commit/rollback simulados e recuperação de resposta perdida.
- `tests/atendimento-protecao.test.js`: 29 testes com relógio controlado; sem banco.
- `docs/propostas/atendimento-tempo-v1/`: README técnico, fragmento de schema e DDL
  `.example` para aprovação. Nenhum arquivo novo em `prisma/migrations`.

Não há importação do novo motor pelos controllers, rotas, sockets ou frontend.
Ele não autentica JWT nem recebe diretamente payloads de rede. O futuro adaptador
deve revalidar a identidade/status e extrair o contexto autenticado antes de chamá-lo.

## Política executada

Início após horário agendado, comando do tarólogo e prontidão dos dois. Estados:
AGUARDANDO, EM_ATENDIMENTO, PAUSADO e ENCERRADO. Soma somente tempo confirmado pelos
dois papéis, sem cobrança de espera, intervalos desconectados ou pausas.

Sessões são internas e têm validade técnica de 15s, com confirmações propostas a
cada no máximo 5s na integração. Perder a última sessão pronta de um papel pausa;
a cauda ainda não confirmada não é cobrada. Reconexão antes de 60s abre novo
intervalo, sem retroagir; aos 60s encerra por interrupção prolongada. Múltiplas
abas não duplicam participantes nem tempo. Presença técnica não comprova qualidade
da prestação; o servidor só calcula a partir da evidência disponível.

Ausência de qualquer participante aos cinco minutos encerra sem multa e com
devolução integral quando não houve início. Ambos ausentes e falta de início com
ambos prontos têm motivos próprios. Limite contratado/fimPrevisto encerram no
primeiro prazo; avaliações tardias dos timers processam os limites cronologicamente.
Cancelamento antes de iniciar conserva devolução integral.

Exemplo aprovado em teste: 10min a 300 centavos/min, encerrados após 180000ms
confirmados: cobrado=900, estorno=2100. Nenhum valor original da consulta é alterado.

O corte/resultados ficam congelados como PENDENTE. A fixture confirma CONCLUIDA
somente junto ao commit de saldo e movimento; estorno zero não cria registro.
Falhas anteriores ao commit revertem a carteira inteira, conservando o corte.
Repetição e perda de resposta recuperam o mesmo resultado, sem novo crédito.

## Validações reais desta fase

- `npm run test:offline`: **241 testes aprovados**, zero falhas, ignorados ou
  cancelados; 29 são novos. Inclui seis sequências determinísticas de presença
  para verificar soma/não sobreposição de intervalos e limites financeiros.
- Novos cenários: integral, término antecipado, ausências, início antecipado
  recusado, prontidão, permissão, abas, sequências atrasadas, campos forjados,
  expiração, pausas, reconexão na borda de 60s, fimPrevisto, arredondamento,
  INT32, relógio regressivo, cancelamento e resultados imutáveis.
- Fixture: 12 finalizações concorrentes simuladas, automático versus manual,
  rollback em três pontos, resposta perdida depois do commit, débito inconsistente
  e limite de carteira. São simulações locais, não locks/transações reais MySQL.
- `npm run check`, sintaxe dos quatro arquivos JS/CJS e verificações de diff
  aprovados.
- Schema proposto composto com cópia do ativo em TEMP: `validate` offline aprovado
  pelo executor/guardião existente, sem geração de client, ambiente fictício e
  rede Node bloqueada. Temporário removido; schema ativo preservado.
- Inspeção estática do SQL proposto: quatro tabelas, sete FKs, dezesseis CHECKs,
  nomes de constraints únicos e dentro do limite. **SQL não executado/validado
  no MySQL; não se afirma que os CHECKs foram aplicados.**

## Segunda fase e limites

Aprovar schema/DDL e recuperação das consultas legadas; preparar uma migration
nova pelo guardião, sem alterar a inicial. Implementar repositório MySQL com
locks/CAS, hidratação de checkpoints, invalidação de presenças após reinício,
worker de prazos/liquidações e notificações após commit. Só depois integrar JWT,
Socket.io, controllers e frontend com prontidão, pausa e resumo financeiro.

O motor desta fase não tem hidratação durável, timers próprios ou coordenação
entre processos. Não criar um motor vazio para retomar consultas em andamento:
o construtor exige AGENDADO. O funcionamento visual/mensagens existentes foi
preservado, mas a nova proteção não foi validada no navegador ou MySQL real.

Testes futuros MySQL precisam provar rollback, concorrência em conexões distintas,
vínculo/uniquidade do estorno, CHECKs reais e recuperação de falhas/reinício com
dados isolados e autorização separada. Riscos anteriores de corridas administrativas,
desativação/avaliações/chat, equivalência parcial do harness de segurança e os três
alertas altos deepmerge-ts permanecem pendentes. Sem dependências novas ou push.
