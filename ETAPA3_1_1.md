# Etapa 3.1.1 — background astral

Camada visual independente sobre o fundo roxo existente. Nenhum contrato de API,
autenticacao, regra financeira, credencial, porta, schema ou migration mudou.
Nao houve conexao MySQL, seed, deploy ou criacao de dados persistentes nesta etapa.

## Dependencia e entrega local

Three.js **0.187.0**, versao exata em package.json e lockfile. A instalacao foi
realizada com `--ignore-scripts --no-audit --no-fund`; somente um pacote foi
adicionado, sem dependencias transitivas e sem alteracao das versoes existentes.

O Express serve exclusivamente `three.module.js` e `three.core.js` em
`/vendor/three/`. Nao ha exposicao generica de node_modules, CDN, import map
inline, bundler ou novo framework. Licenca MIT preservada no pacote instalado.
A CSP continua intacta. A unica adicao de backend sao essas duas rotas de assets.

A distribuicao instalada fornece esses dois arquivos sem minificacao: cerca de
2,1 MB antes de compressao/cache. Para evitar custo na navegacao inicial, o
Three e importado dinamicamente em idle, depois da interface, apenas se houver
WebGL2 e movimento permitido. Movimento reduzido e ausencia de WebGL nao baixam
o Three. Navegacao interna reaproveita a instancia; nao repete esses downloads.
Reducao futura do payload por build/minificacao pode ser avaliada separadamente.

## Modulos e comportamento

- `config.mjs`: qualidade e atributos aleatorios de posicao, tamanho, fase e
  velocidade. 620 estrelas no desktop; 190 em telas pequenas, ponteiro coarse
  ou dispositivos com ate quatro nucleos logicos informados.
- `scene.mjs`: uma geometria BufferGeometry e um Points; cintilacao no shader,
  sem atualizacao de arrays por frame, texturas, luzes ou pos-processamento.
  Profundidade perspectiva, cor dourada, deriva lenta e parallax suave desktop.
- `animation.mjs`: um unico RAF pendente, teto de 30 renders/s no desktop e
  24 no mobile. O tempo nao avanca durante pausa.
- `background.mjs`: carregamento lazy, instancia unica por host, resize,
  visibilidade, preferencia de movimento, bfcache e descarte.
- `astral.css` e um host aria-hidden em index.html: camada fixed sem alteracao
  de layout, sem capturar ponteiro, com opacidade menor nos paineis. Fallback
  CSS estatico de estrelas; cores, textos e interacoes existentes preservados.

DPR maximo 1.5 no desktop e 1 no mobile; teto adicional de 1.600.000 pixels no
drawing buffer, inclusive em monitores grandes. Resize e coalescido em um frame.
Abas ocultas cancelam o loop. Movimento reduzido descarta cena/contexto e usa
fallback; alternancia permite recriacao. Perda de contexto ou erro de importacao
mantem a interface estatica funcional. Dispose cancela tarefas e listeners e
libera material, geometria, renderer e contexto. Pagehide final descarta tudo;
bfcache pausa e retoma em pageshow. Promessas obsoletas nao criam outra instancia.

## Validacoes

- Oito testes offline especificos de qualidade, particulas, loop/FPS,
  idempotencia, visibilidade, dispose, movimento reduzido, fallback, perda de
  contexto e cancelamento/falha tardia de importacao.
- Teste HTTP existente ampliado para assets locais, CSP e recusa de acesso
  generico a node_modules.
- Suite offline completa: **141 aprovados, zero falhas, ignorados ou cancelados**.
  Check, sintaxe dos quatro modulos e whitespace aprovados.
- Treze grupos de verificacoes no Edge headless, usando WebGL2 via SwiftShader
  e API real do servidor em modo memory. Houve desenhos GPU, uma unica camada,
  buffer dentro do limite, renderizacao dentro do teto desktop, responsividade
  de 390px e ausencia de overflow.
- Visibilitychange foi simulado no documento para comprovar pausa/retomada no
  navegador; lifecycle tambem foi testado com mocks. Movimento reduzido mudou
  dinamicamente e foi testado desde a inicializacao sem transferir o Three.
- Perda de contexto acionada pela extensao WebGL_lose_context; fallback sem
  WebGL testado interceptando getContext. Ambos preservaram a interface.
- Cadastros, login cliente, saldo, navegacao por perfil, edicao do tarologo
  pendente, aprovacao administrativa, dialogo/cancelamento, catalogo vazio e
  indisponibilidade da API continuaram funcionando em memory.
- Nenhuma excecao JavaScript ou violacao CSP nos cenarios. Screenshots desktop
  e mobile inspecionados em TEMP, sem imagens ou perfis de navegador no commit.

Nao se afirma benchmark de GPU fisica, consumo de bateria ou teste em aparelho
movel real. Safari/Firefox e hardware de baixa potencia ficam para validacao
manual. A quantidade de frames efetiva pode ficar abaixo do teto conforme o
dispositivo. Nao foram repetidos testes reais com commit no MySQL.

Referencias oficiais consultadas:
- https://threejs.org/manual/pages/installation.html
- https://threejs.org/docs/pages/WebGLRenderer

Os tres alertas altos anteriores da cadeia deepmerge-ts continuam pendentes;
nao foi executado npm audit fix nem atualizacao das demais dependencias.
Mesa Astral nao faz parte desta entrega.
