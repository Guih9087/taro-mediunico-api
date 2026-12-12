# Etapa 3.3.1.1-C — resultados MySQL isolado

**APROVADO: oito grupos executados no MySQL real, zero falhas e limpeza confirmada.**
Somente `taromediunico_tempo_validacao` recebeu schema e dados sintéticos.
O banco permanece existente, com onze tabelas de aplicação vazias e o histórico
Prisma preservado. A proteção financeira continua inativa na aplicação principal.

## Preflight e provisionamento reais

Servidor confirmado programaticamente: 127.0.0.1:3307, MySQL 8.4.13, bind local,
sem roles obrigatórias, partial_revokes=0 e log geral desligado. Banco descartável
e contas planejadas estavam ausentes; permissões administrativas verificadas
antes da primeira escrita. Artefatos candidatos/migrations versionados preservados.

Foram criados exclusivamente:

- Banco `taromediunico_tempo_validacao`, utf8mb4/utf8mb4_unicode_ci.
- `taro_tempo_migrate@127.0.0.1`: SELECT, INSERT, UPDATE, CREATE, ALTER, INDEX,
  REFERENCES somente nesse banco. Sem privilégios globais.
- `taro_tempo_teste@127.0.0.1`: SELECT, INSERT, UPDATE, DELETE somente nesse banco.
  Sem privilégios globais; essa conta executou a suíte.

Senhas novas fortes foram geradas somente em memória, não registradas, exibidas
ou retidas. Nenhuma conta preexistente foi alterada. A credencial administrativa
foi digitada localmente em console protegido, sem chat, argv ou `.env`.

## Migrations e estrutura efetivamente verificadas

Uma única tentativa de deploy, com guardião específico e confirmação de destino.
Sem falha parcial, reparo de histórico ou repetição automática de DDL.

| Migration | SHA-256 confirmado no histórico Prisma |
| --- | --- |
| 20261110000000_inicial | f36f1e78142ec70524dbdd0b873e0c6aabf7974f40584e2b64bd322fc15ca086 |
| 20261113000000_atendimento_tempo_v1 | b342e8f695c5658631c4c74771b7979b58839a666e694bf4a6ce94015a747597 |

Ambas registradas como concluídas, sem rollback ou registro de tentativa falha.
Onze tabelas de aplicação + `_prisma_migrations`, todas InnoDB. As quatro novas
tabelas somam 48 colunas e quinze índices, incluindo PKs. Sete novas FKs, dezenove
FKs totais. Dezesseis novos CHECKs, trinta totais, com nomes esperados e ENFORCED=YES.

Colunas, tipos, nulabilidade, defaults, collations, ordem/unicidade dos índices,
destinos das FKs e ações RESTRICT das quatro tabelas novas foram comparados com o
DDL versionado por consultas de metadados. Não se considerou Prisma validate como
prova de CHECK efetivo; houve consulta real ao MySQL e rejeições reais por constraints.

## Oito grupos reais

| Grupo | Resultado e evidência principal |
| --- | --- |
| Integral | APROVADO: 10min confirmados, 3000 centavos cobrados, nenhum movimento de estorno zero. |
| Parcial e replay | APROVADO: 3min, 900 cobrados, 2100 estornados, saldo 9100; repetição mantém o resultado e um estorno. |
| Cancelamento e ausência | APROVADO: devolução integral e preservação do histórico até a limpeza dos próprios testes. |
| CHECKs, FKs e unique | APROVADO: rejeições reais sobre tempo/resultado, presença, intervalo e evento; FK inválida e intervalo duplicado. DML revertido. |
| Rollback financeiro | APROVADO: falhas injetadas após saldo, movimento e evento reverteram transações MySQL reais; intento pendente recuperado sem crédito parcial. |
| Perda de resposta | APROVADO: falha injetada após commit real recuperou resultado confirmado e somente um estorno. |
| Checkpoint/geração | APROVADO: recriação do adaptador recuperou dados persistidos, invalidou presenças anteriores e não cobrou o intervalo offline. |
| Concorrência | APROVADO: duas instâncias Prisma/conexões independentes disputaram finalização/liquidação; resultado idêntico, um estorno e saldo 9975. |

As exceções e a perda de resposta são **injetadas sobre SQL/transações reais**.
A recriação do adaptador não representa interrupção física de Node ou da rede.
Não foram executados testes físicos de crash/rede nem reiniciados serviços MySQL.

## Limpeza e preservação

Cada execução usou UUID próprio e emails sintéticos. O marcador de exclusão por
unique e todos os usuários/movimentos/consultas/presenças/intervalos/eventos do
manifesto foram removidos na ordem de FKs. Não houve DELETE irrestrito, TRUNCATE,
DROP, desativação de FKs ou exclusão do banco.

A limpeza retornou CONFIRMADA e a verificação final exigiu contagem zero nas
onze tabelas de aplicação. Nenhum registro sintético remanescente. Histórico e
estrutura do banco descartável permanecem para inspeção.

Nenhum comando de escrita foi dirigido a dev/shadow: o provisionamento é fechado
para o novo nome e as novas contas só têm privilégios nele. Metadados/índices de
ambos os bancos e histórico Prisma do dev foram fotografados antes/depois e permaneceram iguais.
Não foi realizada uma auditoria integral dos conteúdos das tabelas preexistentes.

Schema ativo, migrations versionadas, guardião normal, dependências e `.env`
permaneceram sem alterações. O Client da aplicação principal continua com sete
modelos; somente o Client temporário de testes possui onze. Não houve ativação
do novo fluxo financeiro, seed, reset, db push, mudança de porta ou serviço.

## Correções e limites

As entradas iniciais falharam localmente antes da conexão MySQL. Causa reproduzida:
`fs.realpathSync` não expande o alias Windows GUILHE~1 para Guilherne. A validação
agora usa `fs.realpathSync.native`, com teste de regressão que falhou antes da
correção e passou depois. O console recebeu título, campos numerados e códigos
sanitizados para falhas anteriores ao preflight. A senha administrativa estava
na categoria correta; não houve redefinição ou tentativa automática de outra senha.

Dez testes locais relacionados aos guardas/entrada passaram. O transporte local
foi validado com credenciais fictícias, sem MySQL. A suíte offline anterior de
266 testes não foi repetida sem necessidade; não se afirma nova aprovação integral.

Pendências: interrupção física de processo/rede, worker real, coordenação entre
processos e ligação conjunta de agendamento/status/JWT/sockets/frontend. Consultas
legadas precisam de decisão própria. Mantêm-se riscos anteriores de corridas
administrativas/desativação/avaliações/chat, equivalência parcial do harness de
segurança e três alertas altos deepmerge-ts. Aplicação no dev requer nova autorização.

Commits de preparação/correção inicial: e8d9b5ccd282bde60c4e1ef1668fd605171f728f e
33aeb9c0f11df186b5f183d9149065c66b3945b7. A correção nativa e este relatório são
registrados no commit final de correção, sem credenciais ou artefatos temporários.
