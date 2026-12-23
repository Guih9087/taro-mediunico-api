# Correção pontual — precisão temporal no agendamento HTTP

Complemento posterior: a [Etapa 3.3.3-A](mesa-astral-333A.md) acrescenta ensaio HTTP com commit durável, leitura independente e limpeza segura no dev. O relato abaixo conserva a validação por rollback feita na correção pontual.

Execução em 14/11/2026. Base Git limpa: `cbe996b`, após ativação da Mesa Astral no dev. Inspeção limitada a POST /consultas, validação/serialização temporal, geração de Consulta e registro da política protegida, incluindo o preparador que contornava a pendência anterior.

## Causa confirmada

`Consulta.criadoEm` estava omitido de `consulta.create`. O `@default(now())` era calculado pelo Prisma: o evento de query mostrou **o próprio INSERT já contendo criadoEm como parâmetro UTC**, antes de o MySQL persistir o valor. O registro da política comparava esse instante com `Date.now()` da aplicação e recusava `criadoEm > agora`.

O defeito era a mistura de duas fontes de instante para um metadado usado na validação estrita. Não foi identificada perda de precisão na serialização JSON ou conversão de fuso de `dataHora`: os testes compararam corpo HTTP, argumento UTC, coluna DATETIME(3), resposta e replay.

Reprodução automatizada antes da correção, por HTTP/JWT/rota/controller/serviços reais e MySQL 8.4.13:

| Ponto | Instante observado |
| --- | --- |
| Relógio JavaScript controlado | `2026-11-14T21:17:59.381Z` |
| Parâmetro criadoEm no INSERT emitido pelo Prisma | `2026-11-14 21:17:59.521 UTC` |
| Resposta HTTP | 409 |
| Resultado do teste de sucesso esperado | Falhou, reproduzindo a pendência |

O relógio JS foi deliberadamente mantido atrás para tornar a regressão determinística; a diferença observada inclui o tempo da requisição. Não se apresenta esse intervalo como uma defasagem fixa dos relógios naturais. O relatório D já documentava observações naturais de 3–5 ms.

Com a correção, o teste observou **`21:21:09.938Z` no relógio JS e exatamente o mesmo instante no parâmetro SQL e na coluna**, com resposta 201. Doze agendamentos HTTP adicionais passaram usando os relógios naturais, sem interceptar ou ajustar os dados de criação na fixture.

## Correção

`src/services/agendamento.service.js` preenche **somente o metadado `criadoEm`** com `new Date(Date.now())`, no ponto da criação dentro da transação. A aplicação passa a gerar esse instante com a mesma fonte UTC em milissegundos usada na validação protegida. Reexecuções transacionais obtêm o instante no momento da nova gravação; replay idempotente conserva a resposta original.

Permanecem estritos o início futuro e a recusa de criação futura/fora da política. Não foi acrescentado epsilon, arredondamento, atraso artificial, retry temporal ou confiança em metadados enviados pelo cliente. Horário contratado, fim previsto, duração, prontidão, início faturável, tolerâncias e cálculo financeiro não foram modificados. Nenhum módulo financeiro, schema, migration, `.env`, credencial ou configuração de serviço foi alterado.

O preparador da Mesa voltou a usar **POST /consultas**, com chave idempotente, e o formato normal da resposta HTTP. O adaptador privado que fixava datas e compunha diretamente o serviço financeiro foi removido. O teste do preparador simula suas dependências e confirma esse caminho sem escrever nas contas/consultas de demonstração existentes.

## Testes executados

| Verificação | Resultado |
| --- | --- |
| Regressão HTTP/MySQL antes da correção | Falha esperada: 409 no cenário que deveria retornar 201; rollback confirmado |
| `node tests/mysql-real/agendamento-precisao.cjs` após correção | **7 grupos aprovados**, MySQL real, incluindo 12 agendamentos com relógios naturais |
| `npm test` | **427 aprovados**, zero falhas/ignorados |
| `node tests/browser/mesa-astral.cjs` | **5 grupos aprovados**, memória; zero erros JS/console/CSP |
| `node tests/browser/atendimento-protegido.cjs` | **5 grupos aprovados**, Prisma simulado; zero erros JS/console/CSP |
| Sintaxe JS e diff | Sem erros |

Cobertura HTTP/MySQL:

1. Defasagem controlada entre geração nativa e relógio JS; igualdade de criadoEm entre aplicação, SQL, coluna e JSON; política/débito registrados na mesma transação.
2. Replay após vencer o horário preserva resposta original e um único débito.
3. Doze agendamentos naturais, com horários distintos, sem alterar metadados na fixture.
4. Horário passado e exatamente agora recusados, sem débito ou reserva.
5. Instantes equivalentes em UTC e -03:00, com milissegundos e passagem de dia, preservam horário, duração e identidade idempotente.
6. Frações ISO de uma, duas e três casas e fronteira de 1 ms. O início faturável é recusado 1 ms antes e permitido exatamente no horário, com prontidão válida.
7. Mesa persistente: permutação de 36 cartas, distribuição, revelação, projeção HTTP protegida e histórico após encerramento. No relógio financeiro controlado, 5.000 ms confirmados resultaram nos mesmos **25 centavos cobrados e 2.975 centavos estornados**, uma única vez; duas cartas permaneceram ocultas.

Os novos testes offline também cobrem metadados maliciosos no corpo ignorados, instante de criação obtido após latência da persistência, precisão acima de três casas recusada, recusa estrita a criadoEm futuro por 1 ms e horário que vence durante a gravação. Esse último caso passa pela validação financeira real sobre persistência simulada e confirma rollback de reserva, consulta e débito.

Uma fixture anterior de integração mantinha o relógio financeiro congelado enquanto deixava Date.now avançar. O subteste de agendamento foi sincronizado com esse relógio lógico. Nenhuma validação foi removida ou afrouxada.

## Segurança, limpeza e limites

O ensaio MySQL usa a conta existente `taro_dev`, destino validado `127.0.0.1:3307/taromediunico_dev`, Prisma 6.19.3 de 16 modelos e dados `e331e1-UUID` exclusivos da execução. Não solicita root/migrador nem concede privilégios. Não usa DELETE, DDL, migrations, reset ou seed.

Todas as escritas ficam em uma transação externa Serializable, **sempre revertida**, incluindo contas, perfil, agendamentos, movimentos, política e Mesa. A rota HTTP, autenticação JWT, controller e serviços são reais; conexão/transação e coordenador são injetados pelo harness. Não se inicializa um segundo bootstrap/worker do servidor principal. As chamadas transacionais internas participam da transação externa e não confirmam commits individualmente.

Após cada execução, rollback real foi confirmado, nenhum usuário do manifesto permaneceu e os hashes/contagens dos registros anteriores nas quinze tabelas relacionadas, inclusive histórico Prisma, permaneceram iguais. AUTO_INCREMENT pode consumir valores em inserções revertidas; não foi rebobinado. Contas e consultas da demonstração existente foram preservadas.

Relatórios sanitizados fora do Git:

```text
%TEMP%\agendamento-precisao-antes.json
%TEMP%\agendamento-precisao-depois.json
%TEMP%\agendamento-precisao-offline-final.txt
%TEMP%\agendamento-precisao-browser-mesa.txt
%TEMP%\agendamento-precisao-browser-atendimento.txt
```

Para repetir o ensaio MySQL explícito, usar ambiente sem DEBUG/NODE_DEBUG/RUST_LOG/NODE_OPTIONS/PRISMA_LOG_LEVEL/MYSQL_PWD herdados; o runner recusa esses valores para evitar logs sensíveis. A suíte offline não abre MySQL.

Não foi feito novo ensaio de commit durável, carga, queda de processo ou NTP nesta correção pontual. A retomada durável foi validada na etapa D; aqui se verifica a precisão e a integração protegida sem deixar dados. Recuos reais do relógio da aplicação continuam sujeitos às recusas de segurança existentes. O fluxo do preparador foi validado com dependências simuladas; não foram criadas consultas novas nas contas de demonstração nesta etapa.

## Arquivos

- `src/services/agendamento.service.js`: fonte única para criadoEm no agendamento.
- `scripts/preparar-mesa-persistente-demo.js`: retorno ao HTTP normal e remoção do contorno de datas.
- `tests/agendamento-precisao.test.js`: cinco regressões HTTP/temporais offline.
- `tests/mesa-demo-http.test.js`: caminho HTTP do preparador.
- `tests/fixtures/agendamento-http-transacional.cjs`: composição das rotas reais para os testes.
- `tests/mysql-real/agendamento-precisao.cjs`: reprodução, fronteiras e regressão MySQL com rollback obrigatório.
- `tests/atendimento-integracao.test.js`: relógios da fixture de agendamento sincronizados.
- Este relatório e link de atualização no relatório D.

Commit e Git final são informados no fechamento. Nenhum push realizado.
