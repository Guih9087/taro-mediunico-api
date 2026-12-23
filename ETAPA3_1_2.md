# Etapa 3.1.2 — gerenciamento administrativo de usuários

## Funcionalidades e contratos

- Área de tarólogos e área de clientes no painel existente, com busca por nome,
  e-mail ou ID, status, tamanho de página, contagem, navegação, carregamento,
  ausência de resultados, erro e tentativa novamente. Identidade visual e CSP
  preservadas, sem dependências novas.
- `GET /admin/tarologos/paginados` e `GET /admin/clientes` recebem `busca`,
  `status`, `pagina` e `limite`. Página padrão 1, até 10.000; limite padrão 10,
  máximo 50. A UI oferece 10/25/50. Parâmetros desconhecidos, repetidos,
  malformados e buscas acima de 254 caracteres são recusados.
- Resposta: `{ dados, total, pagina, limite, totalPaginas }`. Ordem estável por
  ID, `skip/take` no servidor e snapshot RepeatableRead para contagem e página.
  `%`, `_` e barra invertida na busca são tratados como literais. Busca textual
  MySQL segue a collation existente; em memory, ignora caixa/acentos usuais.
- Clientes: `TODOS`, `ATIVO`, `BLOQUEADO`. Tarólogos: `TODOS`, `PENDENTE`,
  `APROVADO`, `BLOQUEADO`, `INATIVO`. Nos filtros profissionais, os três estados
  profissionais incluem somente contas ativas; INATIVO usa `ativo=false`.
- `PATCH /admin/clientes/:id/status`: `ATIVO` ou `BLOQUEADO`.
- `PATCH /admin/tarologos/:id/status`: preserva APROVADO/BLOQUEADO/PENDENTE.
  Ambos aceitam `statusAnterior` opcional; a UI o envia para detectar cadastro
  alterado desde a leitura. Divergência retorna 409. No-op não gera nova escrita
  nem auditoria. A resposta mantém `cliente` ou `tarologo` e uma mensagem.
- `GET /admin/tarologos` permanece com a resposta array legada. Catálogo público,
  cadastro, autenticação e demais contratos existentes foram preservados.

## Bloqueio, histórico e autorização

O schema possui `Usuario.ativo`, sem estado independente para bloqueio de cliente.
O bloqueio reversível usa `ativo=false`; desbloquear usa `true`. Uma conta de
cliente anteriormente desativada também aparece como bloqueada/inativa e pode
ser reativada explicitamente pelo administrador. Separar esses conceitos de forma
persistente exigirá revisão de schema e autorização específica.

Bloquear não apaga, cancela ou estorna consultas e não altera saldo, movimentos
ou avaliações. Pode ser usado mesmo com saldo/consulta ativa, pois é uma suspensão
de acesso reversível, distinta das pré-condições de desativação legada. Não foi
adicionada ação de desativação na UI. As restrições financeiras e de consultas
dos endpoints legados de desativação foram mantidas; em memory, a remoção do
array foi substituída por desativação lógica, incluindo a verificação de saldo
do cliente. Um tarólogo inativo não pode receber novo agendamento em memory.

Todas as rotas são protegidas por autenticação e apenasAdmin. As alterações no
MySQL usam o helper Serializable/retry P2034 existente, revalidam o administrador
ativo dentro da transação e restringem o alvo por ID **e tipo**. Não existe ação
para listar/alterar/remover administradores; esses métodos recusam o tipo ADMIN.
Assim, não permitem bloquear ou remover o último administrador.

Login e cada requisição autenticada consultam o estado atual. Memory agora também
recusa `ativo=false`; MySQL já tinha essa validação. JWTs emitidos anteriormente
são recusados enquanto a conta estiver bloqueada. Depois do desbloqueio, um JWT
ainda válido pode voltar a ser aceito: não há versão persistente de sessão nem
revogação permanente de tokens nesta entrega.

O chat já revalida o JWT ao entrar/enviar. Além disso, um registro local de sockets
desconecta as sessões do perfil/ID bloqueado ou desativado, removendo-as das salas
para impedir recebimento posterior de mensagens nesse processo.

## Auditoria e dados expostos

As páginas selecionam somente ID, nome, e-mail, tipo, ativo, data de cadastro e,
para tarólogos, status e especialidade. Não selecionam senha, saldo, biografia,
token, mensagens ou histórico financeiro.

Mudanças concluídas emitem JSON `ADMIN_USUARIO_STATUS` em stdout, com data UTC,
ID do administrador, ID/tipo do alvo e estados anterior/novo. Não há nome, e-mail,
senha, token, URL de banco ou corpo HTTP nesse registro. O evento é emitido após
o commit da transação, sem duplicá-lo em retries. Desativações legadas também
emitem o evento e revogam sockets. Logs não fazem parte do Git.

## Validação executada

- Suíte offline: **173 aprovados**, zero falhas, ignorados ou cancelados.
  Os novos testes cobrem filtros/limites, seleção mínima, permissões, alvo com
  papel diferente, último administrador, estado desatualizado, bloqueio/login/JWT,
  desbloqueio, preservação de saldo/consulta/avaliação e desativação lógica.
- As verificações de mutação MySQL, rollback e retry são **simulações com driver
  injetado**, sem conexões. Não equivalem a testes de concorrência reais MySQL.
- Treze cenários anteriores passaram no Edge headless com WebGL2/SwiftShader e
  API memory, preservando background, fallback/acessibilidade e fluxos anteriores.
- Onze novos grupos no Edge contra API memory: paginação/contagem com 26 clientes,
  busca nos três campos, ausência de resultados, resposta antiga ignorada,
  confirmação cancelada, bloqueio com JWT recusado e desconexão Socket.IO real,
  filtro/desbloqueio, texto malicioso sem HTML executável, gestão de tarólogos,
  falha/retry de rede e desktop/mobile 390px sem overflow. Sem erros JS/console/CSP.
  Screenshots foram inspecionados em TEMP, fora do Git.
- Oito verificações **reais de leitura** MySQL: página/limite, status profissional,
  nome/status do cliente, e-mail sem distinção de caixa, ID, `%` literal, `_`
  literal e página vazia. Guardião e identidade local confirmados antes da leitura.
  Nenhum dado MySQL foi criado, alterado ou removido nesta etapa.
- `npm run check`, sintaxe dos módulos alterados e `git diff --check` aprovados.

## Limites e pendências

- Mutação, rollback, bloqueio concorrente com agendamento e disputas entre dois
  administradores ainda precisam de integração MySQL real com dados isolados.
- Requisições já autorizadas e em andamento não são canceladas retroativamente.
  Corridas transacionais de chat, avaliações e desativação legada permanecem para
  revisão própria; os novos bloqueios não afirmam resolver todas essas janelas.
- A aplicação atual usa um processo. Escala horizontal exige revogação de sockets
  distribuída. Sem isso, sessões de outro processo não são desconectadas pelo mapa
  local, embora os próximos eventos autenticados revalidem a conta.
- stdout precisa de coleta/retenção para auditoria durável. O evento não é atômico
  com a transação do banco; uma falha entre commit e log pode perder o registro.
  Auditoria persistente/atômica exigirá solução própria e possível schema novo.
- Busca por trecho usa LIKE, sem novos índices. Grandes volumes e full-text
  precisam de avaliação separada. Mobile físico e outros navegadores pendentes.
- Três alertas altos da cadeia deepmerge-ts e equivalência parcial do harness de
  segurança anterior continuam pendentes. Nenhuma dependência foi atualizada.

Schema, migrations, histórico Prisma, .env, credenciais, portas e serviços foram
preservados. Não houve migration, seed, exclusão física MySQL, push ou Mesa Astral.
Reiniciar o servidor Node carrega as novas rotas; atualizar o navegador carrega
os módulos visuais. As contas locais de validação existentes permanecem intactas.

## Arquivos

- `src/routes/admin.routes.js`
- `src/controllers/admin-usuarios.controller.js`
- `src/controllers/admin.controller.js`
- `src/controllers/mysql/admin.controller.js`
- `src/services/admin-usuarios.service.js`
- `src/services/auditoria-admin.service.js`
- `src/services/sessoes.service.js`
- `src/middlewares/auth.middlewares.js`
- `src/controllers/auth.controller.js`
- `src/services/chat.service.js`
- `src/controllers/cliente.controller.js`
- `src/controllers/tarologos.controller.js`
- `src/controllers/consultas.controller.js`
- `src/controllers/mysql/cliente.controller.js`
- `src/controllers/mysql/tarologos.controller.js`
- `public/js/celestial/admin.mjs`
- `public/js/celestial/paineis.mjs`
- `public/js/celestial/ui.mjs`
- `public/css/paineis.css`
- `tests/admin-usuarios.test.js`
- `tests/admin-mysql-offline.test.js`
- Este relatório.
