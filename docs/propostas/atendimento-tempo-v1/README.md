# Atendimento TEMPO_V1 — preparação inativa da persistência

A Etapa A implementou o motor isolado; a Etapa B prepara checkpoint, repositório,
serviço e migration. **A proteção continua inativa na API e na sala atuais.**
Não testar reembolso proporcional no dev supondo que a integração já foi ligada.
Nenhum MySQL foi acessado ou alterado nesta preparação.

## Arquivos de banco

- Migration preparada: `prisma/migrations/20261113000000_atendimento_tempo_v1/migration.sql`.
- Schema completo candidato: `prisma/atendimento.schema.prisma`, com onze modelos.
- Schema ativo: `prisma/schema.prisma`, continua com sete modelos, sem alterações.
- `schema.prisma.example` é o fragmento revisável; `migration.sql.example` acompanha
  o DDL versionado. Nenhum desses exemplos é carregado pela API.
- Migration inicial e `migration_lock.toml` permanecem intactos.

A nova migration cria somente quatro tabelas: **48 colunas, 15 índices incluindo
PKs, sete FKs RESTRICT e dezesseis CHECKs ENFORCED**. Não há DML, backfill, triggers,
mudanças de privilégios, DROP ou alteração das sete tabelas existentes.
Os schemas ativo e candidato foram validados offline pelo guardião em TEMP, com
ambiente fictício e rede Node bloqueada. **Isso não valida os CHECKs no MySQL.**

| Tabela | Colunas | Relações e unicidade |
| --- | --- | --- |
| AtendimentoConsulta | 23 | PK/FK para Consulta: um atendimento e um resultado por consulta. FK opcional/única para MovimentoCarteira confirma um único estorno. |
| PresencaAtendimento | 10 | FKs para atendimento e Usuario. ID interno aleatório em SHA-256, nunca JWT; papel, sequência, geração do processo, prontidão e validade. |
| IntervaloAtendimento | 6 | FK para atendimento; ordem única por consulta, início/fim e motivo. Segmentos positivos, sem exclusão posterior. |
| EventoAtendimento | 9 | FKs para atendimento e ator opcional. Sequência única por consulta e hash único; JSON mínimo e marca de publicação posterior ao commit. |

Todos usam InnoDB e DATETIME(3). Hashes/gerações têm comparação ascii_bin. Índices
explícitos já cobrem as dependências das FKs; nenhuma FK textual depende das
collations dos identificadores. CHECKs somente em colunas locais sem FKs.

SQL garante faixas monetárias/temporais, contrato copiado coerente, estados/nulos
consistentes e cálculo final em centavos. Aplicação ainda garante: vínculo real do
participante, snapshots iguais à consulta/débito, sequência de eventos, intervalos
sem sobreposição e soma igual ao acumulado, movimento da mesma consulta/cliente,
ausência de movimento zero, disciplina de locks e imutabilidade do resultado.
CHECKs não consultam outras linhas e não tornam um valor válido imutável sozinhos.

## Serviço preparado, sem ativação

`criarServicoPersistente` recebe o client já obtido pelo guardião. Não cria
PrismaClient, não importa `db/client`, não carrega `.env`, não instala rotas,
listeners ou timers. `habilitado=false` é o padrão; operações recusam antes de
acessar qualquer delegate. O client atual de sete modelos também não satisfaz os
pré-requisitos da integração habilitada.

O futuro bootstrap precisará fornecer `habilitado:true`, um marco de início da
política e uma geração UUID única por processo. Não gerar uma geração por request.
O marco não é um backfill: registro de atendimento só ocorre no novo agendamento,
após o débito, **dentro da mesma transação existente**. Replay idempotente conserva
o registro. Consulta sem atendimento não é inicializada implicitamente.

- `registrarNovaEmTransacao(tx, consulta)`: ponto de integração futura do agendamento.
- `comandar(...)`: abre sessão interna, prontidão, presença, saída, início,
  finalização/cancelamento ou atualização de prazos. Revalida vínculo e conta na
  transação; transportes ainda precisam verificar JWT e derivar o ator autenticado.
- `CHECKPOINT_PRESENCAS`: lote exclusivamente interno com contexto autenticado de
  cada sessão. Nunca aceitar um array de identidades enviado pelo navegador.
- `liquidar(id)`: somente atendimento já encerrado/PENDENTE; confirma o débito,
  valida o resultado congelado e efetiva a carteira uma única vez.
- `recuperarPendentes(limite, aposId)`: lote limitado e paginado por ID; falhas
  permanecem pendentes e são identificadas sem detalhes privados. O worker futuro
  deve avançar o cursor, inclusive sobre falhas, e iniciar novo ciclo depois.

Essas funções são internas, não endpoints de crédito. Não mapear genericamente o
body do navegador para o serviço. Derivar `{id,tipo}` do JWT revalidado, vincular o
handle ao socket e revogar presença em desconexão, mudança de sala, bloqueio e
expiração. O backend atual permanece inalterado até a autorização de ativação.

O DTO público não inclui sessões/checkpoints, JWT ou históricos internos.
Handles em SHA-256 identificam sessões e não substituem autorização. Os eventos
guardam IDs, papéis, instantes, motivos e valores; não conteúdo de chat/credenciais.

## Tempo, persistência e reinício

Mantidas as regras TEMPO_V1: início no horário e com prontidão de ambos; só tempo
bilateral confirmado; pausa imediata na perda observada; reconexão antes de 60s
sem cobrança do intervalo; ausência após cinco minutos sem multa; encerramento
na duração contratada/fimPrevisto, o primeiro. Presença técnica expira em 15s;
confirmar a cada no máximo 5s. A cauda sem evidência bilateral não é cobrada.

O motor agora aceita checkpoint validado. Valida política, contrato/débito, estados,
presenças, sequência/eventos e soma/ordem dos intervalos. Uma consulta em andamento
nunca vira um motor vazio. Um checkpoint bilateral no instante exato de fim pode
confirmar o último segmento antes do corte; hidratar não consome esse prazo antes
do comando correspondente. Todos os tempos vêm do relógio do servidor.

O atendimento também guarda `geracaoProcesso`. Na troca de geração, presenças
antigas são revogadas e o segmento fecha no cursor já persistido; não é acumulado
tempo até o novo relógio. O motor pausa desde o último checkpoint e processa os
prazos vencidos no comando de atualização. Não cobra indisponibilidade do processo.
Relógio regressivo ou checkpoint inconsistente causa recusa/revisão.

A recuperação está preparada e testada em memória/driver simulado. Ainda faltam
worker real, coordenação do ciclo de vida do processo e notificações persistidas.
O desenho atual exige um processo ativo por geração; dois processos com gerações
diferentes seriam tratados como reinício e não constituem suporte a escala horizontal.

## Corte e liquidação

Toda operação usa transação Serializable/retry P2034 existente. Lock parametrizado
na Consulta antecede leitura/CAS do atendimento e alteração da carteira. Todas as
rotas e workers da futura integração deverão respeitar essa disciplina; manter
algum caminho antigo alterando o status independentemente seria inseguro.

1. Persistir encerramento, intervalos/eventos e resultado PENDENTE sob lock/CAS.
   A contagem fica congelada e a sala deve impedir novas interações.
2. Outra transação valida o corte/débito. Incrementa saldo condicionado ao INT32,
   insere estorno positivo, confirma vínculo/marca CONCLUIDA e atualiza status da
   consulta atomicamente: FINALIZADO se iniciou, CANCELADO se não iniciou.
3. Estorno zero não cria movimento. Preserva-se `Consulta.valorCentavos`, tarifa
   contratada, débito original, chave `consulta:{id}:estorno` e unique consulta/tipo.
4. Falha anterior ao commit reverte tudo; corte permanece PENDENTE. Falha depois
   do commit permite somente leitura de confirmação. Repetições retornam o mesmo
   resultado; P2002 não é sucesso implícito e um estorno conflitante exige revisão.

Cancelamentos guardam atendimento, eventos, intervalos e presenças revogadas;
não apagam histórico. Antes do início conservam devolução integral. Após início,
o cliente não pode transformar um atendimento prestado em cancelamento integral.
Liquidação falha por limite de carteira fica pendente, sem descartar dívida.
`AGENDAR_V1` e as funções financeiras ativas não foram generalizadas/modificadas.

## Legados e futura aplicação autorizada

Sem backfill automático. As consultas existentes ficam sem registro TEMPO_V1;
o novo serviço recusa esses IDs com indicação de revisão. Não reconstruir tempo
por mensagens/atualizadoEm, não reembolsar retroativamente sem decisão específica.
Definir o destino de consultas agendadas/ativas antes de ligar a política.

Comandos previstos **somente numa etapa autorizada**, nunca nesta entrega:

1. Revisar/aprovar migration e plano para legados. Promover o candidato a schema
   ativo em uma alteração de código autorizada e coordenar geração/deploy/reinício.
2. `npm run db:validate:offline` e `npm run db:generate:offline` pelo executor
   existente; gerar o client somente com o schema aprovado no caminho ativo.
3. `npm run db:deploy`, exclusivamente pelo guardião, em contexto temporário da
   conta de migration local. Esse comando aplica as migrations pendentes; não o
   executar com `.env` da API nem reutilizar o lançador específico Deploy-Inicial.
   Antes da aplicação, preparar/revisar entrada interativa segura para a segunda
   migration, sem registrar senhas/URLs ou alterar `.env`.
4. Conferir o histórico/checksum, quatro novas tabelas, sete FKs, dezesseis CHECKs
   realmente ENFORCED, índices/collations e preservação das sete tabelas antigas.
5. Estender o harness MySQL com dados sintéticos e limpeza dos quatro modelos;
   validar concorrência/reinício/rollback reais. Só depois ligar agendamento,
   status, revogações, sockets, worker e frontend em conjunto.

Prisma validate não valida SQL manual. Migrations futuras devem conservar os
CHECKs/collations deste DDL e da inicial, com revisão SQL e verificação real após
autorização. Não executar migrate dev, reset, db push, seed ou DROP para recuperar
falhas. Uma aplicação DDL parcial deve ser inventariada, sem repetição/correção
automática. Nenhuma aplicação foi tentada nesta etapa.

Pendências: locks/concorrência e CHECKs reais; heartbeat/revogação em condições de
rede, clocks entre processos, notificações após commit, recuperação de geração
real e observabilidade de pendências. Permanecem os riscos anteriores de corridas
administrativas/desativação/avaliações/chat, equivalência parcial do harness de
segurança e três alertas altos deepmerge-ts. Sem novas dependências ou push.
