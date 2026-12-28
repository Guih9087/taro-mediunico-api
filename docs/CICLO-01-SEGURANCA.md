# Ciclo 01
Base publicada 85e6cfc. Existem JWT, versão global da conta, desconexão local, candidaturas versionadas e ficha administrativa.

- EM ANDAMENTO 1.1 e 1.2 — persistência de eventos, auditoria e retenção.
- PENDENTE 1.3 a 1.5 — sessão individual, revogação HTTP e Socket.IO e indicadores.
- PENDENTE 1.6 e 1.7 — Minha conta e aba Segurança, filtros e paginação.

Próxima tarefa — revisar os contratos do banco e criar migração incremental. Preservar as regras financeiras e o histórico profissional.
VALIDADO — estrutura de 25 modelos e 7 migrações. Base c267531 confirmada no GitHub. Próximo passo — conectar os serviços de eventos.
IMPLEMENTADO 1.1–1.3 — emissão, histórico, auditoria de ficha e decisões, HTTP e sockets. Última base verificada d5be036. Próxima etapa — consultas paginadas e comandos de revogação.
VALIDADO 1.4–1.5 — rotas de segurança e painel com filtros, retenção opcional e indicadores. Base f31c6e8 confirmada. Próximo passo — interfaces.
VALIDADO 1.6 e 1.7 — componente compartilhado seguranca.mjs em conta.mjs e ficha-cadastro.mjs, CSS da Central, logout e último login. Base e4a0f61 publicada. Próximo passo — compatibilidade dos executores sintéticos e revisão final.

VALIDADO — revisão da autenticação, sessão nas fixtures Prisma e limpeza transacional de contas sintéticas. Base 2e5b5b6 confirmada no remoto. Próximo passo — consolidar evidências e instruções de revisão.
