# Ciclo 09 — Administração avançada

VALIDADO · [Base confirmada](https://github.com/Guih9087/taro-mediunico-api/commit/02124c7910a2393f9b54df4f4707a4ac80b5aec2)

Relatório sob demanda com filtros, ordenação e paginação. A pesquisa de usuários continua na Central.

GET /admin/relatorio usa transação de leitura. Filas atuais são separadas do período de consultas e eventos. Apenas acertos concluídos entram no valor cobrado. Corrigidos rótulos de perfis e valor contratado.

test:central passou com MySQL e Chromium após restauração. Testes cobrem escopo ADMIN, projeção sem dados pessoais, filtros inválidos, período vazio e paginação.

A seguir — Patrocinadores.
