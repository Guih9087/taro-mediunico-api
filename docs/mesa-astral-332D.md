# Etapa 3.3.2-D — Mesa Astral persistente no MySQL dev

Atualização posterior: a [correção pontual de precisão no agendamento HTTP](agendamento-precisao-http.md) resolve a pendência temporal descrita neste relatório histórico. O preparador voltou a usar a API normal, sem o adaptador privado de datas.

Execução local em 14/11/2026. Base Git limpa: `2b98247`. Destino exclusivo da ativação: `127.0.0.1:3307/taromediunico_dev`. O servidor principal usa o `.env` local e a proteção financeira existente. Não houve push.

## Preflight, backup e restauração

- MySQL **8.4.13**, bind 127.0.0.1, porta 3307 e conta da API `taro_dev@127.0.0.1` confirmados por conexão real.
- Duas migrations anteriores concluídas, com checksums corretos; onze modelos ativos antes da promoção. Nenhuma consulta ou liquidação pendente; porta 3000 livre e nenhuma outra conexão da aplicação no dev. O advisory lock financeiro foi adquirido durante backup/deploy, impedindo outra instância de iniciar operações.
- Preflight financeiro anterior aprovado sem desligar a proteção. Candidato de dezesseis modelos e migration aditiva já validados na etapa C; nenhum DDL anterior foi alterado.
- `mysql.exe` e `mysqldump.exe` 8.4 disponíveis. Backup com entrada root oculta, general log desligado, retorno nativo zero e dump inspecionado antes de restaurar. Senha root não armazenada.

Backup privado preservado em:

```text
%LOCALAPPDATA%\TaroMediunico\backups\mesa-332d-670a810c-1a99-4183-978d-5f69398bb008\pre-mesa-astral.sql
```

Tamanho: **24.871 bytes**. SHA-256: `94d9ec7e6de6b08e7cdd82d0b48e66a5942e7a221d6ee6651f49463719a5ba77`.

Restauração comprovada no banco novo **`taromediunico_mesa_restore_332d`**, preservado ao final. Foram comparadas as doze tabelas anteriores (onze da aplicação e histórico), tipos, collations, índices, FKs, CHECKs, contagens e hashes de todas as linhas, inclusive os dois registros Prisma. A origem continha três usuários e um perfil de tarólogo, sem consultas/movimentos; esses dados foram preservados.

Hashes iguais entre origem e restauração:

- Estrutura: `19024f7747751c052dca7c4da989793ba9c54d1a732223ca6c6431c9cc7bf6f5`.
- Dados: `173d02216051102f4c08028f21059665d1f3b011901a1644f46dedd51d1d38a8`.

Os bancos shadow, tempo_validacao e mesa_validacao foram fotografados antes/depois da operação administrativa de backup/restauração; seus hashes e a autenticação das contas existentes permaneceram iguais. As operações seguintes usaram o destino dev protegido e a credencial existente de `taro_migrate`, sem criar/alterar contas ou executar escritas nesses três bancos. Nenhum serviço, porta ou banco existente foi excluído.

## Migration e promoção

Aplicada **uma única vez**, pelo executor protegido existente (`deployProtegido` → `npm run db:deploy` → guardião `prisma-local.js`):

```text
20261114000000_mesa_astral_v1
SHA-256: 490b72938fe56f402b50453e9c2643edb929445aa536c0e0e62c6da3995f911a
```

As duas migrations anteriores conservaram conteúdo/checksums. A terceira foi copiada do candidato sem alterações. Não foi executado push, reset, seed ou reparo de DDL. A restauração foi comprovada antes do deploy; o deploy foi confirmado antes de promover o schema.

Estrutura final conferida: **16 tabelas da aplicação + `_prisma_migrations`, 148 colunas, 54 índices, 27 FKs, 36 CHECKs efetivos e três migrations concluídas**. As cinco tabelas novas mantêm utf8mb4_bin e RESTRICT; as collations financeiras anteriores permanecem intactas.

`prisma/schema.prisma` reproduz o candidato autorizado. Prisma Client **6.19.3 / 16 modelos** gerado no destino ativo por executor offline, sem conexão de geração ao banco. A referência financeira de onze modelos e o candidato foram preservados. A validação ativa exige correspondência de schema/DMMF, histórico e estrutura completa.

## Integração ativa

- Flags explícitas acrescentadas ao `.env` local: `MESA_ASTRAL_PERSISTENTE=true` e `MESA_ASTRAL_CONFIRMACAO=ATIVAR_MESA_ASTRAL_NO_DEV`. Todos os bytes anteriores, incluindo ativação/marco financeiro e credenciais, foram preservados. Flags não são habilitadas automaticamente em produção/memória ou host remoto.
- Bootstrap usa os mesmos checks financeiros nas onze tabelas originais, mais o validador completo das dezesseis. Client incompatível, schema divergente, histórico incompleto ou flag parcial bloqueiam a aplicação. Banco com Mesa não abre pelo fluxo financeiro desligado.
- Serviço durável recebe autenticação transacional e fence de exclusividade; todos os comandos continuam limitados ao tarólogo autorizado, à sala e à consulta em andamento.
- Encerramento da mesa é hook na transação protegida, incluindo encerramento manual, cancelamento, worker e revogação de sessão quando termina a consulta. Falha do hook reverte o encerramento inteiro; liquidação/estorno mantêm suas regras anteriores.
- Worker da outbox inicia após recuperação financeira, publica operações já confirmadas a cada 250 ms, serializa por Consulta/revisão e marca depois de emitir. Repetições são possíveis e descartadas no frontend; falhas consecutivas bloqueiam a aplicação, sem descartar operações. Fechamento aguarda o ciclo pendente e libera o lock.
- Eventos existentes: `mesa_obter`, `mesa_comando`, `mesa_atualizada`. Histórico durável: `mesa_historico_obter`. O ACK não faz broadcast direto.
- Leitura HTTP autenticada: `GET /consultas/:id/mesa` e `GET /consultas/:id/mesa/historico`, com paginação por cursor e `Cache-Control: no-store`. Identidade é revalidada na transação; terceiro não acessa.
- Consultas encerradas exibem última mesa e histórico paginado, com ampliação somente das cartas reveladas. Essa leitura não entra no chat, não registra presença e não acumula tempo faturável. Cartas ocultas permanecem ocultas no histórico.
- A passagem AGENDADO → EM_ANDAMENTO recupera o snapshot atualizado mesmo quando a revisão da mesa ainda é zero; os controles são liberados somente depois dessa confirmação. Eventos repetidos comuns continuam descartados.

## Refinamento visual

Somente contraste ornamental: roda astrológica passou de opacidade .085 para .14; moldura de .65 para .78. No celular, .05 → .08 e .40 → .50, respectivamente. Linhas ficam mais perceptíveis com ornamentos ainda secundários às cartas. Tamanhos de cartas, dimensões da mesa e animações aprovadas não foram alterados. Inspeção visual de capturas desktop/mobile realizada; CSP preservada, sem dependências adicionais.

## Testes e resultados reais

**MySQL dev / servidor principal real: 12 grupos aprovados**, HTTP/JWT/Socket.IO, conexões InnoDB, Edge desktop/mobile e processos Node reais:

1. Contas sintéticas identificadas, login, agendamento HTTP com débito/política no commit e início protegido válido.
2. Petit Lenormand/Linha de três, permutação privada de 36 cartas distintas, ordem persistida e distribuição sem repetição.
3. Revelação individual recebida pelo outro participante via outbox, correspondente à operação confirmada; nenhuma identidade oculta.
4. Cliente, terceiro, JWT inválido, socket sem sala e comando incompatível recusados; chat preservado.
5. Refresh real de ambos os perfis, linhas, responsividade 390/1440 px e cronômetro bilateral no Edge com MySQL. Sem erros JS/CSP/console.
6. Mesmo UUID idempotente, colisão com conteúdo diferente e revisão antiga recusada.
7. Lock real manteve comando Socket pendente; depois de liberado, confirmou. Dois sockets disputaram a mesma revisão, com apenas um sucesso.
8. Processo Node encerrado e reiniciado: mesma instância, revisão, UUIDs, cartas e revelações recuperados. Prontidão anterior não foi reutilizada; ambos precisaram confirmar novamente.
9. Segunda tiragem preservou a primeira no histórico; snapshot/histórico expõem somente cartas reveladas.
10. Finalização pelo coordenador ativo fechou a tiragem na transação financeira e liquidou uma única vez. Exemplo observado: **9.390 ms faturáveis, 46 centavos cobrados e 2.954 centavos estornados**, usando a regra existente de truncamento. Nova finalização não duplicou crédito.
11. Histórico visual após encerramento sem aumentar quantidade de presenças ou tempo; tentativa de entrar/comandar consulta finalizada recusada.
12. Novo reinício conservou encerramento e histórico somente leitura.

Relatório real final privado: `testes-integrados-851a195f-52fe-468e-aede-72fab69bb1e5.json`, na mesma pasta do backup. Uma primeira execução parou no teste 7 por enviar comando antes do limite de 100 ms do socket; foi corrigida a coordenação do teste, sem alteração do limite, dados, migration ou permissões. A migration não foi repetida. Ambas as execuções limparam seus próprios registros.

Validações adicionais:

- `npm test`: **421 aprovados, zero falhas/ignorados**, incluindo seis verificações novas de ativação, client, fence, modo desligado, mudança de status e rollback do hook.
- `node tests/browser/mesa-astral.cjs`: **cinco grupos aprovados**, desktop/tablet/mobile, animações, ampliação, sincronização, reconexão e movimento reduzido; zero erros JS/CSP/console. Persistência em memória.
- `node tests/browser/atendimento-protegido.cjs`: **cinco grupos aprovados**, com Prisma simulado; zero erros JS/CSP/console. Não confundir esse ensaio com os doze grupos MySQL acima.
- Iniciador/parada do servidor principal foram exercitados; sintaxe JS/PowerShell e diff verificados.
- Demonstração persistente pelo navegador real: login dos dois perfis, prontidão, início de consulta AGENDADA, preparação/embaralhamento/distribuição/revelação pelos botões e refresh passaram. Cronômetros observaram 00:01 em ambos; mobile sem overflow e nenhum erro JS/CSP/console. Relatório sanitizado adicional em `%TEMP%\mesa-d-demo-visual.json`.

## Limpeza e demonstração retida

Os testes integrados usam manifesto de e-mails exatos e UUID, sem exclusão por LIKE. A limpeza valida contas, relações, movimentos, eventos e atores; remove mesa/cartas/outbox na mesma transação que os registros sintéticos financeiros. Dependências externas ou counts divergentes impedem a limpeza inteira. Resultado: **CONFIRMADA**, com estrutura e dados anteriores iguais ao inventário pós-migration, inclusive os três usuários e o perfil originais. IDs/autoincrementos consumidos pelos testes não são rebobinados.

A demonstração usa **outro manifesto**, `mesa332d-demo-UUID`: duas contas sintéticas e consultas reais identificadas são preservadas deliberadamente para o desenvolvedor. Um crédito inicial exclusivamente sintético é lançado pelo preparador local, sem recarga pública ou alteração de saldos anteriores. Esses registros não são apresentados como resíduos dos testes limpos. Senhas locais são novas para essas contas, entregues em arquivo privado e DPAPI CurrentUser; nenhuma senha MySQL é alterada.

## Como acessar a Mesa persistente

É o **servidor principal local**, com MySQL dev e proteção financeira ativa. Para iniciar no próprio terminal:

```powershell
npm start
```

Se ele já estiver ativo em segundo plano pelo helper, não iniciar outra instância. Helper disponível:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Servidor-Mesa-Dev.ps1 -Acao iniciar
```

Preparar ou reencontrar a consulta sintética de demonstração:

```powershell
node scripts/preparar-mesa-persistente-demo.js
notepad "$env:LOCALAPPDATA\TaroMediunico\mesa-persistente-demo\acesso-local.txt"
```

O comando imprime somente URL, horário e caminho do arquivo privado, sem senhas. A rota confirmada segue `http://127.0.0.1:3000/#/atendimento/ID`, com **ID real indicado no arquivo**, sem fixar consulta inexistente. Se a anterior terminou, o preparador agenda outra pelas regras normais. Ele reaproveita contas próprias; não troca suas senhas ou modifica contas anteriores.

Na renovação foi observada recusa temporal do guardião financeiro: em três inserções sintéticas revertidas, `criadoEm` fornecido pelo driver ficou 3–5 ms adiante de Date.now. A transação recusada reverteu consulta/débito. Nenhuma tolerância foi acrescentada à API ou regra financeira. Para preparar **somente a fixture identificada**, o script chama o mesmo serviço de agendamento, fixa `criadoEm` no relógio JS atual e registra a política protegida na mesma transação do débito e idempotência, conferindo o dono atual do advisory lock. Essa composição é privada ao preparador e limitada aos dois IDs do manifesto; a interface e as ações subsequentes usam o servidor principal normal. A diferença de precisão permanece como limitação do agendamento HTTP normal, que pode recusar e exigir nova tentativa.

Essa composição sintética foi exercitada com MySQL real: repetir o preparador retornou a mesma consulta; política TEMPO_V1 e um único débito foram conferidos. O percurso de início, tiragem, revelação e refresh passou novamente no Edge desktop/mobile, sem erros JS/CSP/console; relatório sanitizado em `%TEMP%\mesa-d-demo-fixture-visual.json`. As inserções diagnósticas foram revertidas e a consulta usada no ensaio foi encerrada pelo atendimento protegido antes de disponibilizar outra agendada.

1. Abrir a URL do arquivo no navegador normal e entrar com **Cliente**.
2. Abrir a mesma URL em janela anônima/outro navegador e entrar com **Tarólogo**.
3. Ambos clicam em **Estou pronto para a consulta**. Aguardar o horário agendado; o tarólogo escolhe **Iniciar consulta** e confirma.
4. No tarólogo, Petit Lenormand / Linha de três → **Preparar tiragem → Embaralhar → Distribuir**. Revelar individualmente; cliente acompanha e amplia somente as reveladas.
5. Atualizar as duas janelas: confirmar a mesma tiragem/revelações. Confirmar prontidão novamente quando solicitado pelo atendimento.
6. Encerrar/reiniciar o servidor e voltar à **mesma rota**: mesma mesa vem do MySQL. Ambos renovam prontidão para continuar. A pausa/reconexão segue o limite existente de 60 segundos; depois disso a consulta pode encerrar com histórico preservado, sem apagar cartas ou reabrir tempo.
7. Finalizar consulta e atualizar: histórico permanece somente leitura, inclusive cartas ainda ocultas.

Para encerrar a instância em primeiro plano: **Ctrl+C**. Para a iniciada pelo helper:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Servidor-Mesa-Dev.ps1 -Acao parar
```

A parada confere PID, instante de início e caminho absoluto do comando registrado. Não encerra MySQL ou processos divergentes. Para reiniciar, `npm start` no terminal ou helper com `-Acao iniciar`. O `.env` conserva a ativação persistente nesta etapa; não voltar a flags financeiras desligadas.

## Arquivos e limites

- Schema ativo e cópia exata da terceira migration na cadeia ativa.
- `src/db/estrutura-mesa.js`; preflight/bootstrap/runtime financeiro; serviço financeiro com hook opcional; novo `mesa-astral/runtime.js`; adaptador, outbox e transporte persistentes; registro no servidor/chat e rotas autenticadas.
- Frontend da mesa/sala e CSS ornamental; histórico e atualização dos controles após início.
- Ferramentas `mesa-dev-operacoes.js`, `mesa-dev-promover.js`, `Mesa-Dev-332D.ps1`, `Servidor-Mesa-Dev.ps1`, `preparar-mesa-persistente-demo.js` e helper privado de credenciais.
- Validadores existentes reaproveitados, limpeza sintética estendida com opção explícita, referência offline preservada em onze modelos e demonstração em memória isolada das flags novas.
- Testes de ativação/integração/browser e expectativas de promoção/inventário atualizadas; relatórios anteriores conservados com links para esta etapa.

Sem teste de dispositivo físico, queda do serviço MySQL/máquina ou produção. Outbox continua com entrega ao menos uma vez. Retenção e criptografia de aplicação da ordem privada não foram introduzidas; banco e backup exigem o acesso restrito já descrito. Backup pré-migration e banco restaurado permanecem privados/preservados; não são um mecanismo automático de downgrade com remoção de histórico.

Commit estável e estado final do Git são informados no fechamento da entrega. Nenhum backup, senha, token, dado sintético ou client gerado é versionado.

## Invent?rio completo de arquivos desta entrega

```text
docs/mesa-astral-332C.md
docs/mesa-astral-332D.md
docs/mesa-astral-persistencia-preparada.md
prisma/migrations/20261114000000_mesa_astral_v1/migration.sql
prisma/schema.prisma
public/css/mesa-astral.css
public/js/celestial/atendimento.mjs
public/js/celestial/mesa-astral.mjs
scripts/Mesa-Dev-332D.ps1
scripts/Mesa-Persistente-Demo-Acesso.ps1
scripts/Servidor-Mesa-Dev.ps1
scripts/backup-atendimento-dev.js
scripts/executar-mesa-astral-isolada.js
scripts/mesa-astral-offline.js
scripts/mesa-dev-operacoes.js
scripts/mesa-dev-promover.js
scripts/mesa-mysql-estrutura.js
scripts/mesa-mysql-isolado.js
scripts/mysql-integration-safety.js
scripts/preparar-mesa-persistente-demo.js
server.js
src/controllers/mysql/consultas.controller.js
src/db/estrutura-mesa.js
src/routes/consultas.routes.js
src/services/atendimento/bootstrap.js
src/services/atendimento/preflight.js
src/services/atendimento/runtime.js
src/services/atendimento/servico-persistente.js
src/services/chat.service.js
src/services/mesa-astral/outbox.js
src/services/mesa-astral/runtime.js
src/services/mesa-astral/servico-persistente.js
src/services/mesa-astral/socket-persistente.js
tests/atendimento-ativacao.test.js
tests/atendimento-migration.test.js
tests/browser/mesa-astral.cjs
tests/integridade-offline.test.js
tests/mesa-astral-ativacao.test.js
tests/mesa-astral-candidato.test.js
tests/mysql-real/mesa-dev-browser.cjs
tests/mysql-real/mesa-dev-integrada.cjs
```
