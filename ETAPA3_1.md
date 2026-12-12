# Etapa 3.1 — Celestial Premium

Interface inicial em HTML, CSS e JavaScript vanilla, servida pelo Express existente.
A raiz redireciona para `/index.html`; `/teste-chat.html` permanece disponivel.
Nenhuma dependencia, credencial, configuracao sensivel, regra financeira, schema
ou migration foi alterada. Nenhuma conexao MySQL ou escrita persistente foi
executada nesta etapa. O frontend usa a mesma origem e os endpoints reais.

## Entrega visual

Identidade em roxo profundo, violeta e dourado; ilustracao SVG original de tarot
e constelacoes; tipografia local, layout responsivo, foco visivel, labels,
mensagens acessiveis, estados de carregamento/erro/vazio e movimento reduzido.
Nao ha CDN, scripts inline, handlers inline, eval ou interpolacao de HTML da API.
A CSP existente foi preservada. Dados dinamicos sao montados com createElement,
textContent e campos de formulario, sem innerHTML.

- Publico: apresentacao, como funciona, catalogo carregado da API, login e dois
  cadastros distintos. Nenhum profissional ficticio foi incorporado ao frontend.
- Cliente: saudacao, identificacao, saldo real da API, consultas com data/hora
  no fuso do navegador, duracao, valor e status; acesso ao catalogo. Sem recargas.
- Tarologo: consultas, proprio perfil inclusive PENDENTE, edicao de nome,
  especialidade, bio, tarifas e disponibilidade. Valor de referencia preservado;
  cobranca continua baseada no valor por minuto, conforme o backend existente.
- Administrador: indicadores e profissionais retornados pela API; aprovar e
  bloquear com dialogo de confirmacao e retorno visual. Indicadores ausentes
  no modo memory sao mostrados como nao informados, sem numeros inventados.

## Contratos utilizados

| Metodo | Endpoint | Uso |
| --- | --- | --- |
| GET | /tarologos | Catalogo de aprovados |
| POST | /auth/login | Login compartilhado e identidade do perfil |
| POST | /clientes | Cadastro de cliente |
| POST | /tarologos | Cadastro profissional |
| GET | /clientes/saldo | Saldo autenticado |
| GET | /consultas/minhas | Consultas do participante autenticado |
| GET | /tarologos/meu-perfil | Novo endpoint minimo para o proprio perfil |
| PUT | /tarologos/:id | Edicao do proprio perfil |
| GET | /admin/dashboard | Indicadores reais disponiveis |
| GET | /admin/tarologos | Gestao profissional |
| PATCH | /admin/tarologos/:id/status | Aprovacao e bloqueio |

`GET /tarologos/meu-perfil` e registrado antes de `/:id`, exige JWT e TAROLOGO,
usa exclusivamente o ID do token e nao recebe outro usuario como parametro.
Retorna o mesmo contrato publico profissional com o proprio email, sem senha.
Implementado em MySQL e memory. O catalogo publico continua excluindo pendentes.
Contas bloqueadas continuam recusadas pela autenticacao existente.

JWT fica somente em memoria/sessionStorage da aba, sem localStorage, URL ou logs.
Falha de armazenamento usa memoria; logout e expiracao removem a sessao. Senhas
sao limpas apos envio, sem persistencia. A leitura de exp no navegador apenas
organiza a sessao visual; assinatura, identidade e autorizacao sao verificadas
no backend. 401 autenticado encerra a sessao, 403 mostra acesso recusado; falhas
de rede/servidor apresentam retorno e retry de leitura. Formularios bloqueiam
envio duplicado; nenhuma operacao de escrita e repetida automaticamente.

## Arquivos

- `public/index.html`, `public/img/oraculo.svg`: estrutura e arte original.
- `public/css/celestial.css`, `public/css/paineis.css`: estilos globais e paineis.
- `public/js/celestial/`: API, sessao, navegacao, componentes, catalogo,
  autenticacao, consultas, perfil profissional, administracao e paineis.
- Backend: `server.js`, rota de tarologos, controllers de tarologos dos dois
  modos e documentacao `src/swagger.json`.
- Testes: `tests/frontend.test.js` e expectativa do redirecionamento inicial
  em `tests/integracao.test.js`.

## Validacao

Suite offline completa: **133 aprovados, zero falhas, ignorados ou cancelados**.
Check, sintaxe dos modulos e verificacao de whitespace aprovados.
Cinco testes especificos cobrem servidor/CSP/arquivos, endpoint
proprio pendente e autorizacao HTTP em memory, query MySQL com dependencia
simulada, sessao/expiracao/perfis e API 401/403/503/rede. A query MySQL nova
nao foi executada contra registros persistidos nesta etapa.

Oito cenarios funcionais passaram no Microsoft Edge headless, com servidor
real e dados exclusivamente em memoria: pagina/catalogo; mobile 390px sem
overflow; cadastro cliente; login/saldo e restricao de navegacao; cadastro,
perfil pendente e edicao profissional; administracao com aprovacao confirmada
e cancelamento do bloqueio; catalogo vazio; indisponibilidade e retry visivel.
Sem excecoes JavaScript ou violacoes CSP nesses cenarios. Screenshots desktop
1440px e mobile 390px foram inspecionados em area temporaria, fora do Git.

Para acessar com o ambiente ja configurado, usar o comando existente `npm start`
e abrir a raiz do servidor. Nenhum usuario administrativo novo foi criado;
o painel requer uma conta ADMIN existente. Testes nao imprimem JWT ou senhas.

## Limites preservados

Sem agendamento visual, pagamento/recarga, chat completo, atendimento ou
avaliacao visual nesta entrega. Esses fluxos existentes da API permanecem
preservados para proximas etapas. A integracao navegavel com as contas reais
do MySQL ainda requer validacao manual, sem usar fixtures como usuarios reais.
Nao foram testados leitores de tela nem a matriz completa de navegadores.
Continuam registradas as corridas de administracao/desativacao/avaliacoes/chat,
o harness anterior parcialmente equivalente, a visibilidade de rotinas/eventos
e os tres alertas altos da cadeia deepmerge-ts.
