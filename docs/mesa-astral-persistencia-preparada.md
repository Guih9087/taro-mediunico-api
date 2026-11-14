# Mesa Astral — Altar Celestial e persistência preparada

Estado posterior: [Etapa 3.3.2-D](mesa-astral-332D.md), persistência ativada e validada no dev autorizado. Este relatório descreve a preparação anterior.

Etapa posterior: a [validação MySQL 3.3.2-C](mesa-astral-332C.md) foi executada exclusivamente no banco isolado autorizado. Este documento conserva o relato da preparação anterior; a aplicação principal continua sem promoção.

Base: `c3891b9`. Esta entrega tem dois commits independentes. O visual está aplicado ao frontend; a camada durável é candidata e não está registrada no servidor. Nenhum banco de desenvolvimento, shadow ou validação foi acessado ou alterado. Não foram executados migrations, push, reset ou seed.

## Entrega visual

Commit: `f8b273c` — `style(mesa-astral): aprimorar superficie altar celestial`.

`public/css/mesa-astral.css` agora compõe veludo roxo com gradientes e textura CSS, iluminação ambiente, sombras de contato, destaque suave do maço, roda astrológica e moldura próprias. Os únicos novos SVGs são decorativos: `public/img/mesa-astral/altar-celestial.svg` e `moldura-altar.svg`. Não foram produzidos novos baralhos, modificadas as cartas, adicionados Three.js, bibliotecas, partículas ou efeitos decorativos animados. Os ornamentos têm `pointer-events: none` e opacidade reduzida no celular.

O teste `tests/browser/mesa-astral.cjs` também confere os estilos decorativos. Tamanhos, layout, animações de tiragem e movimento reduzido da etapa anterior foram preservados. Capturas de desktop, tablet, celular, distribuição e flip foram inspecionadas; não foram identificadas sobreposições ou perda de legibilidade nos cenários verificados.

## Inspeção e desenho

Foram lidos a proposta, os módulos da mesa, autenticação/salas Socket.IO, consultas, schema e a fronteira transacional do atendimento protegido. O plano foi apresentado antes das mudanças estruturais. O motor foi reaproveitado: ganhou uma fábrica de estado, resolução opcional de catálogo congelado, projeção sem TTL para o adaptador durável e extração do encerramento já existente em função compartilhada. Os caminhos e padrões do adaptador em memória continuam os mesmos.

Não há mudanças nas onze tabelas atuais, em carteira, estornos, agendamento, chat, tempo faturável, liquidação, autenticação ou preflights ativos.

### Estrutura candidata — 16 modelos

O schema completo reproduz os onze modelos ativos, acrescentando somente relações inversas em `Usuario` e `Consulta` e as cinco entidades abaixo. As relações inversas não geram novas colunas nas tabelas existentes.

| Entidade | Responsabilidade |
| --- | --- |
| `MesaAstral` | Uma por consulta, instância estável, revisão, UUID do evento, estado, seleção congelada e FK composta para a tiragem corrente da mesma consulta. Sem TTL. |
| `TiragemAstral` | Sistema, edição, versões de catálogo/arte, método, catálogo completo congelado, fase e datas. `abertaParaConsulta` é única e nullable; CHECK assegura uma tiragem aberta por consulta e fechamento coerente. |
| `CartaTiragemAstral` | Permutação privada completa do baralho e metadados históricos por carta. PK por ordem e unicidade de identidade por tiragem. É preservada depois de distribuir e encerrar. |
| `PosicaoMesaAstral` | Posição, rótulo, carta e revelação. Unicidade da posição e da carta; FK composta impede apontar para carta de outra tiragem. |
| `OperacaoMesaAstral` | UUID idempotente, hash do comando, revisão, ator, ação, evento e projeção pública confirmada. Também é a outbox. Unicidades por operação e revisão, mais UUID do evento. Ator nulo identifica encerramento automático interno. |

As duas tabelas adicionais de cartas/posições, em relação ao resumo original de três entidades, foram documentadas no plano antes da implementação. FKs usam RESTRICT; novas tabelas usam InnoDB e collation binária `utf8mb4_bin` para identidades. Seis CHECKs complementares cobrem revisão, ordem, posição, versão/quantidade e coerência de abertura. O motor e a restauração conferem contagens, continuidade e correspondência de cartas ao catálogo, além das constraints relacionais.

### Schema e migration

- `prisma/candidatos/mesa-astral-v1/schema.prisma`: schema completo candidato.
- `prisma/candidatos/mesa-astral-v1/adicoes.prisma`: fonte das cinco adições.
- `prisma/candidatos/mesa-astral-v1/migrations/20261114000000_mesa_astral_v1/migration.sql`: DDL versionado candidato, cinco CREATEs e ALTERs somente nas tabelas novas; sem DML.
- `prisma/candidatos/mesa-astral-v1/migrations/migration_lock.toml`: provider MySQL.
- `.gitignore`: exceção apenas para versionar essa migration candidata.

A migration está intencionalmente fora de `prisma/migrations`: um deploy do ambiente atual não deve aplicá-la por acidente. Não editar as duas migrations financeiras existentes nem promover o schema automaticamente.

## Serviços e adaptadores

Arquivos novos em `src/services/mesa-astral/`:

- `catalogos.js`: seleção de `petit-lenormand`/`svg-inicial`, versão lógica 1 e versão de arte 1; validação de metadados/URLs locais. Não cria novo sistema ou método.
- `persistencia.js`: restauração validada do estado relacional, gravação com revisão condicional e projeção explícita. Comparações JSON ignoram ordem de chaves, como exigido pelo armazenamento JSON MySQL.
- `servico-persistente.js`: `obter`, `comandar`, `historico` paginado e hook interno `registrarEncerramentoEmTransacao`. Client e autenticação transacional são injetados; nenhum driver, banco ou `.env` é aberto pelo módulo.
- `outbox.js`: lote explícito de publicação após commit, com saneamento adicional e ordem por consulta/revisão. Nenhum timer é iniciado automaticamente.
- `socket-persistente.js`: composição candidata com `mesa_obter`, `mesa_comando` e `mesa_historico_obter`. Sem broadcast no handler de comando; somente a outbox publica `mesa_atualizada`. Não está registrada no chat ativo.
- `preflight-candidato.js`: verifica versão Prisma e os campos dos 16 modelos do client candidato, sem instanciar conexão.

Modificado: `motor.js`, apenas para reutilização do motor original pelos dois adaptadores. O default continua sendo a biblioteca original e o repositório temporário preserva seu TTL e comportamento.

### Fronteira de segurança e concorrência

Toda operação do serviço começa com transação Serializable e `SELECT id FROM Consulta ... FOR UPDATE`, na mesma ordem do atendimento protegido. Depois revalida o token por callback e a conta/perfil no próprio client transacional, confere o vínculo e lê o estado protegido. Comandos exigem tarólogo aprovado, consulta em andamento, atendimento não encerrado e socket conectado na sala autenticada. Histórico exige participante autorizado, sem reabrir a sala de chat encerrada.

A assinatura idempotente inclui instância, revisão, ação, sistema/método/edição e posição. A chave fica no banco sem a janela de 128 entradas do adaptador temporário. Repetição idêntica retorna o estado corrente, mesmo após recriar o serviço; UUID com conteúdo diferente falha. Revisões antigas e conflitos de atualização não gravam. Apenas P2034 é repetido automaticamente, com limite de quatro tentativas; erros de confirmação desconhecida exigem recuperação/reenvio da mesma operação.

Snapshot e outbox nunca recebem ordem privada ou identidade das posições ocultas. Só cartas reveladas têm `carta`, limitada a ID, número, nome, imagem e texto alternativo. Metadados de cartas desconhecidas, repetição de cartas, fases e catálogos inconsistentes recusam a restauração. O histórico permanece somente leitura inclusive quando o atendimento está encerrado e a liquidação ainda está pendente.

O hook de encerramento é interno, não um comando Socket.IO. Deve entrar na mesma transação que confirma o encerramento protegido. Ele reutiliza o encerramento do motor, conserva revelações, fecha a tiragem e registra evento de sistema sem alterar dados financeiros. A integração no chamador ativo não foi feita nesta entrega. Uma falha do hook reverte a transação chamadora, conforme teste simulado.

### Outbox e recuperação

Os dados públicos e a operação são gravados junto com o estado. ACK sai após o commit. O publicador lê apenas operações já confirmadas, adquire o bloqueio da consulta, publica a menor revisão ainda pendente e só então marca a publicação. Dois workers respeitam a mesma ordem. Queda após emissão e antes da marcação pode repetir o UUID; isso é entrega pelo menos uma vez, e os consumidores já deduplicam por revisão/evento.

O callback de publicação deve apenas enfileirar localmente no Socket.IO, sem esperar ACK de clientes nem fazer chamadas externas demoradas sob o bloqueio. A marca significa entrega ao transporte, não confirmação por cada destinatário. Offline/reconexão usa snapshot autorizado. Não há promessa de entrega exatamente uma vez. Um erro interrompe o lote; o agendador futuro deve registrar o erro sem dados privados e tentar de novo com espera, evitando loop ocupado.

O processo recupera o estado da consulta pelo armazenamento em cada leitura/comando, sem cache privado ou TTL. A restauração foi testada recriando o serviço sobre armazenamento simulado; reinício real com MySQL ainda precisa ser validado. Não há import do candidato pelo bootstrap, registro de listeners duráveis, worker ou flag de ativação no servidor atual.

### Edições e artes

As identidades lógicas (`lenormand-1` etc.) pertencem ao sistema. Edição e versão visual são resolvidas fora das regras do motor, em `catalogos.js`. Cada tiragem guarda cópia do catálogo, método/posições e metadados da permutação; ler histórico não consulta a biblioteca corrente. Trocar a arte da edição corrente não reinterpreta o nome/número/identidade das cartas anteriores.

Os SVGs existentes continuam provisionais e não foram movidos. Para uma futura arte, criar URLs locais imutáveis por `sistema/edicao/versao`, cadastrar nova edição e manter os arquivos referenciados por tiragens históricas. Não sobrescrever as URLs antigas. O snapshot preserva a identidade e a referência, mas não embute os bytes da imagem: conservação dos arquivos precisa fazer parte de backup e retenção. Validadores atuais aceitam as artes SVG locais; outros formatos devem entrar com validação equivalente em entrega própria.

## Verificações offline

`scripts/mesa-astral-offline.js` aceita somente:

```powershell
node scripts/mesa-astral-offline.js validate
node scripts/mesa-astral-offline.js diff
node scripts/mesa-astral-offline.js generate
```

`diff` compara dois datamodels locais e produz texto SQL; não consulta datasource. `generate` cria o client em diretório temporário, verifica o DMMF de 16 modelos e o remove. O script não lê `.env`, usa URLs fictícias na porta 1, ambiente restrito, diretório temporário e bloqueio das conexões Node. Não oferece comando de aplicação. Os testes conferem SHA-256 dos schemas e arquivos do Prisma Client ativos antes/depois.

Testes novos:

- `tests/mesa-astral-candidato.test.js`: preservação da base, DDL candidato, validate/diff/generate offline e client ativo intacto.
- `tests/mesa-astral-persistencia.test.js`: persistência/restauração, catálogos históricos, unicidade, revisão/idempotência, concorrência simulada, rollback por fronteira, P2034, resposta perdida após commit, permissões, consulta finalizada/pendência financeira, hook, outbox e isolamento financeiro.
- `tests/mesa-astral-persistente-realtime.test.js`: JWT/Socket.IO reais sobre WebSocket local com Prisma simulado; negação de terceiros, comandos, publicação pela outbox, recriação do serviço e histórico sem reabrir chat.
- `tests/fixtures/mesa-astral-prisma-fake.cjs`: armazenamento transacional em memória, rollback, fila e constraints simuladas. Não prova locks, DDL ou isolamento do MySQL.

Resultados reais em 14/11/2026:

| Verificação | Resultado |
| --- | --- |
| `npm test` | 409 testes passaram; 0 falhas, 0 ignorados. Inclui os 19 testes novos candidatos. |
| `node tests/browser/mesa-astral.cjs` | 5 grupos aprovados; ambos os perfis, chat, animações, ampliação, reconexão, encerramento, movimento reduzido e 320/390/480/768/1024/1440/1920 px. Zero erros JS/CSP/console. |
| `node tests/browser/atendimento-protegido.cjs` | 5 grupos aprovados; prontidão, presença, tempo confirmado, reconexão, mobile, liquidação pendente/confirmada. Zero erros JS/CSP/console. Prisma simulado. |
| Prisma candidato `validate`, `diff`, `generate` | OK offline. DMMF de 16 modelos verificado; schema e arquivos do client ativo preservados por SHA-256. |
| Sintaxe JS e `git diff --check` | Sem erros. Avisos locais de normalização LF/CRLF não indicam mudança de comportamento. |
| MySQL real | Não executado. Nenhum deploy, DDL, DML ou seed em banco. |

Os testes de navegador usam contas fictícias e HTTP/Socket.IO reais; o cenário financeiro usa Prisma simulado. A concorrência e as constraints dos adaptadores foram simuladas, sem equivaler a validação InnoDB. As capturas ficam no diretório temporário informado pelos testes, fora do Git.

A definição dos CHECKs foi conferida no [manual oficial do MySQL 8.4](https://dev.mysql.com/doc/refman/8.4/en/create-table-check-constraints.html). A compatibilidade de ações referenciais restritivas foi conferida também na [implementação oficial da série 8.4](https://github.com/mysql/mysql-server/blob/8.4/sql/sql_table.cc), que distingue RESTRICT das ações que atualizam valores. Essa revisão documental não substitui o ensaio real pendente.

## Procedimento futuro de aplicação — não executado

1. Obter autorização específica para validação MySQL em banco descartável e, separadamente, para alterar o desenvolvimento. Definir retenção de históricos/ordens privadas, permissões, backups e tratamento de dados. Não usar dev/shadow/validação existentes implicitamente.
2. Validar a migration em MySQL 8.4 com o client Prisma 6.19.3 candidato: constraints efetivas, FKs compostas/cíclicas, collation, permutação, rollback, duas conexões/processos concorrentes, encerramento versus revelação e falhas após commit/publicação. Demonstrar retomada após queda real.
3. Preparar uma promoção coordenada dos preflights. **O preflight TEMPO_V1 ativo exige exatamente onze modelos, duas migrations e suas estruturas/checksums. Ele deve continuar recusando este candidato até uma revisão autorizada.** Atualizar a validação para a união das dezesseis tabelas sem relaxar nenhuma verificação financeira; contemplar a collation binária das cinco novas. Revisar também backup, permissões e ferramentas de deploy vinculadas ao inventário. Esses arquivos ativos foram preservados.
4. Preparar composição do serviço com `verificarToken(token, tx)`, prontidão da aplicação, `salaAutorizada`, hook em todos os encerramentos protegidos e worker de outbox com parada/retry controlados. Expor histórico por transporte autorizado e interface somente leitura; não permitir que seu acesso entre na sala ou dispare presença/tempo faturável. Validar o fluxo completo antes de liberá-lo.
5. Com backup verificado e janela coordenada com a exclusividade financeira existente, promover o candidato completo, copiar a migration versionada para a cadeia ativa e executar apenas o deploy aprovado. Não usar push, reset ou seed. Gerar o client ativo somente na promoção autorizada, validar os 16 modelos e os checksums antes de abrir tráfego.
6. Executar regressão financeira e verificação de estado; liberar por flag explícita apenas depois de tudo validado. Em falha, manter o runtime bloqueado; não desligar a proteção financeira para contornar preflight. O rollback deve preservar as novas tabelas/históricos e restaurar uma versão da aplicação compatível; qualquer remoção de dados exige decisão separada e backup.

## Limitações e pendências

- Nenhum teste MySQL real nesta entrega: DDL, travas, constraints e recuperação de processo real ainda precisam da validação autorizada.
- Persistência candidata não ativada; o ambiente atual continua em onze modelos. O frontend usa a mesa temporária e não oferece tela de histórico durável ainda.
- Integração do hook, worker, transporte e histórico na aplicação ativa depende da promoção/preflight e da validação descritos acima. Não existe variável que contorne essa barreira nesta entrega.
- O outbox usa marcação posterior à publicação e pode duplicar eventos. Seu lote é limitado; uma consulta com falha deve ser monitorada para não atrasar as demais.
- Ordem privada permanece no banco para recuperação/auditoria, sem criptografia de aplicação implementada. Definir acesso mínimo, retenção e backup antes de ativar.
- Não há importação de mesas temporárias antigas; sua memória não é histórico durável e não será apresentada como tal.

Não há pendência visual identificada nos cenários de desktop/tablet/celular emulados. Dispositivos físicos e outros navegadores não foram ensaiados.
