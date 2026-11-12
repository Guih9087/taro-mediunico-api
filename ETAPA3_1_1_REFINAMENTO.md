# Refinamento visual do background astral

Estrelas maiores e mais luminosas, dourado mais claro, halos e raios suaves.
Fases e velocidades individuais preservadas, com variacao de brilho mais visivel.
O shader atenua as estrelas no miolo horizontal para manter o foco no conteudo.

Quatro constelacoes trianguladas no desktop e duas compactas no mobile, nas margens.
Os 22/12 vertices reutilizam estrelas do orcamento existente: nao houve aumento
das 620 particulas desktop ou 190 mobile. Conexoes em um LineSegments, com
material transparente, alinhadas ao movimento dos respectivos vertices.

Ondas roxas translucidas diagonais em um unico plano com shader procedural:
quatro faixas por borda desktop, duas mobile. Dobras com fases, velocidades e
larguras variaveis dao movimento organico no mesmo relogio ativo das estrelas.
Ha focos dourados nas bordas e um gradiente azul-roxo inspirado na imagem
fornecida pelo usuario. Sem texturas,
blur de tela inteira, pos-processamento, dependencia ou loop adicional.
A cena usa tres lotes de desenho: estrelas, conexoes e aurora.

Opacidade publica aumentada, mantida em 0.22 nos paineis. Fallback CSS com
estrelas e gradientes roxos estaticos. A carta original permanece intacta;
somente um halo dourado CSS foi acrescentado ao seu entorno.
Canvas e decoracoes continuam sem interacao de ponteiro e sem alterar layout.

Carregamento lazy, CSP, prefers-reduced-motion, pausa por visibilidade,
instancia unica, descarte de recursos, teto de pixels/DPR e FPS preservados.
As novas geometrias e materiais sao descartados junto aos recursos existentes.
Sem modificacao de HTML funcional, API, backend, autenticacao, schema ou pacotes.

## Interacao com o mouse

Estado suavizado por tempo em `interaction.mjs`, consumido no loop existente.
O mouse desktop produz parallax de ate 4.5/3 unidades da cena. Estrelas proximas
ao cursor recebem deslocamento e brilho discretos; as extremidades das conexoes
usam a mesma deformacao para permanecer alinhadas. As ondas curvam ate cerca de
0.024 da altura da tela, sem deslocar conteudo ou capturar cliques.

Ao sair do documento, o efeito retorna suavemente ao repouso. Touch, telas
pequenas, ponteiro coarse e dispositivos classificados como fracos nao recebem
interacao. Nenhum array de particulas e atualizado por frame. Os tres lotes,
quantidades de estrelas, limites de DPR/pixels/FPS e opacidade 0.22 nos paineis
continuam preservados. Movimento reduzido usa o fallback estatico.

## Arquivos

- `public/js/astral/config.mjs`: tamanhos, velocidades e constelacoes nas margens.
- `public/js/astral/scene.mjs`: brilho, conexoes, aurora e descarte dos recursos.
- `public/js/astral/aurora.mjs`: shaders do tecido/aurora nas bordas.
- `public/js/astral/interaction.mjs`: suavizacao e deformacao compartilhada.
- `public/js/astral/background.mjs`: entrada exclusiva do mouse desktop visivel.
- `public/css/astral.css`: visibilidade, fallback e halo da carta.
- `tests/astral.test.js`: limites de tamanho, orcamento e posicionamento marginal.
- Este relatorio.

## Verificacoes

Onze testes especificos de background, incluindo equivalencia da suavizacao em
30/60 FPS, retorno ao repouso, limites de coordenadas, desativacao no mobile e
filtragem de touch/aba oculta. Suite offline completa: **144 aprovados, zero
falhas, ignorados ou cancelados**. `npm run check`, sintaxe dos modulos e
`git diff --check` aprovados. A suite offline nao conecta ao MySQL.

Treze grupos de verificacoes passaram no Edge headless com WebGL2/SwiftShader,
API em memory e dados sinteticos: desenhos de particulas, limite de resolucao e
FPS, desktop, mobile 390px sem overflow, pausa/retomada por visibilitychange
simulado, movimento reduzido, perda de contexto e fallback sem WebGL, alem dos
fluxos existentes de cadastro, login, perfil profissional, administracao,
catalogo e tratamento de indisponibilidade. Nenhuma excecao JavaScript ou
violacao CSP.

Mais oito grupos passaram no Edge headless contra a aplicacao local em MySQL:
mouse real chegando aos uniforms, retorno ao repouso, movimento das ondas
isoladas, mobile sem interacao/overflow, login/dashboard admin, aprovacao real,
painel admin mobile e login/painel do tarologo aprovado. O shader das ondas foi
renderizado isoladamente em 320x180, em tempos 0 e 6 segundos: 15.219 pixels
mudaram acima do limiar, sem desenhar estrelas ou linhas. Nenhum erro de console,
JavaScript ou CSP nesses cenarios. Screenshots desktop/mobile da home e do painel
administrativo foram inspecionados em area temporaria, fora do Git.

## Dados locais de validacao (fora do commit)

O guardiao existente e uma consulta de identidade confirmaram MySQL 8.4,
127.0.0.1:3307, taromediunico_dev e a conta da API taro_dev@127.0.0.1.
Nao havia administrador ativo. Foi criado **um usuario ADMIN sintetico** pelo
script existente `scripts/criar-admin.js`, com senha aleatoria forte fornecida
apenas no ambiente do processo e hash bcrypt de custo 12 no banco.

Login e dashboard foram confirmados pela API e pela interface. O unico tarologo
de previa visual criado na tarefa anterior passou de PENDENTE para APROVADO pelo
dialogo de confirmacao da interface administrativa e endpoint autenticado
`PATCH /admin/tarologos/:id/status`. O catalogo e o painel profissional confirmaram
o resultado. A disponibilidade e as tarifas desse perfil nao foram alteradas.

Essas foram as duas alteracoes persistentes desta tarefa: um usuario novo e o
status de um perfil sintetico existente. Nao houve alteracao de outras contas,
saldo, consultas, schema, migration, .env, privilegios ou servicos. As sessoes do
navegador de validacao foram encerradas. Nenhuma senha, token, URL de banco ou
script temporario de acesso integra este commit. As credenciais administrativas
novas sao entregues ao usuario apenas na resposta da tarefa.

Pendencias: avaliacao subjetiva pelo usuario na sua tela, desempenho/bateria em
aparelhos fisicos e outros navegadores. O teste de teto de desenhos acompanha
o lote de estrelas; nao e um benchmark de GPU ou garantia de FPS minimo.
Os tres alertas altos anteriores da cadeia deepmerge-ts permanecem pendentes;
nao houve instalacao, atualizacao de dependencias ou npm audit fix.

Sem Mesa Astral, mudancas estruturais, atualizacao de dependencias ou push.
