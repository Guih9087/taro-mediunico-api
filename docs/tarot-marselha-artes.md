# Tarot de Marselha — catálogo e edição artística

Direção artística oficial aprovada na Etapa 3.3.4-B: **[Vitral Celestial Ornamentado — Design System das cartas](cartas/design-system.md)**. Esse documento e seu manifesto especificam os dez modelos iniciais dos dois sistemas, incluindo os versos compartilhados. Trata-se de planejamento: a edição temporária descrita abaixo continua ativa e nenhuma URL histórica foi substituída.

Sistema `tarot-marselha`, catálogo versão **1**, edição inicial `temporaria-v1`, artes versão **1**. As 78 representações são cartões tipográficos próprios, explicitamente temporários, com nome, numeração e categoria. Não são ilustrações históricas nem uma edição artística definitiva. Nenhuma imagem do Lenormand ou de edição comercial foi reutilizada.

## Convenções do catálogo

- 22 maiores: Mat sem número, Justiça VIII, Força XI, XIII sem título tradicional. O nome acessível “Arcano sem nome” identifica XIII sem atribuir um título histórico.
- Numeração romana aditiva: IIII, VIIII, XIIII e XVIIII. `numero` guarda valor numérico quando aplicável; `numeracao` guarda a representação visível. Mat e figuras da corte têm ambos nulos; não recebem zero nem números artificiais.
- 56 menores: dez numerais (Ás a 10) e Valete, Cavaleiro, Rainha, Rei em cada naipe de Paus, Copas, Espadas e Ouros. Não foram inseridas cenas, correspondências astrológicas, elementos ou significados de outra escola.
- Nomes portugueses para apresentação; `nomeTradicional` documenta o título francês dos maiores, nulo em XIII. O catálogo não pretende reproduzir a ortografia de uma impressão histórica específica.
- IDs `marselha-*` pertencem ao sistema e nunca à arte. Métodos têm IDs `marselha-*`, versão 1, posições e interpretação `contextual-marselha`; não importam regras interpretativas do Lenormand. Todos usam os 78 arcanos, sem repetição e sem invertidas nesta versão. Cruz Celta não está disponível.

Referências consultadas apenas para composição e nomenclatura, sem cópia de imagens: [V&A — A history of tarot cards](https://www.vam.ac.uk/articles/tarot-cards), [Met — La Justice, after Nicolas Conver](https://www.metmuseum.org/art/collection/search/979112), [Met — Untitled [La Mort], after Nicolas Conver](https://www.metmuseum.org/art/collection/search/979072) e [Camoin — Le Tarot de Marseille restauré](https://www.camoin.com/media/PDF/art_du_tarot_jodorowsky.pdf). O catálogo adota as convenções declaradas acima; variantes de outras edições não são normalizadas sobre os registros existentes.

## Arquivos e produção futura

Pasta atual: `public/img/mesa-astral/tarot-marselha/temporaria-v1/`. Cada arquivo usa a chave do ID sem o prefixo `marselha-`, por exemplo `maior-08.svg`, `maior-mat.svg`, `copas-cavaleiro.svg`. O verso é `verso.svg`. O gerador `scripts/gerar-marselha-temporario.js` reproduz somente esta edição temporária; não deve ser usado para sobrescrever uma edição já publicada.

Formato atualmente aceito pelo catálogo e outbox: **SVG local**, sem scripts, handlers, fontes remotas, links ou recursos externos. Proporção **160:248**, área de referência 800 × 1240 px, fundo opaco, margens de segurança e nome legível na miniatura. Para a ilustração própria recomenda-se conservar o original vetorial e exportar, se necessário, WebP/PNG a 800 × 1240 px (ou 1600 × 2480 px para o original de trabalho). **WebP/PNG ainda não são aceitos pelo resolvedor**: a adoção exige alteração restrita dos validadores e testes de imagem/CSP, em entrega própria; não exige alteração dos sorteios nem do schema.

## Versionamento e preservação histórica

1. Aprovar autoria, licença e identidade artística antes de disponibilizar ilustrações definitivas.
2. Criar outra pasta e outra edição, por exemplo `autoral-v1`, com 78 arquivos e verso. Nunca substituir bytes de uma URL já utilizada. Alterações visuais posteriores recebem novos caminhos/versões.
3. Manter IDs de cartas, categorias, naipes, numeração e IDs/versões dos métodos existentes. Mudança de regras de método requer uma nova versão/identificador conforme a evolução do motor, sem reescrever a definição congelada.
4. Registrar a nova edição no resolvedor e atualizar suas referências `imagem` e `referenciaVisual` em conjunto. `referenciaVisual` declara edição, versão e se a representação é temporária. Uma nova edição não muda a identidade usada no sorteio.
5. Congelar as novas referências somente nas novas tiragens. Catálogos JSON, metadados de carta, ordem privada e eventos antigos permanecem exatamente como persistidos. Não atualizar históricos para apontar para a “arte mais recente”.
6. Conservar os arquivos antigos acessíveis enquanto existir histórico que os referencie, incluindo nos backups e pacotes de implantação. Não depender do catálogo corrente para reconstruir uma tiragem antiga.

O mecanismo atual é compatível: o sorteio trabalha com IDs e os snapshots guardam URLs/edição/versões. Os campos adicionais ficam no JSON existente. Nenhuma tabela ou migration foi necessária. A retenção dos arquivos é uma obrigação operacional; o MySQL não armazena o conteúdo binário das artes.

## Relação completa — 78 cartas

Os nomes de arquivo abaixo são relativos à pasta versionada da edição. O verso adicional não faz parte das 78 cartas.

| ID imutável | Número visível | Nome | Categoria / naipe | Arquivo |
| --- | --- | --- | --- | --- |
| `marselha-maior-mat` | — | O Louco · Le Mat | Maior | `maior-mat.svg` |
| `marselha-maior-01` | I | O Mago | Maior | `maior-01.svg` |
| `marselha-maior-02` | II | A Papisa | Maior | `maior-02.svg` |
| `marselha-maior-03` | III | A Imperatriz | Maior | `maior-03.svg` |
| `marselha-maior-04` | IIII | O Imperador | Maior | `maior-04.svg` |
| `marselha-maior-05` | V | O Papa | Maior | `maior-05.svg` |
| `marselha-maior-06` | VI | O Enamorado | Maior | `maior-06.svg` |
| `marselha-maior-07` | VII | O Carro | Maior | `maior-07.svg` |
| `marselha-maior-08` | VIII | A Justiça | Maior | `maior-08.svg` |
| `marselha-maior-09` | VIIII | O Eremita | Maior | `maior-09.svg` |
| `marselha-maior-10` | X | A Roda da Fortuna | Maior | `maior-10.svg` |
| `marselha-maior-11` | XI | A Força | Maior | `maior-11.svg` |
| `marselha-maior-12` | XII | O Enforcado | Maior | `maior-12.svg` |
| `marselha-maior-13` | XIII | Arcano sem nome | Maior | `maior-13.svg` |
| `marselha-maior-14` | XIIII | Temperança | Maior | `maior-14.svg` |
| `marselha-maior-15` | XV | O Diabo | Maior | `maior-15.svg` |
| `marselha-maior-16` | XVI | A Casa de Deus | Maior | `maior-16.svg` |
| `marselha-maior-17` | XVII | A Estrela | Maior | `maior-17.svg` |
| `marselha-maior-18` | XVIII | A Lua | Maior | `maior-18.svg` |
| `marselha-maior-19` | XVIIII | O Sol | Maior | `maior-19.svg` |
| `marselha-maior-20` | XX | O Julgamento | Maior | `maior-20.svg` |
| `marselha-maior-21` | XXI | O Mundo | Maior | `maior-21.svg` |
| `marselha-paus-01` | I | Ás de Paus | Menor / paus | `paus-01.svg` |
| `marselha-paus-02` | II | 2 de Paus | Menor / paus | `paus-02.svg` |
| `marselha-paus-03` | III | 3 de Paus | Menor / paus | `paus-03.svg` |
| `marselha-paus-04` | IIII | 4 de Paus | Menor / paus | `paus-04.svg` |
| `marselha-paus-05` | V | 5 de Paus | Menor / paus | `paus-05.svg` |
| `marselha-paus-06` | VI | 6 de Paus | Menor / paus | `paus-06.svg` |
| `marselha-paus-07` | VII | 7 de Paus | Menor / paus | `paus-07.svg` |
| `marselha-paus-08` | VIII | 8 de Paus | Menor / paus | `paus-08.svg` |
| `marselha-paus-09` | VIIII | 9 de Paus | Menor / paus | `paus-09.svg` |
| `marselha-paus-10` | X | 10 de Paus | Menor / paus | `paus-10.svg` |
| `marselha-paus-valete` | — | Valete de Paus | Menor / paus | `paus-valete.svg` |
| `marselha-paus-cavaleiro` | — | Cavaleiro de Paus | Menor / paus | `paus-cavaleiro.svg` |
| `marselha-paus-rainha` | — | Rainha de Paus | Menor / paus | `paus-rainha.svg` |
| `marselha-paus-rei` | — | Rei de Paus | Menor / paus | `paus-rei.svg` |
| `marselha-copas-01` | I | Ás de Copas | Menor / copas | `copas-01.svg` |
| `marselha-copas-02` | II | 2 de Copas | Menor / copas | `copas-02.svg` |
| `marselha-copas-03` | III | 3 de Copas | Menor / copas | `copas-03.svg` |
| `marselha-copas-04` | IIII | 4 de Copas | Menor / copas | `copas-04.svg` |
| `marselha-copas-05` | V | 5 de Copas | Menor / copas | `copas-05.svg` |
| `marselha-copas-06` | VI | 6 de Copas | Menor / copas | `copas-06.svg` |
| `marselha-copas-07` | VII | 7 de Copas | Menor / copas | `copas-07.svg` |
| `marselha-copas-08` | VIII | 8 de Copas | Menor / copas | `copas-08.svg` |
| `marselha-copas-09` | VIIII | 9 de Copas | Menor / copas | `copas-09.svg` |
| `marselha-copas-10` | X | 10 de Copas | Menor / copas | `copas-10.svg` |
| `marselha-copas-valete` | — | Valete de Copas | Menor / copas | `copas-valete.svg` |
| `marselha-copas-cavaleiro` | — | Cavaleiro de Copas | Menor / copas | `copas-cavaleiro.svg` |
| `marselha-copas-rainha` | — | Rainha de Copas | Menor / copas | `copas-rainha.svg` |
| `marselha-copas-rei` | — | Rei de Copas | Menor / copas | `copas-rei.svg` |
| `marselha-espadas-01` | I | Ás de Espadas | Menor / espadas | `espadas-01.svg` |
| `marselha-espadas-02` | II | 2 de Espadas | Menor / espadas | `espadas-02.svg` |
| `marselha-espadas-03` | III | 3 de Espadas | Menor / espadas | `espadas-03.svg` |
| `marselha-espadas-04` | IIII | 4 de Espadas | Menor / espadas | `espadas-04.svg` |
| `marselha-espadas-05` | V | 5 de Espadas | Menor / espadas | `espadas-05.svg` |
| `marselha-espadas-06` | VI | 6 de Espadas | Menor / espadas | `espadas-06.svg` |
| `marselha-espadas-07` | VII | 7 de Espadas | Menor / espadas | `espadas-07.svg` |
| `marselha-espadas-08` | VIII | 8 de Espadas | Menor / espadas | `espadas-08.svg` |
| `marselha-espadas-09` | VIIII | 9 de Espadas | Menor / espadas | `espadas-09.svg` |
| `marselha-espadas-10` | X | 10 de Espadas | Menor / espadas | `espadas-10.svg` |
| `marselha-espadas-valete` | — | Valete de Espadas | Menor / espadas | `espadas-valete.svg` |
| `marselha-espadas-cavaleiro` | — | Cavaleiro de Espadas | Menor / espadas | `espadas-cavaleiro.svg` |
| `marselha-espadas-rainha` | — | Rainha de Espadas | Menor / espadas | `espadas-rainha.svg` |
| `marselha-espadas-rei` | — | Rei de Espadas | Menor / espadas | `espadas-rei.svg` |
| `marselha-ouros-01` | I | Ás de Ouros | Menor / ouros | `ouros-01.svg` |
| `marselha-ouros-02` | II | 2 de Ouros | Menor / ouros | `ouros-02.svg` |
| `marselha-ouros-03` | III | 3 de Ouros | Menor / ouros | `ouros-03.svg` |
| `marselha-ouros-04` | IIII | 4 de Ouros | Menor / ouros | `ouros-04.svg` |
| `marselha-ouros-05` | V | 5 de Ouros | Menor / ouros | `ouros-05.svg` |
| `marselha-ouros-06` | VI | 6 de Ouros | Menor / ouros | `ouros-06.svg` |
| `marselha-ouros-07` | VII | 7 de Ouros | Menor / ouros | `ouros-07.svg` |
| `marselha-ouros-08` | VIII | 8 de Ouros | Menor / ouros | `ouros-08.svg` |
| `marselha-ouros-09` | VIIII | 9 de Ouros | Menor / ouros | `ouros-09.svg` |
| `marselha-ouros-10` | X | 10 de Ouros | Menor / ouros | `ouros-10.svg` |
| `marselha-ouros-valete` | — | Valete de Ouros | Menor / ouros | `ouros-valete.svg` |
| `marselha-ouros-cavaleiro` | — | Cavaleiro de Ouros | Menor / ouros | `ouros-cavaleiro.svg` |
| `marselha-ouros-rainha` | — | Rainha de Ouros | Menor / ouros | `ouros-rainha.svg` |
| `marselha-ouros-rei` | — | Rei de Ouros | Menor / ouros | `ouros-rei.svg` |
