# Validação do desenvolvimento contínuo

Resultados por ciclo abaixo. Consulte o [guia atualizado](AMBIENTE-CLOUD.md) para os comandos e o [roadmap](ROADMAP.md) para o estado atual.

## Registro original do ciclo 01

**VALIDADO** no Codex Cloud Linux com Node 24.24.0, npm 11.21.3, Prisma 6.19.3, MySQL Community 8.4.13, Chromium 156 e Playwright Core 1.66.0. Reprodução no [guia](AMBIENTE-CLOUD.md). Todos os dados de teste são sintéticos.

| Execução | Resultado observado |
| --- | --- |
| db:validate:offline, db:generate:offline, check | Passaram. O check verifica server.js. Também houve verificação de sintaxe dos módulos alterados |
| node --test com filtro Linux | 489 aprovados, zero falhas. Base de 484 e cinco testes adicionais. DPAPI e ACL excluídos |
| node tests/mysql-real/cadastro.cjs --vazio | Sete migrações sem usuários nem eventos artificiais |
| test:central -- --api | Migração incremental com legado, controle de acesso, dados protegidos, auditoria, concorrência e revogação em grupo |
| test:central | API e Chromium, oito abas, foco, filtros, isolamento de respostas atrasadas e encerramento de sessões. Minha conta e Central em 375, 768, 1280 e 1920 px |
| test:cadastro, test:cadastro:historico, test:cadastro:ui | Passaram em instâncias descartáveis durante o ciclo |
| node tests/mysql-real/cadastro.cjs --acesso | Recuperação, contatos simulados, alteração de senha, JWT e dois sockets revogados |

A validação do MySQL conferiu 25 tabelas da aplicação, 216 colunas, 74 índices, 38 FKs e 36 checks efetivos. O executor aplicou a sétima migração sobre as seis anteriores com registros legados. Outro processo Node com novo Prisma Client leu eventos e sessões no mesmo MySQL. Isso cobre reinício do processo da aplicação, sem reiniciar o servidor de banco.

Em MySQL, duas revogações concorrentes encerraram uma sessão uma única vez. O socket fechou, a reconexão falhou e o HTTP devolveu 401. Outra sessão continuou válida. A resposta para e-mail desconhecido e senha errada foi idêntica. A suíte Linux cobre também carteiras, agendamentos, atendimento e Mesa. O teste específico de revogação com o outro participante em sala usou memória. A regressão de acesso e as duas modalidades da Central foram repetidas após a revisão do login.

## Correções e limites

Foram corrigidas expectativas de contagem e hash após revisão do schema, fixtures com JWT sem sessão e corpo nulo em GET no novo teste. A limpeza simulada recusa auditoria externa e preserva sessões de outras contas. Nenhuma falha pendente nas execuções acima.

AGUARDANDO REVISÃO MANUAL — DPAPI e ACL no Windows, celular físico e atendimento protegido com a Mesa persistente durante revogação. Os executores TCP opcionais agendamento-precisao e mesa-metodos-duravel tiveram adaptação e checagem de sintaxe, sem conexão com banco pessoal. As capturas de Chromium ficaram fora do Git. Nenhum envio real de mensagem ou pagamento.

## Ciclo 01 — Segurança e gestão de contas

node tests/mysql-real/cadastro.cjs --mesa-seguranca passou após corrigir o fechamento duplicado do Prisma. Sete migrações, débito único e evento de revogação conferidos antes e depois de reiniciar mysqld e abrir novo cliente.

## Ciclo 02 — Perfis profissionais

491 testes Linux e cadastro, histórico e Chromium aprovados. Corrigido conflito na troca sintética de baralho e método. Após timeout de navegação, fechamos abas já verificadas e validamos o filtro Libras em 375 e 1280 px.

## Ciclo 03 — Avaliações e reputação

493 testes Linux aprovados. Prisma, check, Central API e Chromium passaram com nove migrações, incluindo dois moderadores concorrentes simulados pela mesma conta e privacidade na ficha pública em 375 px.

## Ciclo 04 — Favoritos

493 Linux, Prisma, check e Central MySQL com Chromium aprovados. PUT concorrente, exclusão repetida, troca de conta, autofavorito, indisponibilidade e retirada em 375 px.

## Ciclo 05 — Agenda e disponibilidade

496 testes Linux, Prisma, check e Central Chromium/MySQL aprovados. Testamos horário repetido, concorrência real com uma única reserva e um único débito, bloqueio parcial e preservação após editar agenda. Corrigida expectativa de tarifa da fixture, que usava a versão histórica em vez da atual.

## Ciclo 06 — Notificações internas

496 Linux, Prisma, check, cadastro, Central com Chromium e Mesa em MySQL aprovados. A leitura alheia foi recusada e o teste conferiu emissão por Socket.IO e persistência de três tipos após reinício de mysqld.

## Ciclo 07 — Painel do cliente

Linux 496 aprovados. test:central validou a separação das consultas, o extrato privado e a interação móvel em Chromium.

## Ciclo 08 — Painel do tarólogo

test:central -- --api validou o acesso por perfil, 300 s medidos e 1375 centavos cobrados. test:cadastro:ui validou indicadores, agenda e troca de área.

## Ciclo 09 — Administração avançada

test:central passou com MySQL e Chromium após restauração. Testes cobrem escopo ADMIN, projeção sem dados pessoais, filtros inválidos, período vazio e paginação.

## Ciclo 10 — Patrocinadores

498 testes Linux. Prisma validado e gerado, check e test:central aprovados. Corrigido verificador que tratava BLOB como MEDIUMBLOB. Testados ativação, janelas, isolamento, HTTPS, PNG, edição e projeção pública.

## Ciclo 11 — Desempenho e responsividade

node tests/mysql-real/cadastro.cjs --responsivo passou em 12 telas com MySQL. node tests/browser/responsivo.cjs passou na Mesa em memória com dois perfis. 320, 375, 390, 768, 1024, 1280 e 1920 px, Chromium com movimento reduzido. O teste inicial confundia cartas deslizáveis com excesso da página. Agora comprova o alcance de cada carta e mede a página separadamente.

## Ciclo 12 — Auditoria e regressão

Prisma validate e generate offline, check e 498 testes Linux aprovados, zero falhas. test:central com e sem --api, test:cadastro, test:cadastro:historico e test:cadastro:ui aprovados. Passaram também as variantes --vazio, --acesso, --acesso-ui, --retomada, --mesa-seguranca, --jornada e --responsivo de tests/mysql-real/cadastro.cjs. O contraste mínimo entre nove pares da paleta principal foi de 8,15 para 1. A captura mostrou um símbolo ausente no convite ao catálogo. Substituímos a seta por CSS e repetimos a matriz visual. DPAPI e ACL ficam para Windows.
