# Etapa 2.6.3 — consolidação offline

> Histórico desta etapa. As correções da auditoria e a substituição segura dos testes antes excluídos estão registradas em [ETAPA2_6_3_C.md](ETAPA2_6_3_C.md). A suíte atual executa sem filtros; a migration continua não aplicada.

Schema consolidado, código adaptado e primeira migration preparada **somente para revisão**. Nenhum acesso ao MySQL, aplicação de SQL, seed, alteração de ambiente ou commit foi realizado. Base: HEAD `bdc04c82d07ff682cbf6862d8bd23f21436c9cdc`, Git inicialmente limpo. Os quatro artefatos da Etapa 2.6.2 foram lidos e comparados antes da implementação; os originais temporários foram preservados.

## A. Arquivos criados e modificados

| Arquivo | Alteração |
|---|---|
| `prisma/schema.prisma` | Seis modelos preservados; OperacaoIdempotente, tarifa aplicada, índices, chave obrigatória e FKs Restrict |
| `prisma/migrations/20261110000000_inicial/migration.sql` | Única migration inicial; DDL gerado offline e restrições manuais integradas |
| `prisma/migrations/migration_lock.toml` | Provider mysql |
| `scripts/prisma-offline.js` | Entrada limitada a validate, generate e diff de arquivos, pelo guardião existente |
| `scripts/prisma-local.js` | Logger opcional no executor, mantendo validação de destinos, versão e ambiente congelado |
| `src/utils/limites.js` | Limites financeiros, INT32 e datas compartilhados |
| `src/utils/agendamento.js` | Validação de calendário, fuso, duração, início e fim |
| `src/utils/validacao.js` | ID limitado a INT32 e moeda protegida contra overflow, inclusive com teto configurável maior |
| `src/services/agendamento.service.js` | Transação de agendamento, preço e snapshot da resposta |
| `src/services/idempotencia.service.js` | Identidade, reserva, replay e recuperação após disputa/falha |
| `src/services/carteira.service.js` | Cálculo de preço e estorno condicionado, com conferência do débito original |
| `src/controllers/mysql/consultas.controller.js` | Controller de agendamento delega a serviços; cancelamento usa serviço financeiro |
| `src/db/helpers.js` | Mensagens para unique, integridade e limites, sem detalhes SQL nesses erros |
| `src/swagger.json` | Header opcional e novos conflitos/indisponibilidade documentados |
| `tests/fixtures/prisma-agendamento-fake.cjs` | Simulador transacional em memória com falhas injetadas |
| `tests/idempotencia.test.js` | Contrato público, replay, disputa, recuperação e rollback simulados |
| `tests/integridade-offline.test.js` | IDs, datas, limites, estorno e verificação estrutural da migration |
| `package.json` | Comandos de validação/geração/diff e testes offline |
| `README.md` e `ETAPA2_6_3.md` | Estado atual e instruções de revisão segura |

Cliente Prisma foi regenerado em `node_modules/.prisma/client` (ignorado pelo Git). `prisma/seed.js`, rotas, controllers legados em memória, credenciais, `.env`, serviços/contas/portas MySQL e `package-lock.json` não foram modificados.

## B. Decisões estruturais implementadas

- Prisma e cliente permanecem em 6.19.3; CommonJS preservado.
- `MovimentoCarteira.chaveIdempotencia`: String obrigatória com unique global. Adicionado unique `(idConsulta,tipo)` no lugar do índice equivalente. Créditos sem consulta continuam possíveis, protegidos pela chave global. Estornos parciais continuam fora do modelo atual.
- `Consulta.valorMinutoCentavosAplicado`: obrigatório, sem default artificial. O serviço registra a tarifa que efetivamente calculou o total.
- Acrescentado `OperacaoIdempotente` com usuário/escopo/chaveHash únicos, payloadHash, estado, consulta opcional, statusHttp, resposta JSON e data de criação; relações inversas em Usuario e Consulta.
- Relações com `onDelete: Restrict, onUpdate: Restrict`; índices de `Mensagem.idEmissor` e `Avaliacao.idCliente` agora explícitos.
- Mantidos inteiros assinados em centavos. Saldo: 0..2.147.483.647; tarifa de referência: 0..10.000.000; tarifa/minuto: 0..100.000; total: 1..24.000.000. Débito negativo; crédito/estorno positivo; movimento não zero e magnitude máxima 2.147.483.647.
- IDs positivos até 2.147.483.647. Agendamento aceita calendário válido, offset/Z, segundos e até três casas decimais; rejeita normalização silenciosa, ano fora de 1000..9999, fuso inválido e fim além do DATETIME(3). Algumas entradas antes toleradas passam a 400, incluindo arrays como duração e datas de calendário inválidas.

`valorConsultaCentavos` permanece cadastrado/exibido como referência e não participa da cobrança atual. O total continua `valorMinutoCentavos × duracaoMinutos` (10..240). Não foi criada modalidade de cobrança fixa.

## C. Idempotência de POST /consultas no modo MySQL

`Idempotency-Key` é opcional, opaca, com 1..191 caracteres ASCII visíveis sem espaços. Não aplicar trim/lowercase; cabeçalhos duplicados são rejeitados. O usuário vem da autenticação, nunca do corpo. Somente o agendamento MySQL ganhou essa funcionalidade; memory e outras rotas mantêm seus contratos.

A identidade é `(idUsuario, AGENDAR_V1, SHA-256 da chave exata)`. Payload equivalente usa hash da tupla ordenada/versionada `[AGENDAR_V1, idTarologo numérico, instante UTC em milissegundos, duração inteira com default 30]`. Offsets equivalentes e representações numéricas aceitas produzem o mesmo payload. Tarifa atual, saldo, token, senha e campos ignorados da requisição não entram na identidade nem no registro. Campos extras continuam ignorados como no controller anterior.

Fluxo:

1. Validar estrutura e canonicalizar. Procurar operação dentro de `transacaoSegura`, antes de exigir data futura/disponibilidade atuais.
2. Se concluída e payload igual, devolver status 201 e JSON original, inclusive `saldoRestante` e status original da consulta. GET continua sendo a fonte para o estado atual. Payload diferente retorna 409.
3. Se ausente, criar reserva PROCESSANDO; validar nova operação; criar consulta, descontar saldo e gravar débito; preencher snapshot, consulta, statusHttp e CONCLUIDA. Um único commit abrange tudo.
4. A primeira resposta e o registro usam a mesma representação JSON, evitando diferença de Date entre execução e replay.
5. P2034 mantém retry Serializable existente, até quatro tentativas por transação. P2002 concorrente ou erro sem confirmação de commit levam a nova transação de leitura. O catch não executa cobrança novamente. Resultado concluído é recuperado; disputa sem resultado retorna 409; falha de confirmação/recuperação retorna 503 e orienta repetir com a mesma chave.

Reserva PROCESSANDO nunca é confirmada separadamente no código. Falha anterior ao commit reverte reserva e toda a operação financeira; a chave não fica vinculada a um payload que nunca foi confirmado. Se aparecer PROCESSANDO persistido por intervenção externa/implementação incorreta, retornar 409 sem tentar cobrar, apagar ou expirar automaticamente. Reconciliar operação, consulta e livro antes de qualquer reparo autorizado. Resultado persistido inconsistente também retorna 409.

Sem header não há registro de operação idempotente: mantém transação, débito condicionado e 409 por sobreposição. Não há garantia de replay completo nesse contrato legado. Um retry sem chave depois de cancelamento pode ser uma nova intenção; não se adicionou fingerprint permanente do corpo nem TTL que alterasse esse comportamento. Consumidores devem gerar a chave antes da primeira tentativa e conservá-la; não reutilizar para outra intenção nem enviar credenciais como chave. Hash não é criptografia.

## D. Controllers, serviços e compatibilidade

O controller conserva a resposta pública de agendamento e delega para serviços; exporta fábrica com injeção do cliente para testes locais. Não há PrismaClient criado pelos testes novos. `dadosAgendamento` permanece reexportado para compatibilidade do teste existente.

Transações Serializable e filtros de sobreposição existentes foram preservados. Não foi implementado um protocolo novo de SELECT FOR UPDATE compartilhado com todos os escritores: isso exigiria modificar desativação/administração e outros fluxos além deste escopo. A eficácia de locks de faixa, retry e planos do MySQL segue pendente de teste real.

Cancelamento mantém CAS `AGENDADO -> CANCELADO` e mesma transação do estorno. O serviço confere tarifa aplicada, duração, total e débito original único, incluindo cliente e sinal. Incremento usa condição `saldo >= 0 AND saldo <= MAX_INT - valor`. Falha de validação, capacidade ou unique reverte cancelamento e crédito juntos. Segundo cancelamento permanece 409, sem novo estorno. Não foi estendida idempotência HTTP ao cancelamento.

Os três escritores atuais de movimento são compatíveis: agendamento, cancelamento e crédito demo no seed já fornecem chaves estáveis e sinais corretos. Seed tem créditos 10.000/5.000 e tarifas 10.000/300 e 12.000/400 centavos, todos dentro das restrições; não cria consultas. Não foi necessário alterar ou executar o seed.

## E. Composição da primeira migration

Arquivo oficial para revisão: `prisma/migrations/20261110000000_inicial/migration.sql`. Não foi aplicado, nem criada tabela `_prisma_migrations` nesta etapa. Não foram adicionados scripts SQL paralelos.

- Sete CREATE TABLE com ENGINE=InnoDB e utf8mb4_unicode_ci como padrão.
- 12 FKs Restrict, PKs, índices de acesso/FKs e uniques de email, avaliação por consulta, movimento e operação idempotente.
- 14 CHECKs ENFORCED: saldo; duas tarifas; preço/duração/fim exato/fim posterior/tarifa aplicada/produto da consulta; magnitude e sinal e chave não vazia de movimento; nota 1..5; coerência de estado/status/resposta idempotente.
- Chave de movimento com utf8mb4_0900_bin (NO PAD); escopo ASCII e hashes CHAR(64) ascii_bin. IDs de FKs não aparecem em CHECKs, preservando a separação exigida pelas limitações do MySQL 8.4.
- Somente CREATE TABLE e ALTER TABLE para FKs, CHECKs e definição de collation das tabelas recém-criadas. Nenhum DROP, TRUNCATE, DML de dados ou gestão de contas/permissões.

CHECKs, collations específicas e ENGINE não são inteiramente representados pelo schema Prisma 6. A migration é a fonte desses detalhes. Revisar SQL de futuras alterações/recriações de tabela e testar o catálogo após reprodução de todo o histórico. Não editar migration já aplicada. O diff simples do schema **não contém essas personalizações** e não pode substituir a migration oficial.

Comandos locais permitidos nesta etapa:

```powershell
npm.cmd run db:validate:offline
npm.cmd run db:generate:offline
npm.cmd run db:diff:offline
npm.cmd run test:offline
npm.cmd run check
git diff --check
```

A entrada offline só admite validate/generate/diff fixos. Usa cópia de schema em TEMP sem .env, ambiente filho mínimo, credencial aleatória fictícia apenas em memória e revalidação/congelamento pelo executor existente. CLI 6.19.3 e engines locais fazem validação/comparação de arquivos; não se fornecem flags de datasource/URL ao diff. Preload impede rede JS. Na geração do cliente, resolve explicitamente o gerador instalado e saída ignorada pelo Git; autoinstalação é desabilitada. Não instancia cliente, consulta identidade/servidor nem usa shadow. Logs do executor vão para stderr nessa entrada, separados do SQL preliminar.

## F–G. Validações, resultados e exclusões

- `npm run test:offline`: **43 testes aprovados, zero falhas**. São 20 testes anteriores selecionados e 23 novos testes. O runner contabilizou skipped=0 porque os testes filtrados não entram no total; dois testes existentes foram excluídos.
- Cobertura nova inclui cabeçalhos inválidos/duplicados, escopo de usuário, equivalência UTC, payload divergente, replay após prazo/disponibilidade, resposta pública, dez chamadas simultâneas em simulador, P2002/P2034, confirmação perdida, operações pendentes, falhas em cada escrita, limites de carteira, débito/estorno, calendário e estrutura da migration.
- `npm run db:validate:offline`: aprovado. `npm run db:generate:offline`: aprovado após corrigir resolução do gerador. Cliente gerado apresenta os sete modelos.
- Geração `migrate diff --from-empty --to-schema-datamodel <arquivo> --script` pelo executor protegido: aprovada. O resultado foi integrado às restrições manuais lidas da proposta original.
- `npm run check` e `git diff --check`: aprovados; Git apenas informa política local LF/CRLF, sem erro de whitespace.
- Análise de sintaxe de 49 arquivos JS/CJS e parsing dos dois JSONs alterados: aprovados. Comparação do SQL base gerado com o incorporado à migration: compatível. Comparação SHA-256 de 13 arquivos protegidos, incluindo `.env` e os artefatos temporários originais: nenhum byte alterado.
- Três tentativas iniciais de geração (duas de comando e uma diagnóstica) falharam ao resolver `@prisma/client` no TEMP. A resolução explícita do gerador instalado corrigiu o problema, sem instalar pacotes, alterar credenciais ou acessar MySQL. Não houve falha nos testes executados.

A suíte integral sem filtro não foi executada: `tests/destinos.test.js` contém um teste que tenta o comando migrate pelo guardião para comprovar recusa (`CLI: migração`) e outro que chama o CLI diretamente para demonstrar expansão insegura (`carregador reproduz`). Ambos foram preservados e excluídos pelo script offline para obedecer às regras desta etapa. Não são exclusões por necessidade de MySQL. O restante da suíte, incluindo integração legada HTTP em memory, foi executado. O teste protegido real de carregamento de ambiente continua incluído.

**Nenhum teste offline comprova execução dos CHECKs, atomicidade, locks, rollback ou concorrência reais do MySQL.** O simulador serializa transações e permite injeção de falhas; não reproduz InnoDB. O arquivo SQL passou por inspeção estrutural, não por execução/parsing no servidor.

## H. Integração MySQL pendente

Em futura etapa autorizada e ambiente isolado validado pelo guardião:

1. Conferir versão, estado real das tabelas, sql_mode estrito, UTC nas sessões/defaults, privilégios e destino/shadow corretos. Não inferir banco vazio de relatórios anteriores.
2. Validar aplicação do SQL inicial, CHECKs ENFORCED, collations, índices e FKs via catálogo; reproduzir todo o histórico de migrations.
3. Testar limites/sinais, valores fora de faixa, NULL/unique, cálculo preço/tarifa, duração/fim, nota e Restrict sem clipping/IGNORE.
4. Usar conexões independentes e barreiras para disputar a mesma chave, saldo, cliente, tarólogo e intervalo vazio; testar horários adjacentes, P2034 e esgotamento de tentativas.
5. Interromper resposta HTTP e conexão de commit; confirmar recuperação segura pela mesma chave. Injetar falhas antes/depois de cada escrita, checando saldo, consulta, movimento e reserva após rollback real.
6. Disputar cancelamento/estorno/início e testar teto da carteira, débito incompatível e unique por consulta/tipo.
7. Testar Prisma gerado contra banco migrado, datas com offsets equivalentes, default now(), @updatedAt e SQL externo.

Não executar db:migrate, db:deploy, db:check, db:seed ou equivalentes nesta etapa: inclusive comandos de leitura do banco estão fora da autorização atual.

## I. Pendências e riscos separados

- **Desativação de cliente/tarólogo:** leitura, contagem e update ainda separados; podem concorrer com agendamento/estorno. Não corrigido neste escopo.
- **Status administrativo:** mudança de PerfilTarologo continua sem política transacional para consultas ativas. A sugestão anterior de rejeitar bloqueio com consultas ativas não foi implementada; depende de decisão de produto.
- **Chat:** autorização e gravação continuam separadas; revogação de salas/destinatários e entrega pós-commit distribuída seguem pendentes.
- **Avaliações:** unique já impede duas por consulta; revalidação transacional de ativação/participantes continua pendente. FINALIZADO permanece terminal no fluxo atual.
- **Financeiro futuro:** créditos reais, capacidade reservada para estornos, estornos parciais, imutabilidade do livro contra SQL externo e reconciliação saldo/soma exigem trabalho específico. Recarga atual continua 503.
- **Identidade e datas:** email mantém utf8mb4_unicode_ci e suas equivalências de acento/caixa. DATETIME(3) requer convenção UTC; configuração real não foi inspecionada. @updatedAt é do Prisma Client, não ON UPDATE SQL; edição só de perfil não atualiza Usuario automaticamente.
- **Persistência:** SQL externo pode produzir PROCESSANDO confirmado, resposta JSON inválida ou relações de domínio incorretas. Não há reparo/expiração automática. Papéis, participantes, soma de movimentos e não sobreposição não são garantidos pelos CHECKs locais.
- **Compatibilidade:** sem chave permanece a ausência de replay completo; clientes devem tratar resposta recuperada como snapshot. As novas validações retornam 400/409 em entradas antes toleradas/inconsistentes.
- **Dependências:** permanecem **três alertas altos na cadeia prisma -> @prisma/config -> deepmerge-ts** como pendência independente. Nenhum audit fix, atualização ou declaração de correção foi feito.

## J. Git e próximo passo

Mudanças permanecem no working tree, sem stage ou commit. HEAD continua `bdc04c82d07ff682cbf6862d8bd23f21436c9cdc`. Não foram alterados `.env`, credenciais, arquivos temporários originais ou configuração MySQL.

Próximo passo: revisar o diff e a migration preparada. Somente após nova autorização, validar integração em MySQL isolado pelo guardião e planejar aplicação. Não aplicar o SQL nem executar migrate dev (inclusive create-only), deploy, push, reset ou seed como parte desta etapa.
