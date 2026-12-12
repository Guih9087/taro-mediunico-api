# Etapa 2.6.3-C — correções finais da auditoria

Data: 11/11/2026, America/Sao_Paulo. Correções exclusivamente offline. Parecer: **APTO PARA NOVA AUDITORIA**, sem autorização para aplicar a migration.

## A. Arquivos desta correção

Modificados em relação ao início da Etapa C:

- `src/services/idempotencia.service.js`: classificação por origem/fase, disputa da reserva e recuperação de commit incerto.
- `src/db/helpers.js`: classificação centralizada, conflito após retry e indisponibilidade transitória explícita.
- `src/middlewares/erro.middleware.js`: resposta 500 genérica também em desenvolvimento; log sem mensagem/objeto interno bruto.
- `scripts/prisma-local.js`: dispatcher compartilhado com dependências injetáveis para testes herméticos.
- `tests/destinos.test.js`: restauração segura dos dois cenários e teste do preflight injetado.
- `tests/idempotencia.test.js`: mantém teste de rollback por falhas desconhecidas e passa a exigir preservação da categoria original.
- `tests/fixtures/prisma-agendamento-fake.cjs`: injeção explícita de erros e indisponibilidade modelada como P1001.
- `package.json`: removido filtro de exclusão de `test:offline`.
- `ETAPA2_6_3.md`: ligação para esta atualização; resultados anteriores preservados como histórico.

Criados: `tests/erros-idempotencia.test.js`, `tests/fixtures/prisma-env-harness.cjs` e este relatório.

Schema, migration SQL, migration_lock, seed, serviço de agendamento, rotas, `.env`, credenciais, dependências e configurações MySQL não foram alterados nesta correção. As mudanças anteriores da Etapa 2.6.3 permanecem no working tree.

## B–D. Causa raiz, correção e comportamento

O catch do serviço idempotente recuperava indiscriminadamente qualquer erro sem status HTTP e convertia a maioria em 503. Assim, P2004 deixava de alcançar a classificação centralizada já existente como 409. Erros desconhecidos também eram mascarados como indisponibilidade.

Agora o serviço distingue:

| Cenário | Tratamento atual |
|---|---|
| P2004, com ou sem cabeçalho | 409 pela função central; nenhuma recuperação/repetição indevida |
| P2000/P2020/P2025 | Mantêm 400/400/404 independentemente da chave |
| P2002 na reserva idempotente | Após rollback, lê a própria chave em nova transação e recupera vencedor/payload ou retorna conflito |
| P2002 de movimento ou outra constraint explícita, incluindo PRIMARY | Conflito único de domínio, sem tratá-lo como disputa pela chave |
| P2034 | Retry Serializable existente; esgotadas quatro tentativas, classificação central 409 |
| Falha transitória conhecida | Tenta recuperar a operação quando há chave; sem confirmação, 503 sanitizado |
| Falha desconhecida dentro do callback | Preserva o erro original; não o transforma artificialmente em 409/503 |
| Falha depois do callback concluído | Consulta resultado, pois o commit pode ter sido confirmado; não executa cobrança no catch |
| Erro desconhecido sem resultado recuperável, ou durante recuperação | Permanece erro interno 500; resposta pública genérica e log sem detalhes brutos |

A detecção de disputa considera a fase de criação da reserva e os metadados do unique. Aceita o nome mapeado do índice ou os três campos da chave. Sem metadados, a confirmação depende da leitura da própria identidade; um P2002 de PRIMARY explicitamente identificado não é considerado disputa idempotente.

A lista explícita de indisponibilidade é P1001, P1002, P1008, P1017 e P2024. Ela aceita `code` e `errorCode` de inicialização. Não inclui genericamente P2028, erros de autenticação/schema ou códigos desconhecidos. Não se tenta inferir categorias a partir de mensagens potencialmente sensíveis. As definições dos códigos seguem a [referência Prisma 6](https://www.prisma.io/docs/orm/v6/reference/error-reference).

Antes: P2004 sem chave → 409; com chave → 503. Depois: **409 nos dois casos**, com rollback simulado e sem consulta, movimento ou operação idempotente residual. Replay, payload divergente, disputa e recuperação de commit perdido continuam exercitados. Saldo e resultado público de sucesso foram preservados nos testes.

O erro desconhecido continua disponível internamente como o objeto original. O middleware evita retornar sua mensagem ao cliente ou imprimir o objeto bruto, que poderia conter consulta, valores ou dados de conexão. Não há conversão indiscriminada de falhas desconhecidas em conflito.

## E–F. Testes de segurança restaurados e limites

**Cenário 1 — “CLI: migração recusa destino inválido antes de carregar o Prisma CLI”.**

O teste agora usa `executarComandoLocal`, o mesmo dispatcher chamado pelo main, com conector e executor simulados que falham se invocados. Destinos inválidos são recusados com contadores de conexão/execução em zero. Não há subprocesso de migração. Um teste adicional comprova que falha no preflight impede o executor e que o comando validate usa a dependência injetada. Os defaults de produção continuam apontando para as verificações e executor reais do guardião; a validação e o congelamento do ambiente efetivo no executor foram preservados.

**Cenário 2 — antiga demonstração de expansão insegura pelo CLI real.**

Foi convertido, sem excluir o cenário, em “Harness simulado: carregador reproduz a expansão perigosa e o guardião impede a execução”. O fixture novo só usa objetos em memória e parseEnv; não importa CLI, cliente de banco, rede ou filesystem. Demonstra que expansão crua pode mudar host/banco, que o guardião recusa antes do executor e que a chave codificada mantém as URLs após o carregamento simulado.

**Limitação explícita:** esse harness é um modelo restrito da expansão; não prova que todos os detalhes do carregador real do bundle Prisma têm comportamento idêntico. A reprodução negativa exata com CLI inseguro deixou de ser executada e não é declarada equivalente. O teste positivo “Prisma 6 real: ambiente protegido permanece idêntico após carregar .env da raiz e do schema” continua rodando pelo guardião, com dados fictícios, arquivos temporários isolados e bloqueio de rede JS, verificando `networkAttempts=0`. Assim se combinam a simulação negativa e a validação real do caminho protegido, sem executar o CLI fora do guardião.

Os dois cenários voltaram à suíte, sem filtros ou skip. Nenhum teste foi apagado para melhorar o resultado; a substituição do cenário inseguro e sua diferença de alcance estão declaradas acima.

## G. Verificações realizadas

Antes da execução foram inspecionados os pontos de importação, criação de cliente, processos filhos e modos de persistência: testes da aplicação forçam memory; operações financeiras usam fake; teste de shadow usa cliente injetado; dispatcher de migração usa dependências simuladas; o único CLI real dos testes executa validate pelo guardião, sem consulta MySQL. A integração HTTP legada usa servidor local efêmero e dados demonstrativos em memória.

Comandos:

```powershell
npm.cmd test
npm.cmd run db:validate:offline
npm.cmd run check
git diff --check
```

Resultado final: **59 testes, 59 aprovados, zero falhos, ignorados, excluídos ou cancelados**, em 2.248 ms. A execução direcionada anterior e as execuções completas também passaram. Validação Prisma offline, `npm run check`, sintaxe dos nove arquivos JS/CJS alterados/criados e `git diff --check`: aprovados.

Comparação SHA-256 contra o início desta correção confirmou preservação de schema, migration SQL, migration_lock, `.env`, package-lock, seed, entrada offline e serviço de agendamento. Houve nove arquivos existentes alterados e três criados nesta etapa, todos listados na seção A.

Não se executou filtro de nomes, teste MySQL, migration, deploy, push, reset, seed, instalação ou atualização de dependências. `npm test` e `test:offline` agora apontam para a mesma suíte sem exclusões. O teste que anteriormente esperava 503 para qualquer falha desconhecida foi atualizado para verificar que o erro original é preservado, mantendo todas as asserções de rollback e retry seguro posteriores.

## H. Riscos remanescentes

- Atomicidade, locks, concorrência, rollback, unicidade, CHECKs e recuperação de commit reais no MySQL permanecem **NÃO VERIFICADOS**. Mocks e harness não comprovam essas propriedades do servidor.
- Corridas de administração, desativação, chat e avaliações permanecem pendências independentes, sem alterações nesta correção.
- Permanecem os três alertas altos informados na cadeia prisma → @prisma/config → deepmerge-ts; nenhum novo audit, fix ou atualização foi feito.
- A simulação negativa do carregador não substitui integralmente a antiga execução insegura do bundle. O caminho protegido real continua testado; não se autoriza um bypass para reproduzir o negativo.
- A resposta 500 de desenvolvimento passa a ser genérica para preservar informações internas; os erros originais continuam sendo propagados internamente, sem dados sensíveis no corpo HTTP ou no log bruto.

## I–J. Git e parecer

HEAD de referência: `bdc04c82d07ff682cbf6862d8bd23f21436c9cdc`. O conjunto acumulado da Etapa 2.6.3 e desta correção contém dez arquivos versionados modificados e quinze arquivos não rastreados. Não houve stage ou commit. Schema e migration continuam com as mudanças da Etapa 2.6.3, sem alteração adicional nesta correção; a migration permanece não aplicada.

**APTO PARA NOVA AUDITORIA.** A próxima ação é revisar as correções e a cobertura substituta. Qualquer execução MySQL ou aplicação da migration exige autorização posterior específica.
