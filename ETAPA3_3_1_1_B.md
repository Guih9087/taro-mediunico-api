# Etapa 3.3.1.1-B — preparação da persistência e integração

Marco preparado para revisão/commit, com integração **inativa**. Nenhuma conexão,
consulta, DDL ou movimentação real MySQL foi executada nesta etapa. Não houve
migrate, db push, reset, seed, instalação de dependências ou alteração de serviços,
portas, credenciais ou `.env`.

## Banco preparado

Nova migration: `prisma/migrations/20261113000000_atendimento_tempo_v1/migration.sql`.
Exclusivamente aditiva: quatro CREATE TABLE, sete FKs RESTRICT, dezesseis CHECKs
ENFORCED e quinze índices incluindo quatro PKs. Total de 48 colunas novas.
Nenhuma das sete tabelas anteriores é alterada e não há DML/backfill/triggers.

| Tabela | Colunas | Relações e finalidade |
| --- | --- | --- |
| AtendimentoConsulta | 23 | PK/FK Consulta; uma liquidação por consulta; FK opcional única MovimentoCarteira. Política, contrato copiado, estado/revisão, geração, tempo confirmado e corte/resultado. |
| PresencaAtendimento | 10 | FKs atendimento e Usuario; sessões internas em hash, identidade/papel, geração, prontidão, sequência e validade/revogação. Sem JWT. |
| IntervaloAtendimento | 6 | FK atendimento; ordem única por consulta, limites e motivo. Segmentos confirmados, sem exclusão no cancelamento. |
| EventoAtendimento | 9 | FKs atendimento e ator opcional; sequência única por consulta, hash único, dados mínimos e marcador de publicação posterior ao commit. |

InnoDB, DATETIME(3), FKs Int compatíveis com as tabelas existentes. Hashes e gerações
ascii_bin, sem FKs textuais. Índices explícitos cobrem as dependências referenciais.
CHECKs só em colunas locais sem FKs; cálculos usam inteiros com promoção para
BIGINT quando necessário. Constraints novas não colidem com as da inicial.

`prisma/atendimento.schema.prisma` é o candidato completo com onze modelos.
**O schema ativo e o client gerado continuam com sete**; não foram substituídos.
As backrelations propostas não introduzem colunas nas tabelas antigas. Migration
inicial e migration_lock.toml preservados.

## Serviços e recuperação

- `checkpoint.js`: valida política, contrato/débito, estados, presença, sequência
  de eventos, intervalos e acumulado. Rejeita snapshots adulterados/inconsistentes.
- `motor.js`: hidrata checkpoints, preserva o corte/valores e invalida presenças de
  outra geração no reinício, sem cobrar o período offline. Mantém comportamento
  isolado anterior para motores novos. Não cria motor vazio para atendimento antigo.
- `persistencia.js`: mapeia Prisma/checkpoint, grava presenças, intervalos/eventos
  e confirma estado/revisão. Guarda hashes internos, sem tokens. DTO público mínimo.
- `servico-persistente.js`: factory desabilitada por padrão, sem client global,
  rotas, timers, listeners ou conexão automática. Recebe o client do guardião.

Transações Serializable com retry P2034 existente, lock parametrizado na Consulta
e CAS no atendimento. Todas as futuras entradas deverão seguir essa disciplina.
Finalizações concorrentes convergem para um corte imutável; liquidações concorrentes
para uma confirmação única. O lock real ainda precisa ser validado no MySQL.

Primeira transação congela tempo/resultado PENDENTE. Segunda transação valida o
débito e confirma saldo, estorno positivo, resultado, evento e status da consulta
atomicamente. Estorno zero não gera movimento. Não modifica valor/tarifa original.
P2002 não presume sucesso; conflitos de débito/estorno/estado bloqueiam o crédito.
Falha antes de commit reverte tudo; perda de resposta permite confirmação por
leitura, sem crédito duplicado. Pendências têm recuperação paginada e não somem
quando uma carteira atinge seu limite.

Cancelamento antes de iniciar devolve integralmente; após início não permite
transformar atendimento prestado em cancelamento integral. Presenças são revogadas;
atendimento, intervalos, eventos e movimentos permanecem. Nenhuma exclusão física.

Novos atendimentos deverão ser registrados dentro da transação de agendamento,
depois do débito e com marco da política. Agendamento/idempotência/estorno atuais
não foram alterados. Legado sem atendimento retorna necessidade de revisão, sem
backfill ou inferência de tempo por mensagens/atualizadoEm.

## Arquivos

- `prisma/atendimento.schema.prisma`
- `prisma/migrations/20261113000000_atendimento_tempo_v1/migration.sql`
- `src/services/atendimento/checkpoint.js`
- `src/services/atendimento/persistencia.js`
- `src/services/atendimento/servico-persistente.js`
- `src/services/atendimento/motor.js`
- `tests/fixtures/atendimento-prisma-fake.cjs`
- `tests/atendimento-persistencia.test.js`
- `tests/atendimento-migration.test.js`
- `tests/integridade-offline.test.js`: expectativa passou a exigir exatamente as
  duas migrations; verificações originais da inicial/client de sete modelos mantidas.
- `docs/propostas/atendimento-tempo-v1/README.md`
- `docs/propostas/atendimento-tempo-v1/schema.prisma.example`
- `docs/propostas/atendimento-tempo-v1/migration.sql.example`
- Este relatório.

## Validação

Suíte offline completa: **266 testes aprovados**, zero falhas, ignorados ou
cancelados. São 25 novos: 19 com driver Prisma/MySQL simulado, um de checkpoint em
memória, um de bloqueio da integração inativa e quatro de compatibilidade estática
schema/DDL e ausência de ligação dos módulos nos fluxos ativos.

Cobertura nova: integral/parcial; cancelamento; ausência; transições; checkpoint;
reinício simulado antes/depois dos prazos; contas bloqueadas/terceiros; limites de
carteira; rollback em cinco pontos; P2034; P2002; respostas perdidas tanto do corte
quanto da liquidação; recuperação de pendências; disputa cancelamento/finalização;
oito finalizações e oito liquidações concorrentes simuladas, com um único crédito.

`npm run check`, sintaxe e verificações de diff aprovados. Schema ativo e candidato
validados via `validate` do executor/guardião existente em TEMP, ambiente fictício
e rede Node bloqueada. Temporários removidos; sem geração de client.

Validações reais realizadas: execução local dos testes, sintaxe e Prisma validate
offline. **Não há validação real MySQL, aplicação de CHECKs, lock/deadlock real,
reinício físico do servidor ou integração visual desta nova proteção.** O driver
simulado serializa em uma fila; isso não prova comportamento do InnoDB.

## Próxima autorização e riscos

O README da proposta contém o procedimento futuro: revisar/aprovar legados e SQL;
promover o candidato em alteração autorizada; validar/gerar client pelo executor;
aplicar somente via `npm run db:deploy` protegido, com contexto temporário seguro
da conta migradora; verificar estrutura/histórico; testar MySQL isolado e só então
ativar todas as entradas conjuntamente.

Não usar o lançador Deploy-Inicial para a segunda migration. Preparar/revisar o
lançador interativo seguro correspondente antes da aplicação, sem senha no chat,
linha de comando, arquivo ou `.env`. Não executar nenhum desses passos nesta etapa.

Ainda dependem de implementação/validação: ligação ao agendamento/status,
revogação por JWT/bloqueio, worker de prazos/recuperação, notificações após commit,
interface de prontidão/tempo/liquidação e harness real com limpeza das quatro
tabelas. Um caminho antigo de status não pode permanecer independente ao ativar
a proteção. Consultas legadas exigem decisão específica.

Um processo ativo por geração; escala horizontal exige coordenação adicional.
Presença técnica não comprova qualidade do atendimento. CHECKs manuais e collations
devem ser preservados em futuras migrations e comprovados em MySQL autorizado.
DDL parcial deve ser inventariado, sem repetição ou correção destrutiva automática.
Permanecem as pendências anteriores de corridas administrativas/desativação/
avaliações/chat, equivalência parcial do harness e três alertas altos deepmerge-ts.
