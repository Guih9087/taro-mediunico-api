# Etapa 3.3.2-C — validação MySQL e acesso visual

Etapa posterior: [3.3.2-D — ativação persistente no dev](mesa-astral-332D.md). O texto abaixo conserva o estado histórico da validação isolada; a demonstração atual usa o servidor principal/MySQL conforme o relatório D.

Execução em 14/11/2026, com autorização expressa para **somente** `taromediunico_mesa_validacao`, em `127.0.0.1:3307`. Não houve promoção do schema/client ativos nem ativação da mesa na aplicação principal. Nenhum push realizado.

## Preflight e escopo

Base Git: `0b809ee51dbdd6dccc66ae86a88c3d75e39b8a61`. As alterações locais eram as ferramentas desta etapa; schema e três migrations aprovadas estavam versionados e sem alterações. O guardião principal `src/db/destinos.js` foi preservado. O guardião adicional `scripts/mesa-mysql-isolado.js` aceita exclusivamente o novo banco, TCP 127.0.0.1:3307 e as duas contas indicadas abaixo; recusa dev, shadow, tempo_validacao, outra porta/host e parâmetros de socket.

Preflight administrativo confirmou MySQL **8.4.13**, bind `127.0.0.1`, porta 3307, ausência prévia do banco e das contas novas, general log desligado e ausência de roles obrigatórias/revogação parcial. Antes do DDL foram fotografados metadados e conteúdo das 24 tabelas dos três bancos protegidos, além da autenticação das contas preexistentes. Somente hashes e contagens foram registrados.

O schema candidato de 16 modelos foi gerado numa cadeia temporária com as três migrations. O Prisma Client de 16 modelos foi gerado e validado fora de `node_modules/.prisma/client`; o client ativo permaneceu com os onze modelos anteriores. A cópia de deploy não recebe shadow. Não foi usado db push, reset, seed, alteração de serviço ou porta.

Uma primeira tentativa encerrou no preflight sem escritas registradas; a limpeza da DLL nativa carregada no Windows impediu gravar seu diagnóstico final. A entrada administrativa foi refeita, sem conservar a senha anterior. O preflight seguinte voltou a confirmar banco e contas ausentes. Após a correção, clientes nativos usados ficam em TEMP, sem segredos, para inspeção/remoção depois da saída do processo. Houve **uma única tentativa de deploy**, bem-sucedida, sem reparos de DDL.

## Provisionamento

| Item | Resultado |
| --- | --- |
| Banco novo | `taromediunico_mesa_validacao`, utf8mb4 / utf8mb4_unicode_ci |
| Migrador novo | `taro_mesa_migrate@127.0.0.1`: SELECT, INSERT, UPDATE, CREATE, ALTER, INDEX, REFERENCES, exclusivamente nesse banco |
| Conta de teste nova | `taro_mesa_teste@127.0.0.1`: SELECT, INSERT, UPDATE, DELETE, exclusivamente nesse banco |
| Contas anteriores | Não alteradas; autenticação comparada antes/depois |
| Credencial administrativa | Entrada local oculta, somente em memória/pipe; não armazenada |
| Credencial de teste | Windows DPAPI CurrentUser, ACL exclusiva, em `%LOCALAPPDATA%\TaroMediunico\mesa-validacao\acesso.dpapi`; não aparece em Git/logs/relatórios |

As senhas aleatórias das contas não foram incluídas nos argumentos dos processos. O migrador não possui DROP nem acesso aos outros bancos. A conta de teste confirmou recusa real de leitura de `taromediunico_dev`, `taromediunico_shadow` e `taromediunico_tempo_validacao`.

## Migrations e estrutura efetiva

Aplicadas exclusivamente no banco autorizado:

| Migration | SHA-256 conferido no histórico |
| --- | --- |
| `20261110000000_inicial` | `f36f1e78142ec70524dbdd0b873e0c6aabf7974f40584e2b64bd322fc15ca086` |
| `20261113000000_atendimento_tempo_v1` | `b342e8f695c5658631c4c74771b7979b58839a666e694bf4a6ce94015a747597` |
| `20261114000000_mesa_astral_v1` | `490b72938fe56f402b50453e9c2643edb929445aa536c0e0e62c6da3995f911a` |

Histórico com três migrations concluídas, sem rollback ou estado parcial. Foram conferidas **16 tabelas de aplicação + `_prisma_migrations`, 148 colunas, 54 índices, 27 FKs e 36 CHECKs efetivos**. Verificação incluiu tipos, nulabilidade, defaults, auto incremento, collations por coluna/tabela, índices sem prefixos, FKs compostas com RESTRICT e destino exato. Não foram encontrados triggers, rotinas ou eventos inesperados.

As dezesseis tabelas são InnoDB. As cinco da mesa mantêm utf8mb4_bin; as onze anteriores e suas collations especiais financeiras foram conservadas conforme o DDL original. Nenhuma migration candidata precisou ser alterada para passar no MySQL.

## Testes MySQL reais

Execução final: **10 grupos aprovados, 0 falhas**, com conexão MySQL real, SDK isolado e dados identificados por prefixo UUID exclusivo da execução.

1. Consulta sintética criada pelos serviços existentes, seleção Lenormand/método/edição, permutação de 36 cartas com aleatoriedade do servidor, distribuição de três identidades distintas, correspondência com a ordem armazenada e revelação individual. Snapshot do cliente sem identidade das duas cartas ocultas. Estado financeiro idêntico antes/depois das ações da mesa.
2. Idempotência durável, UUID reutilizado com conteúdo diferente, revisão antiga e perda de resposta injetada **depois de commit real**. Retentativa com o mesmo UUID não repetiu a revelação/operação.
3. Conexões MySQL independentes com CONNECTION_IDs distintos. Um lock real de Consulta manteve o outro comando pendente; depois da liberação o comando terminou. Dois comandos disputando a mesma revisão confirmaram somente um resultado.
4. Exceções injetadas após escrita de posição, revisão e operação provocaram rollback real: nenhuma revelação/revisão/outbox parcial permaneceu.
5. Treze testes negativos reais de CHECK, UNIQUE e FK, sempre revertidos. MySQL retornou 3819 para seis CHECKs, 1062 para unicidades e 1451/1452 para integridade referencial; unicidade da tiragem aberta também foi recusada pelo conector como P2002.
6. JWT inválido, cliente tentando comandar, terceiro, outro tarólogo, conta revogada e conexão sem sala foram recusados sobre os dados reais.
7. Outbox publicou somente dados confirmados; falha após emissão/antes da marcação produziu repetição do mesmo evento, descartada pelo consumidor por revisão/UUID. Cartas ocultas não apareceram nos eventos.
8. **Processos Node reais foram interrompidos** em três pontos: transação aberta antes do commit, após commit antes de resposta e após publicar antes de marcar. O MySQL reverteu a primeira operação e conservou a segunda; outro processo recuperou snapshot/outbox. O serviço MySQL e outros processos não foram encerrados.
9. Duas sessões Socket.IO/JWT reais sobre MySQL: nenhum broadcast inline no comando; eventos vieram da outbox. A sequência `[1,1,2,3,4]` foi reconciliada em quatro atualizações efetivas pelo mesmo filtro do frontend. Reconexão recebeu o snapshot persistido correto.
10. Encerramento protegido existente com hook da mesa na mesma transação, via composição exclusiva do teste: falha do hook reverteu ambos. No sucesso, cinco segundos de relógio lógico controlado produziram cobrança de 25 centavos e estorno único de 2.975 centavos, preservando o histórico somente leitura e recusando novas revelações. Carteira e regras financeiras da aplicação não foram modificadas.

Na primeira execução houve um teste negativo com expectativa incorreta: alterar carta já distribuída era barrado primeiro pela FK RESTRICT, em vez de atingir o índice UNIQUE. O teste de unicidade foi isolado em cartas não distribuídas e a recusa da FK recebeu teste próprio. Não houve correção de dados/estrutura nem relaxamento de constraint; a reexecução passou.

As pausas usadas para coordenar locks, falhas de resposta e relógio financeiro são estímulos de teste; o armazenamento, os locks, commits, rollbacks, conexões e interrupções de processos são reais. Não foi simulado MySQL. Não foi testada queda do servidor MySQL ou da máquina.

## Outras validações e limpeza

- `npm test`: **415 testes aprovados, zero falhas**. Inclui seis testes do guardião/helper desta etapa.
- `node tests/browser/mesa-astral.cjs`: **cinco grupos aprovados**, desktop/mobile emulado, permissões, sincronização, reconexão e animações preservadas; nenhum erro JavaScript/console ou violação CSP.
- `node tests/browser/atendimento-protegido.cjs`: **cinco grupos aprovados**, incluindo pausa/reconexão, encerramento e mobile; nenhum erro JavaScript/console ou violação CSP. Os cenários de navegador usam memória/Prisma simulado e não substituem os testes MySQL acima.
- Acesso do iniciador real em `http://127.0.0.1:3103/#/atendimento/7` foi conferido com as duas credenciais locais: login, início HTTP autorizado da consulta, três revelações sincronizadas e reconexão com o mesmo snapshot. Esse acesso é **em memória**.
- Limpeza MySQL confirmada: somente usuários/e-mails, consultas e relações sintéticas do manifesto UUID foram apagados, numa transação. Mensagens/avaliações externas ou vínculos inesperados impedem a limpeza. A FK circular mesa/tiragem foi desfeita apenas nos registros identificados, antes de removê-los.
- Conferência posterior encontrou **zero registros nas dezesseis tabelas de aplicação**; banco, estrutura, contas e três migrations foram preservados.
- Hash antes/depois dos bancos protegidos e da autenticação das contas anteriores foi idêntico. Reexecuções posteriores utilizaram somente a conta restrita e repetiram a negação de acesso aos três bancos protegidos.
- Schema ativo, candidato e Prisma Client ativo conservaram seus hashes. Nenhum arquivo financeiro, `.env`, schema ativo ou migration ativa foi modificado.

Relatórios sanitizados de execução permanecem em TEMP, fora do Git. O primeiro provisionamento completo registra o inventário, hashes externos e o teste negativo inicialmente falho; a reexecução final registra dez grupos aprovados e os treze resultados negativos. Não foram versionados dumps, dados sintéticos, backups, tokens, senhas ou SDKs gerados.

## Arquivos desta etapa

- `scripts/mesa-mysql-isolado.js`: guardião adicional, manifesto/hash, client/cadeia isolados e verificação de identidade/grants.
- `scripts/mesa-mysql-estrutura.js`: comparação da estrutura efetiva com os três DDLs e schema candidato.
- `scripts/provisionar-mesa-mysql.js`, `Validar-Mesa-MySQL.ps1`: preflight/provisionamento autorizado e entrada administrativa oculta. Banco/contas existentes bloqueiam novo provisionamento; não há reparo automático.
- `scripts/Testar-Mesa-MySQL.ps1`: reexecução com ambiente limpo e credencial DML restrita; não solicita root nem executa migrations.
- `scripts/Mesa-Validacao-Segredos.ps1`: armazenamento DPAPI local.
- `tests/mysql-real/mesa-astral.cjs`, `mesa-worker.cjs`: cenários reais, processos independentes e limpeza por manifesto.
- `tests/mesa-astral-mysql-guardiao.test.js`: testes offline de destino, preflight, cadeia/client e helpers privados.
- `scripts/executar-mesa-astral-isolada.js`, `Mesa-Demo-Acesso.ps1`: demonstração em memória com consulta inicialmente agendada, senhas efêmeras locais, ACL e parada limitada ao processo registrado.
- `tests/mesa-demo-acesso.cjs`: ensaio explícito de login/início/tiragem/reconexão no iniciador acessível ao usuário.
- Este relatório e referência adicionada ao relatório anterior.

## Como visualizar e experimentar

No diretório do projeto, iniciar em um terminal:

```powershell
node scripts/executar-mesa-astral-isolada.js
```

Endereço confirmado: **http://127.0.0.1:3103/#/atendimento/7**. Se a demonstração já estiver rodando, usar esse endereço; não iniciar outra instância na mesma porta.

As credenciais efêmeras são geradas em cada inicialização e entregues somente no arquivo local protegido. Abrir:

```powershell
notepad "$env:LOCALAPPDATA\TaroMediunico\mesa-demo\acesso-local.txt"
```

1. No navegador normal, abrir a rota e entrar com o perfil **Cliente** do arquivo.
2. Em outro navegador ou janela anônima, abrir a mesma rota e entrar com o perfil **Tarólogo**. Duas janelas normais do mesmo navegador compartilham sessão e não servem para separar os perfis.
3. O tarólogo clica em **Iniciar consulta #7** e confirma. A consulta é sintética; nenhum saldo real é utilizado.
4. Seleciona Petit Lenormand / Linha de três cartas e clica em **Preparar tiragem**, **Embaralhar**, **Distribuir**.
5. Clica em cada carta para revelar; o cliente acompanha. Ambos podem ampliar cartas já reveladas.
6. Atualiza o navegador e entra novamente, se necessário: o mesmo processo em memória conserva o estado. O cliente nunca controla os comandos.
7. Pode encerrar a tiragem e preparar outra. A finalização da consulta bloqueia novas operações.

**Limite explícito:** reiniciar esse iniciador apaga a mesa em memória e gera novas senhas/consulta agendada. Ele não comprova retomada MySQL. A recuperação MySQL após interrupção foi validada pela suíte real separada; a interface persistente ainda depende da integração autorizada. Não há acesso visual persistente anunciado nesta etapa.

Para encerrar a demonstração iniciada no próprio terminal, usar **Ctrl+C**. Se estiver em segundo plano, no diretório do projeto:

```powershell
node scripts/executar-mesa-astral-isolada.js --parar
```

A parada verifica PID, horário de início e comando do processo registrado; recusa processos divergentes. Não encerra MySQL ou o servidor normal. Depois, para executar a aplicação normal com o `.env` preservado:

```powershell
npm start
```

Para reproduzir **somente** os testes MySQL já provisionados, sem root/DDL e sem exibir a credencial restrita:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Testar-Mesa-MySQL.ps1
```

Esse comando requer a mesma conta Windows que possui o DPAPI local. O provisionador não deve ser repetido: ele recusa banco ou contas já existentes. As execuções de teste iniciam apenas se as dezesseis tabelas de aplicação estiverem vazias e a estrutura/histórico forem os esperados.

## Pendências e limites

- A mesa não foi ativada em `taromediunico_dev`. Preflight principal de onze modelos, client ativo, dados e proteção financeira continuam intactos.
- Falta promoção coordenada/autorizada dos preflights, client/schema, hook, worker e interface de histórico na aplicação principal. A autorização desta etapa não cobre isso.
- A demonstração visual é em memória. A suíte real prova persistência/recuperação isolada, mas não oferece ainda uma aplicação visual persistente de produção.
- Não houve teste em dispositivo físico, outro navegador ou queda do serviço MySQL/máquina.
- SDKs temporários sem segredos são retidos no Windows após uso nativo; não entram no Git. Dados de teste foram removidos; o banco e suas três migrations permanecem.

Commits e estado final do Git são informados no fechamento da entrega.
