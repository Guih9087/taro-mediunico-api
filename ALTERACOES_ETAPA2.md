# Etapa 2 — MySQL e Prisma (2026-11-06)

## Implementado

- `prisma/schema.prisma` contém modelos `Usuario`, `PerfilTarologo`, `Consulta`, `Mensagem`, `MovimentoCarteira` e `Avaliacao`, além de enums, FKs e índices.
- `src/controllers/mysql/`: implementações persistentes dos mesmos endpoints da Etapa 1, sem alterar os contratos de resposta principais (valores monetários públicos continuam em reais).
- `src/db/client.js`: seleção explícita `DATABASE_MODE=mysql` ou `memory`; produção recusa modo em memória.
- `src/db/helpers.js`: projeções de resposta e transações com isolamento Serializable + retry de deadlock.
- Consultas: saldo e agenda atômicos; cancelamentos criam estorno único. Valores de saldo e consultas armazenados em centavos inteiros.
- Autenticação JWT agora consulta banco a cada requisição para verificar bloqueio/desativação; o chat faz a mesma revalidação.
- Mensagens gravadas antes de broadcast; últimos 100 itens reenviados ao entrar na sala em modo MySQL.
- Seed **manual e somente local**: gera contas demo e saldo fictício uma vez; não substitui credenciais de usuários existentes.
- Script manual de criação de administrador, sem endpoint público.
- Scripts de instalação, migrate/generate/check e guia SQL de configuração do servidor MySQL.

## Compatibilidade e mudanças

- Rotas HTTP e eventos Socket.io (`entrar_sala`, `enviar_mensagem`, `receber_mensagem`) permanecem. Evento adicional: `historico_mensagens`.
- IDs dos tarólogos não serão mais 1 e 2 necessariamente: `Usuario` tem ID global para todos os perfis. Use `/tarologos` para descobrir os IDs atuais.
- Exclusão administrativa em MySQL usa **desativação lógica** (`ativo=false`) para preservar consultas, avaliações e movimentos financeiros. Clientes com saldo não zerado não podem ser desativados.
- `GET /health` inclui `persistencia` (`mysql` ou `memory`).
- Modo memory preservado para testes de regressão, sem persistência.
- O `package-lock.json` original foi excluído porque precedia a instalação do Prisma. Gere outro via `npm.cmd install` e depois preserve-o.

## Não testado neste ambiente

- Dependências `prisma`/`@prisma/client` não puderam ser obtidas do npm (sem acesso à rede), e não havia serviço MySQL disponível.
- O schema precisará ser validado e migrado de verdade usando `npm.cmd run db:migrate` na máquina do usuário. Testes de integração MySQL precisam rodar nesse ambiente.
- As verificações locais incluíram `node --check` em todos os novos JS e os testes unitários independentes de dependências; o teste de integração antigo fica condicionado a `npm install`.

## Escopo de segurança

- Nenhum credenciamento/pagamento financeiro em produção. `DEMO_MODE=true` só local, `seed` recusa MySQL remoto/produção.
- `DATABASE_URL` / `SHADOW_DATABASE_URL` são secretos. Não envie `.env` em capturas ou ZIPs compartilhados.
- O controle de concorrência usa serialização e retry, mas antes de publicar é recomendada uma bateria de testes de carga/transações e revisão profissional de segurança.
