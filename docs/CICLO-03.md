# Ciclo 03 — Avaliações e reputação

VALIDADO · [Base confirmada](https://github.com/Guih9087/taro-mediunico-api/commit/56afdde82ccc8ce6595ac7573527716f04124581)

Avaliações de consultas finalizadas, históricos paginados por papel e distribuição de estrelas. Denúncias e decisões administrativas com auditoria e preservação da nota.

A migração 20261228010000_moderacao estende Avaliacao. A consulta pública e o histórico recebido omitem cliente, consulta e data. Denúncias suspendem a exibição do comentário até decisão. A transação de moderação registra o administrador, a decisão e o identificador da avaliação, sem copiar o texto.

493 testes Linux aprovados. Prisma, check, Central API e Chromium passaram com nove migrações, incluindo dois moderadores concorrentes simulados pela mesma conta e privacidade na ficha pública em 375 px.

A seguir — Favoritos.
