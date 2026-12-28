# Ciclo 06 — Notificações internas

VALIDADO · [Base confirmada](https://github.com/Guih9087/taro-mediunico-api/commit/22a34d0b4c8097e956fd749bbe1dd98aac598c6e)

Central interna com contador, histórico paginado, leitura individual e coletiva, avisos de consultas e prontidão, candidaturas, avaliações e segurança.

20261228040000_notificacoes cria Notificacao com restrição por conta e chave de evento. Agendamentos programam o aviso 15 minutos antes. Transações confirmadas invalidam a lista por Socket.IO sem transportar conteúdo. A memória identifica a conta inclusive entre perfis e limita o histórico a 500 registros.

496 Linux, Prisma, check, cadastro, Central com Chromium e Mesa em MySQL aprovados. A leitura alheia foi recusada e o teste conferiu emissão por Socket.IO e persistência de três tipos após reinício de mysqld.

A seguir — Painel do cliente.
