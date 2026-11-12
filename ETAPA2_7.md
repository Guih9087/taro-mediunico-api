# Etapa 2.7 — integracao funcional MySQL

Resultado consolidado: **21 cenarios reais com rollback e cinco cenarios com
commit/concorrencia aprovados; limpeza real aprovada, sem registros sinteticos
remanescentes**. Os cinco casos e a limpeza foram executados interativamente e
confirmados pelo usuario no encerramento; nao foram repetidos para este commit.

## Execucao real realizada

Destino confirmado antes de escrever: MySQL 8.4.13, 127.0.0.1:3307,
`taro_dev@127.0.0.1`, exclusivamente `taromediunico_dev`.

O iniciador limpa o ambiente herdado e o runner valida a URL com o guardiao
existente antes de importar/instanciar Prisma. A identidade efetiva tambem e
verificada antes de qualquer escrita. Nenhuma conexao e feita ao shadow.

O servidor HTTP, rotas, middlewares JWT, controllers, services e driver sao
reais. Em modo rollback, uma dependencia de banco no processo isolado de testes
encaminha as operacoes para a transacao SQL externa do cenario. Os callbacks
`$transaction` internos reutilizam essa transacao; nao sao commits independentes.
Essa limitacao nao pode provar concorrencia, retry de deadlocks ou recuperacao
de commits. Os testes de commit preparados usam as transacoes reais do app,
sem esse redirecionamento transacional.

Cobertura real aprovada:
- Cadastro, hash de senha, login, consulta autenticada de saldo, recusa sem
  token e recusa de perfil sem privilegios administrativos.
- Cadastro e persistencia do perfil, valores em centavos e consulta publica
  sem campos privados. A aprovacao do perfil sintetico e preparacao de fixture,
  nao um teste do fluxo administrativo.
- Agendamento por tarifa por minuto, snapshot de tarifa, debito e saldo;
  replay da mesma chave, conflito por payload divergente e preservacao da tarifa.
- Cancelamento, estorno integral e recusa de segundo cancelamento sequencial.
- Saldo insuficiente, sem consulta/debito e com reversao externa da reserva.
  A fronteira propria do service tambem foi exercitada nos casos com commit
  posteriormente confirmados pelo usuario.
- Quinze entradas invalidas rejeitadas por CHECKs, incluindo saldo/tarifas
  negativos, duracao/fim/calculo, movimento zero, INT_MIN, credito negativo,
  chave vazia, nota e operacao idempotente incompleta.
- Validacao HTTP de tarifa excessiva antes de persistir.
- Unicidade de email e de chave financeira, FK para pai comprovadamente ausente.
- Rollback SQL real apos gravacoes reais e falha proposital no callback.

As quinze entradas invalidas identificaram treze constraints distintas nos
erros nativos. Algumas entradas violam mais de uma regra; nao se afirma
isolamento comportamental individual das 14 CHECKs. O ENFORCED das 14 ja foi
confirmado na etapa anterior, sem repetir auditoria estrutural.

Execucao com rollback acompanhada pelo agente: namespace
`e27-ad84823e-e68c-435f-9d99-8b7c108a4d4b`.
O inventario final dos emails sinteticos retornou **zero registros restantes**.
Nao houve commit de fixtures nem DELETE nessa execucao com rollback. Na execucao
interativa posterior houve fixtures com commit e limpeza real, confirmados pelo
usuario. Rollbacks podem
consumir numeros AUTO_INCREMENT; nenhuma redefinicao desses contadores e feita.

## Problema identificado e corrigido

CHECKs reais chegam pelo Prisma 6.19.3 como
`PrismaClientUnknownRequestError`, com codigo nativo MySQL 3819 na mensagem,
sem `code=P2004`. O mapeador anterior preservava esse erro desconhecido, em vez
de classifica-lo como violacao de integridade.

`src/db/helpers.js` agora reconhece P2004, P2010/3819 e o formato observado do
conector nativo 6.19.3, exigindo classe, versao, codigo e mensagem de CHECK.
Devolve 409 com mensagem generica. Erros desconhecidos sem essa assinatura
continuam preservados. A regressao offline verifica os reconhecimentos e as
recusas, e os casos reais verificam a classificacao dos erros do servidor.
Nenhuma regra SQL ou migration foi modificada.

Durante a preparacao, SAVEPOINT por `$executeRaw` foi recusado com MySQL 1295
no protocolo preparado. Esse caminho foi removido do harness; nao se atribui
essa limitacao do harness a um defeito dos fluxos da aplicacao.

## Cinco cenarios com commit concluidos

1. Duas requisicoes HTTP simultaneas com a mesma chave e um unico debito.
2. Requisicoes concorrentes com chaves distintas, saldo limitado e mesma agenda.
3. Dois cancelamentos simultaneos e somente um estorno.
4. Falha injetada apos movimento gravado, verificando rollback da transacao
   propria do service sobre fixtures confirmadas.
5. Commit real seguido de falha de resposta injetada, recuperacao sem novo debito.

`taro_dev` nao tem DELETE. Antes de criar fixtures com commit, o modo opcional
exige senha protegida da conta existente `taro_migrate`, valida somente sua URL
dev, confirma sua identidade e o grant DELETE no principal. Nao chama CLI Prisma
nem usa credencial de migracao para executar migrations. Se essa autenticacao
falhar, somente os cinco casos com commit permanecem bloqueados.

Em um Windows PowerShell interativo, na raiz do projeto:

```powershell
powershell.exe -NoProfile -File .\scripts\Testar-MySQL.ps1 -ComCommit
```

Digitar a senha existente apenas no prompt oculto. Nao enviar senha pelo chat,
nao usar argumentos com senha e nao modificar `.env`. Nenhuma credencial e
persistida. Strings gerenciadas podem existir em memoria ate a coleta de lixo;
BSTR e buffer de envio sao limpos pelo iniciador.

Limpeza preparada: UUID por execucao, emails exatos comprovadamente ausentes
antes da criacao, IDs encontrados somente nesses emails e marca `nome=UUID`.
Verifica participantes, movimentos, operacoes e dependencias antes de DELETE.
Recusa relacoes externas; apaga em ordem de FKs e em transacao unica, com filtros
de IDs e donos. Nao apaga mensagens/avaliacoes que os testes nao criaram.
Limpeza foi verificada com mocks de seguranca e **aprovada no MySQL na execucao
interativa informada pelo usuario**. Uma interrupcao abrupta do processo ou falha de limpeza pode deixar
fixtures confirmadas; o relatorio lista apenas os IDs/emails da propria execucao
para tratamento separado, sem remocao automatica de execucoes anteriores.

Para repetir somente o modo com rollback, sem senha adicional:

```powershell
powershell.exe -NoProfile -File .\scripts\Testar-MySQL.ps1
```

## Arquivos e validacoes

Modificados nesta etapa: `src/db/helpers.js`, `tests/erros-idempotencia.test.js`.
Criados: este relatorio, `scripts/Testar-MySQL.ps1`, `scripts/testar-mysql.js`,
`scripts/mysql-integration-safety.js`, `tests/mysql-real/fluxos.cjs` e
`tests/mysql-integration-safety.test.js`.

Os oito nao rastreados encontrados no inicio eram:
`ETAPA2_6_4_A2.md`, `scripts/Deploy-Inicial.ps1`, `scripts/Preflight-MySQL.ps1`,
`scripts/deploy-inicial.js`, `scripts/estrutura-inicial.js`,
`scripts/preflight-mysql.js`, `tests/deploy-inicial.test.js` e
`tests/preflight-mysql.test.js`.

Suite offline no encerramento: **128 aprovados, zero falhas, ignorados ou cancelados**.
`npm run check`, sintaxe dos novos JS/CJS, parser PowerShell e
`git diff --check` aprovados. Os testes reais ficam fora do glob offline e
somente sao chamados pelo iniciador explicito; a suite offline nao abre MySQL.

Checkpoint anterior: main, HEAD `d2ecab2ad09f70376aecc5771b3901fba109df6e`.
Encerramento autorizado com o quinto commit local, sem push. `.env`, credenciais, servicos, portas, schema,
migration, lock, guardiao e dependencias preservados. Nao houve deploy, seed,
DDL, reset ou exclusao/modificacao de registros preexistentes.

O teste offline do contrato SQL deixou de chamar a verificacao operacional de
HEAD do antigo iniciador de deploy. O contrato continua testado sem conexao;
o iniciador historico permanece restrito ao HEAD original e nao deve ser usado
para repetir a migration ja aplicada. Nenhuma protecao operacional foi alterada.

Pendencias: visibilidade de rotinas e eventos; harness de seguranca parcialmente equivalente; corridas de
administracao, desativacao, avaliacoes e chat; tres alertas altos deepmerge-ts.
O proximo fluxo recomendado e aprovacao administrativa
do tarologo, seguida de atendimento/finalizacao e avaliacao autenticada.
