# Etapa 1 — Estabilização e segurança da API

## Corrigido

1. A assinatura e a verificação JWT agora usam um segredo único configurado por `JWT_SECRET` e a identidade é conferida novamente contra a conta em memória.
2. Senhas e hashes são ocultados das respostas de cadastro, edição, listagens e painel admin; catálogo público não expõe e-mails.
3. Clientes e tarólogos só podem editar o próprio perfil, com rotas privadas filtradas por tipo. Administrador permanece sem registro público.
4. E-mails são únicos entre perfis, normalizados e validados; senha mínima de 8 caracteres e campos autorizados por endpoint.
5. Cadastro de cliente não pode definir saldo; alteração de cliente não pode mudar saldo; recarga livre responde 503 até existir pagamento confirmado.
6. Duração de consulta validada (10–240 minutos), data futura com fuso, precificação positiva e operações de saldo em centavos.
7. Transições de consulta dependem do perfil e estado; cancelamentos permitidos antes do início devolvem o saldo somente uma vez.
8. Socket.io passou a exigir JWT, verifica participação na consulta e não confia no nome enviado pelo cliente; evita entrar em salas por adivinhação de ID.
9. Página técnica de chat movida para `public/` com JS externo e atualização de conteúdo via `textContent` contra injeção de HTML.
10. Cabeçalhos de segurança, CSP, limites de payload e de tentativas de login adicionados com APIs já disponíveis.
11. Testes de unidade e integração HTTP adicionados; Swagger atualizado.

## Decisões de compatibilidade

- Rotas existentes foram mantidas, inclusive `/clientes/saldo/recarga`, mas agora ela retorna **503** por segurança.
- Novos cadastros recebem saldo 0; tarólogos novos são `PENDENTE` e inicialmente indisponíveis.
- IDs continuam numéricos enquanto o banco definitivo não existe.
- Não há mais credenciais administrativas fixas: use `DEMO_ADMIN_EMAIL`/`DEMO_ADMIN_PASSWORD` apenas no ambiente local de demonstração.
- As contas demonstrativas da versão antiga só estão disponíveis ao ativar explicitamente `DEMO_MODE=true`; usam novas senhas de teste e somente em ambiente local.

## Pendências para fases seguintes

- Banco MySQL/Prisma e migração dos arrays para tabelas com integridade/transações.
- Gateway de pagamentos, webhook verificado, conciliação e políticas de reembolso.
- Histórico das mensagens, disponibilidade e autenticação de sockets escalável.
- Frontend real do cliente, tarólogo e administrador (não havia código desses painéis no ZIP de origem).
- Testes com dependências npm instaladas, Helmet e avaliação de segurança antes de expor a plataforma.


## Revisão 1.1 — diagnóstico do frontend de teste
- Confirmada a existência de `public/teste-chat.html` no ZIP; em instalações corretas, `express.static` já serve a página.
- Adicionado redirecionamento `/` → `/teste-chat.html` para facilitar o primeiro acesso.
- Adicionados testes de regressão HTTP para a página, o JavaScript e o redirecionamento.
- Acrescentadas instruções de diagnóstico para diferenciar extração incorreta, servidor antigo e erro real no código.
