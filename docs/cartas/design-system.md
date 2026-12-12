# Design System oficial das cartas — TaroMediunico

Etapa 3.3.4-B. Base inspecionada: `ba7a0fa`. Direção aprovada pelo usuário: **Vitral Celestial Ornamentado**, detalhe ornamentado e verso padrão TaroMediunico, variando apenas o nome do baralho. Esta especificação orienta a produção futura; não ativa uma edição nem substitui imagens existentes.

## Linguagem visual

Vitral místico premium com painéis de cor translúcida, contornos dourados e luz interna. A silhueta central deve ser reconhecida antes dos ornamentos. A luz emana do símbolo e atravessa os painéis, com brilho localizado, sem névoa sobre nomes ou números. Evitar aparência de plástico, neon saturado, fotografia ou colagem de escolas diferentes.

Hierarquia: símbolo/personagem → nome e número → moldura → detalhes secundários. Ornamentação rica nas bordas, com arcos, pequenas estrelas, arabescos e segmentos de vitral coerentes entre cartas. Não preencher todas as áreas com ruído. Preservar respiro ao redor do símbolo e contraste entre figura e fundo.

## Paleta oficial e tipografia

Os quatro primeiros tons reaproveitam os tokens atuais de `public/css/celestial.css`; os demais são extensões para ilustração, sem alteração dos estilos do site.

| Papel | Cor | Aplicação |
| --- | --- | --- |
| Roxo profundo | `#110D20` | Fundo e sombras, correspondente a `--night` |
| Roxo de superfície | `#1B142B` | Painéis escuros, `--surface` |
| Dourado principal | `#D7B782` | Moldura, chumbo dourado do vitral e títulos, `--gold` |
| Ametista | `#A488D4` | Vidro violeta e reflexos, `--violet` |
| Azul-noturno | `#182944` | Profundidade e contraste frio |
| Luz interna | `#F4E7C5` | Realces localizados; não cobrir texto |
| Marfim | `#F4EDF7` | Texto claro quando o dourado perder leitura |

Cores específicas dos símbolos são permitidas: verde do Trevo, vermelho do Coração, azul do mar, tons naturais das figuras. Permanecem subordinadas à paleta comum. Não diferenciar sistemas ou cartas somente por cor.

Títulos: família serifada coerente com Georgia/Times New Roman já usadas no site; peso e espaçamento moderados, sem caligrafia rebuscada. Informação auxiliar: Segoe UI/system-ui. Na arte final, converter os títulos em contornos vetoriais ou incorporá-los na imagem raster; manter texto acessível em metadados/legenda da interface. Não carregar fontes remotas a partir da carta. Licença da fonte usada no original deve permitir a distribuição da exportação.

## Geometria, moldura e leitura

- Proporção digital obrigatória **160:248 (20:31)**, igual à mesa atual. Referência de exportação: **800 × 1240 px**; mestre raster de **1600 × 2480 px** ou superior na mesma proporção. SVG com `viewBox="0 0 160 248"` ou equivalente proporcional.
- Moldura comum: duas linhas douradas, cantos e cabeceira ornamentados, campo central com arco de vitral. No referencial 160 × 248, margem externa mínima de 6 unidades e área de texto segura a pelo menos 12 unidades das bordas. Ornamentos nunca invadem o título ou os algarismos.
- Faixa superior de número: y=14–34; cena principal aproximadamente x=18–142/y=40–194; nome na faixa y=202–234. São zonas de composição, não posições da tiragem. Nome pode usar duas linhas, sem abreviação do canônico.
- Título de referência de 12–14 unidades, com altura visual equivalente a pelo menos 12 px na miniatura de 160 px; ajustar a faixa, não reduzir indefinidamente a fonte. Traços estruturais em torno de 1–1,5 unidade; detalhes menores podem desaparecer sem prejudicar o símbolo.
- Conferir miniatura a **120 e 160 px de largura**, tamanho desktop e zoom a 800 px. A 120 px o símbolo deve ser inequívoco; nome e número continuam disponíveis na legenda acessível. A 160 px o título deve ser lido sem ampliar. Conferir também em escala de cinza e fundo escuro.
- Não impor novos textos, cores, brilho ou ícones ao estado oculto/revelado da Mesa. Essas condições continuam sob controle da interface existente.

## Regras por sistema

**Petit Lenormand / Baralho Cigano:** representação direta e simbólica, um objeto principal por carta. Número arábico e nome canônico existentes. Paisagem e vitral são apoio; não acrescentar cenas interpretativas, personagens ou correspondências de Tarot. Manter IDs `lenormand-*` e seus números. O Coração é `lenormand-24`, não a quarta carta do baralho por ser o quarto modelo desta etapa.

**Tarot de Marselha:** preservar a composição reconhecível da tradição, reinterpretada em desenho original. Usar títulos e numeração do catálogo atual: Justiça VIII, Força XI, Mat sem número e XIII sem título tradicional; romanos aditivos como IIII/VIIII. Maiores preservam personagens, gestos e atributos próprios. Menores numerais preservam o objeto do naipe e composição emblemática; não importar cenas narrativas de outro sistema. Paus, Copas, Espadas e Ouros permanecem distintos. Figuras da corte não recebem números artificiais. A especificação destes oito modelos de frente não altera regras interpretativas ou métodos.

## Verso compartilhado

Template visual único: fundo roxo profundo, vidro ametista/azul-noturno, moldura dourada ornamentada, **estrela de quatro pontas da identidade existente** ao centro. Referências locais: `.brand-star` em `public/index.html` e estrela já desenhada em `public/img/oraculo.svg`. Reutilizar essa identidade; não criar monograma, novo logotipo ou emblema para cada sistema. Não usar toda a ilustração inclinada de `oraculo.svg` como verso, pois ela não é simétrica.

O padrão tem simetria geométrica horizontal/vertical na moldura e no campo ornamental, e **simetria rotacional exata de 180° do conjunto**. Centro fixo em (80,124). Uma estrela com pontas iguais e motivos dispostos em pares opostos evita indicar orientação. A identificação textual aparece duas vezes: bloco superior e cópia girada 180° na posição oposta. Não espelhar letras; preservar leitura de ambos os sentidos. Nenhum detalhe assimétrico, assinatura ou marca de canto pode revelar orientação.

Blocos de texto de duas linhas: `BARALHO / CIGANO` e `TAROT DE / MARSELHA`. Somente essas palavras variam; geometria, paleta, escala, posições, peso tipográfico e ornamentos são idênticos. Usar a mesma caixa de texto para ambos, dimensionada para o maior rótulo. O nome canônico completo fica nos metadados. Não adicionar número de carta, naipe ou informações de sorteio ao verso. O mesmo template admite futuros nomes em até duas linhas, mediante revisão de legibilidade, sem criar uma nova marca.

## Dez artes-modelo

A relação de IDs e caminhos propostos está em [modelos-v1.json](modelos-v1.json). São **oito frentes e dois versos**; todos estão `planejado`, sem arquivo de imagem produzido ou URL ativa. IDs de verso identificam assets documentais, não cartas sorteáveis.

| ID estável | Nome canônico | Número visível | Sistema | Tipo | Arquivo planejado |
| --- | --- | --- | --- | --- | --- |
| `lenormand-1` | Cavaleiro | 1 | `petit-lenormand` | Frente | `lenormand-cavaleiro-v1.svg` |
| `lenormand-2` | Trevo | 2 | `petit-lenormand` | Frente | `lenormand-trevo-v1.svg` |
| `lenormand-3` | Navio | 3 | `petit-lenormand` | Frente | `lenormand-navio-v1.svg` |
| `lenormand-24` | Coração | 24 | `petit-lenormand` | Frente | `lenormand-coracao-v1.svg` |
| `marselha-maior-01` | O Mago | I | `tarot-marselha` | Frente | `marselha-o-mago-v1.svg` |
| `marselha-maior-03` | A Imperatriz | III | `tarot-marselha` | Frente | `marselha-a-imperatriz-v1.svg` |
| `marselha-maior-19` | O Sol | XVIIII | `tarot-marselha` | Frente | `marselha-o-sol-v1.svg` |
| `marselha-copas-01` | Ás de Copas | I | `tarot-marselha` | Frente | `marselha-as-de-copas-v1.svg` |
| `verso-baralho-cigano` | Verso — Baralho Cigano | — | `petit-lenormand` | Verso | `verso-baralho-cigano-v1.svg` |
| `verso-tarot-marselha` | Verso — Tarot de Marselha | — | `tarot-marselha` | Verso | `verso-tarot-marselha-v1.svg` |

### Briefs de composição

1. **Cavaleiro:** comunicar movimento e chegada. Obrigatórios: cavaleiro montado, cavalo inteiro ou silhueta completa reconhecível, direção clara de deslocamento e caminho simples. Moldura em arco acompanha o movimento. Evitar mensageiro a pé, figura da corte de Tarot ou cavalo escondido por arabescos. Na miniatura devem distinguir-se cavalo e cavaleiro.
2. **Trevo:** comunicar o símbolo de sorte de forma imediata. Obrigatórios: trevo central de quatro folhas bem separadas, haste e verde luminoso em contraste com roxo. Orvalho e vitral como detalhes secundários. Não misturar folhas às rosetas da moldura; quatro lóbulos devem permanecer contáveis a 120 px.
3. **Navio:** comunicar viagem e deslocamento. Obrigatórios: embarcação à vela, casco reconhecível, mastros, velas e linha de mar. Luz noturna atravessa as velas; não converter em nave espacial ou acrescentar símbolos de outros baralhos. Silhueta do casco e velas deve sobreviver à redução; ondas simples na área central.
4. **Coração:** símbolo afetivo direto. Obrigatórios: coração vermelho central, contorno dourado, lóbulos e ponta nítidos, luz interna sem apagar o vermelho. Ornamentos podem envolver o coração sem atravessar sua silhueta. Não acrescentar espadas, chamas ou anatomia que alterem a identidade Lenormand. Contorno legível sem depender da cor.
5. **O Mago — Le Bateleur:** figura humana diante de mesa com pequenos instrumentos, uma mão elevada segurando bastão e outra relacionada aos objetos da mesa; chapéu amplo e postura ativa. Preservar o caráter de Bateleur de Marselha em desenho original. Não importar automaticamente infinito flutuante, jardim ou composição de outra escola. Número I e título O Mago. Mãos, mesa e bastão precisam distinguir-se do chumbo dourado do vitral.
6. **A Imperatriz:** figura coroada sentada, cetro e escudo com águia reconhecível. Coroa, postura, atributos e título III preservam a referência de Marselha; não substituir a cena por paisagem de trigo ou símbolos astrológicos de outra escola. Silhueta clara, rosto livre de junções excessivas do vitral; águia legível como atributo secundário no zoom.
7. **O Sol:** sol com rosto e raios acima de duas figuras humanas, com muro baixo e chão visíveis. Luz dourada une a cena sem apagar as figuras. Preservar XVIIII; não trocar pela cena de criança única montada em cavalo. Na miniatura, disco solar e duas figuras separados; no zoom, feições e raios detalhados.
8. **Ás de Copas:** uma taça monumental, de estrutura ornamentada/arquitetônica, base e bojo distintos, como único emblema principal de Copas. Sem cena narrativa, mão saindo de nuvem ou pomba importada de outro sistema. Número I conforme o catálogo existente; nome Ás de Copas. Recortes do vitral devem reforçar o contorno de taça e não fazê-la parecer só um edifício. Uma única copa permanece evidente na miniatura.
9. **Verso — Baralho Cigano:** transmitir a identidade comum TaroMediunico. Obrigatórios: template simétrico descrito acima, estrela existente, fundo roxo e rótulo BARALHO/CIGANO em blocos opostos. Sem número ou símbolo de carta. Conferir sobreposição com rotação de 180° e leitura do rótulo a 160 px.
10. **Verso — Tarot de Marselha:** o mesmo objetivo, estrela e todos os mesmos componentes do modelo 9. Alterar exclusivamente as palavras para TAROT DE/MARSELHA. Conferir que nem tamanho do emblema nem espessura das bordas variaram; mesma validação de simetria e miniatura.

Os atributos acima são briefs para criação autoral, não instruções para copiar uma gravura ou uma edição comercial. A revisão da tradição e da legibilidade acontece antes da aprovação dos arquivos finais, usando também as referências já reunidas em [tarot-marselha-artes.md](../tarot-marselha-artes.md).

## Estrutura e manifesto de assets

Estrutura proposta; somente documentos e manifesto existem nesta entrega:

```text
docs/cartas/
  design-system.md
  modelos-v1.json                 # planejamento; não importado pela aplicação
artes/cartas/                     # futura área de produção, fora de public
  petit-lenormand/vitral-celestial-v1/mestres/
  tarot-marselha/vitral-celestial-v1/mestres/
public/img/mesa-astral/            # futuras exportações, após aprovação
  petit-lenormand/vitral-celestial-v1/otimizadas/
  tarot-marselha/vitral-celestial-v1/otimizadas/
```

Mestres: fontes editáveis em SVG ou formato nativo do ilustrador (com camadas), e raster de alta resolução quando aplicável; não servir arquivos de trabalho ao navegador. Exportações otimizadas: SVG autossuficiente, PNG ou WebP conforme a compatibilidade aprovada. Exemplo: `public/img/mesa-astral/petit-lenormand/vitral-celestial-v1/otimizadas/lenormand-cavaleiro-v1.svg`. Os dois versos usam suas respectivas pastas de sistema, derivados do mesmo template mestre.

Nomes ASCII, minúsculos, hífens, sem acentos; não derivar o ID da carta do nome do arquivo. `vitral-celestial-v1` é edição visual planejada e não a versão do catálogo ou do método. Nesta base o Lenormand continua catálogo 2/`svg-inicial`; Marselha continua catálogo 1/`temporaria-v1`. Nenhuma dessas referências muda aqui.

Ao alterar bytes de uma imagem publicada, criar edição/pasta `vitral-celestial-v2` e sufixo `-v2`; nunca sobrescrever a URL `v1`. Rascunhos anteriores à publicação podem ter revisões no diretório mestre, sem expor URLs estáveis prematuramente. Novas cartas do mesmo lançamento seguem a versão de edição acordada; não completar um catálogo com links quebrados.

O manifesto documental contém versão própria, status por modelo, ID do sistema, ID canônico da carta (nulo para verso), ID do asset, nome, números, caminho do mestre e exportação planejada. Caminho planejado não significa que o arquivo exista. Antes da publicação, o manifesto de entrega deve incluir caminho real de cada formato, dimensões, MIME, tamanho em bytes, SHA-256, autor, origem, licença comprovada e data de aprovação. Checksums e licenças só são preenchidos com evidência dos arquivos entregues; não inventar dados ou marcadores que pareçam aprovação.

## Integração futura e preservação

1. Produzir e revisar os dez modelos; aprovar unidade de estilo e atributos tradicionais. A aprovação desta direção não equivale à aprovação de imagens ainda inexistentes.
2. Manter as imagens atuais ativas até uma entrega de integração validada. O catálogo completo precisa ter referências válidas para todas as cartas: os dez modelos não completam as 36/78 frentes. Uma futura edição parcial deve mapear explicitamente as demais imagens existentes, com validação compatível dos metadados; não registrar uma edição incompleta de forma implícita.
3. Hoje `catalogos.js` e `outbox.js` aceitam caminhos **SVG locais**. PNG/WebP são formatos recomendados para arte complexa, mas dependem de alteração posterior e restrita de ambos os validadores, MIME/decodificação e testes CSP; nenhuma mudança é feita agora. Não liberar URLs arbitrárias nem `data:` para contornar a restrição.
4. SVGs: sem scripts, eventos `on*`, `foreignObject`, entidades/DOCTYPE, animação executável ou referências externas (`href`, CSS `url()`, fontes). Referências internas a gradientes/clipPaths são permitidas após inspeção; não tratar IDs internos como rede. Usar recursos locais e documento autocontido, sem enfraquecer a CSP. A animação de distribuição/flip continua no componente da Mesa, fora da ilustração.
5. Registrar cada edição no resolvedor apropriado somente em outra entrega autorizada; conservar IDs, numeração e métodos. Marselha deve manter consistência de `edicao`, `versaoArtes` e `referenciaVisual` por carta. O manifesto documental não é um catálogo de runtime nem deve ser enviado pelo Socket.io.
6. Novas tiragens congelam suas referências. Não migrar/regravar snapshots, ordens, metadados ou eventos históricos para buscar a arte mais recente. Manter todas as URLs antigas acessíveis, imutáveis e incluídas em backups/pacotes de implantação. Reverter uma edição ativa não apaga arquivos referenciados pelo histórico.
7. Conferir carregamento, ausência de requests de faces ocultas antes da revelação, ambos os perfis, ampliação, desktop/mobile, CSP, shuffle/distribuição/flip e recuperação de histórico com edições antigas. São critérios para a integração futura, não testes já executados nesta etapa.
8. Exportar sem metadados privados; registrar autor/licença e autorização de uso dos componentes. Proibido copiar imagens de edições comerciais protegidas. Referências históricas não autorizam reproduzir restaurações comerciais. Confirmar direitos dos materiais de origem e fontes antes da distribuição.

## Validação desta entrega e pendências

Entrega exclusivamente documental, com manifesto JSON não executável. Não foram geradas ilustrações, placeholders gráficos ou novos logos; não se alteraram imagens, CSS/JS ativos, banco, Prisma, serviços, regras financeiras ou contratos Socket.io. Checks limitados à sintaxe/coerência do manifesto, confronto de IDs/nomes/números com a biblioteca local, unicidade dos dez modelos, coerência de caminhos e diff. Sem testes de aplicação ou acesso MySQL, pois não há mudança executável.

Pendências: produzir/aprovar os dez modelos e o template mestre; confirmar licenças/fontes; inspecionar simetria e legibilidade nas artes reais; completar ou mapear explicitamente o restante de cada edição; integrar formatos/catálogo numa etapa posterior com testes. A estrutura proposta não reserva novos IDs de cartas e não modifica registros históricos.
