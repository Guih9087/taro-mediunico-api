# Ciclo 11 — Desempenho e responsividade

VALIDADO · [Base confirmada](https://github.com/Guih9087/taro-mediunico-api/commit/d33e22bbafd20948b26385ebe5802c4fd0b4000f)

Revisão de layout, atalhos por teclado, foco da agenda, textos longos e atualização da caixa de avisos.

Preservada a faixa focável da tiragem. Atalhos mantêm summary na ordem de Tab. Abrir avisos em até cinco segundos da última leitura evita nova consulta. Eventos e reconexões continuam atualizando o painel. Revisar contraste e toque também em dispositivos físicos.

node tests/mysql-real/cadastro.cjs --responsivo passou em 12 telas com MySQL. node tests/browser/responsivo.cjs passou na Mesa em memória com dois perfis. 320, 375, 390, 768, 1024, 1280 e 1920 px, Chromium com movimento reduzido. O teste inicial confundia cartas deslizáveis com excesso da página. Agora comprova o alcance de cada carta e mede a página separadamente.

A seguir — Auditoria e regressão.
