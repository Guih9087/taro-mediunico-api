# Refinamento visual do background astral

Estrelas maiores e mais luminosas, dourado mais claro, halos e raios suaves.
Fases e velocidades individuais preservadas, com variacao de brilho mais visivel.
O shader atenua as estrelas no miolo horizontal para manter o foco no conteudo.

Quatro constelacoes curtas no desktop e duas no mobile, restritas as margens.
Os 17/9 vertices reutilizam estrelas do orcamento existente: nao houve aumento
das 620 particulas desktop ou 190 mobile. Conexoes em um LineSegments, com
material transparente, alinhadas ao movimento dos respectivos vertices.

Ondas roxas translucidas em um unico plano com shader procedural: quatro faixas
por borda desktop, duas mobile. O centro do plano e descartado antes do calculo
das ondas; movimento lento no mesmo relogio ativo das estrelas. Sem texturas,
blur de tela inteira, pos-processamento, dependencia ou loop adicional.
A cena usa tres lotes de desenho: estrelas, conexoes e aurora.

Opacidade publica aumentada, mantida em 0.22 nos paineis. Fallback CSS com
estrelas e gradientes roxos estaticos. A carta original permanece intacta;
somente um halo dourado CSS foi acrescentado ao seu entorno.
Canvas e decoracoes continuam sem interacao de ponteiro e sem alterar layout.

Carregamento lazy, CSP, prefers-reduced-motion, pausa por visibilidade,
instancia unica, descarte de recursos, teto de pixels/DPR e FPS preservados.
As novas geometrias e materiais sao descartados junto aos recursos existentes.
Sem modificacao de HTML funcional, API, backend, autenticacao, banco ou pacotes.

## Arquivos

- `public/js/astral/config.mjs`: tamanhos, velocidades e constelacoes nas margens.
- `public/js/astral/scene.mjs`: brilho, conexoes, aurora e descarte dos recursos.
- `public/js/astral/aurora.mjs`: shaders do tecido/aurora nas bordas.
- `public/css/astral.css`: visibilidade, fallback e halo da carta.
- `tests/astral.test.js`: limites de tamanho, orcamento e posicionamento marginal.
- Este relatorio.

## Verificacoes

Nove testes especificos de background, incluindo a nova verificacao de margens
e complexidade mobile. Suite offline completa: **142 aprovados, zero falhas,
ignorados ou cancelados**. Check, sintaxe e whitespace aprovados, sem conexoes MySQL.

Treze grupos de verificacoes passaram no Edge headless com WebGL2/SwiftShader,
API em memory e dados sinteticos: desenhos de particulas, limite de resolucao e
FPS, desktop, mobile 390px sem overflow, pausa/retomada por visibilitychange
simulado, movimento reduzido, perda de contexto e fallback sem WebGL, alem dos
fluxos existentes de cadastro, login, perfil profissional, administracao,
catalogo e tratamento de indisponibilidade. Nenhuma excecao JavaScript ou
violacao CSP. Os screenshots desktop e mobile foram inspecionados fora do Git.

Pendencias: avaliacao subjetiva pelo usuario na sua tela, desempenho/bateria em
aparelhos fisicos e outros navegadores. O teste de teto de desenhos acompanha
o lote de estrelas; nao e um benchmark de GPU ou garantia de FPS minimo.
A referencia utilizada foi a descricao textual do efeito desejado, sem imagem
de referencia anexada a esta solicitacao.

Sem Mesa Astral, mudancas estruturais, atualizacao de dependencias ou push.
