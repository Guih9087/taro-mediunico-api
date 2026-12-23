# Pipeline de produção artística — 116 artes

## Diagnóstico e escopo

Inspeção em 19/11/2026: branch `main`, Git inicialmente limpo, HEAD confirmado como `13142b6`. Foram lidos integralmente o [Design System](design-system.md), o [lote inicial](modelos-v1.json) e a [documentação de Marselha](../tarot-marselha-artes.md). Biblioteca real: `src/services/mesa-astral/biblioteca.js` e `tarot-marselha.js`. Não se encontraram divergências de IDs, nomes ou números no lote inicial.

O Lenormand tem 36 frentes, IDs `lenormand-1` a `lenormand-36`, catálogo 2 e imagens ativas em `public/img/mesa-astral/lenormand-N.svg`. Marselha tem 78 frentes, IDs próprios, catálogo 1 e imagens temporárias em `public/img/mesa-astral/tarot-marselha/temporaria-v1/`. Cada sistema tem seu verso. Esses caminhos e arquivos permanecem intactos. O gerador temporário de Marselha já verifica divergência antes de escrever; ele **não** é usado para produzir a coleção nova.

Reutilizam-se catálogo estático, IDs e dez nomes de arquivo aprovados, proporção 160:248, edições imutáveis e Node.js já instalado. Nenhuma dependência, configuração global, interface, autenticação ou banco foi adicionada.

## Estrutura e conciliação dos caminhos

O Design System prevê mestres em `artes/cartas` e **destino futuro** de exportações em `public/`. A tarefa atual exige manter a produção inteira fora da aplicação. O documento aprovado e seus dez registros foram preservados byte a byte: não se alteraram seus caminhos. A coleção registra separadamente `destinoFuturo` e a área de trabalho `exportacaoPlanejada`. Essa é uma separação operacional; não muda o padrão visual nem publica uma nova edição.

```text
docs/cartas/
  design-system.md                 # aprovado, preservado
  modelos-v1.json                  # dez briefs, preservados; não é status operacional
  colecao-v1.json                  # 116 registros operacionais, todos planned
  pipeline.md
scripts/cartas/
  catalogo.cjs                     # referência estática e planejamento
  arquivos.cjs                     # caminhos, hash e metadados dimensionais
  validar.cjs                      # regras de inventário, aprovação e histórico
  cli.cjs                         # comandos de leitura/planejamento
artes/cartas/
  petit-lenormand/vitral-celestial-v1/
    mestres/README.md
    otimizadas/README.md
  tarot-marselha/vitral-celestial-v1/
    mestres/README.md
    otimizadas/README.md
tests/cartas-pipeline.test.js
```

Não há cópias de imagens ativas, placeholders gráficos ou pastas paralelas em `assets/`. Os READMEs mantêm as quatro áreas vazias de imagens rastreáveis no Git. Novas revisões criam subpastas somente quando há produção real.

## Inventário e identificação

`colecao-v1.json` contém **114 frentes + 2 versos = 116**: 37 Lenormand e 79 Marselha. `assetId` identifica o trabalho artístico; `cartaId` é o ID real do motor, nulo nos versos. Nomes, números e algarismos visíveis vêm do catálogo, incluindo Mat e corte sem número, XIII sem título tradicional e Sol XVIIII. Não derivar IDs de nomes traduzidos.

Oito frentes do lote inicial: Cavaleiro, Trevo, Navio, Coração, O Mago, A Imperatriz, O Sol e Ás de Copas; mais os versos Baralho Cigano e Tarot de Marselha. Seus nomes de arquivo originais são reaproveitados, inclusive Coração = `lenormand-24`. Para as demais frentes, o nome de arquivo usa o ID estável e `-v1.svg`. O inventário confere a correspondência com o catálogo sempre que validado; não é um segundo catálogo do motor.

`mestrePlanejado`, `exportacaoPlanejada`, `formatoPrevisto` e `destinoFuturo` são **planejamento**, não prova de arquivos existentes. Todos começam com `estado: planned`, `aprovacao: pending`, `revisaoAtual: null`, `revisoes: []`. A referência de planejamento é SVG. Produção real pode registrar SVG, PNG, WebP, PSD ou KRA como mestre; exportações admitem SVG, PNG ou WebP. Arquivos nativos adicionais requerem expansão explícita do validador, sem liberar extensões arbitrárias.

## Estados e responsabilidade

| Estado de produção | Significado / requisitos |
| --- | --- |
| `planned` | Sem revisão produzida; aprovação `pending`; arquivo ausente é normal. |
| `generated` | Mestre inicial existe, identificado por revisão e SHA-256. O nome não implica geração por IA. |
| `review` | Revisão atual aguarda inspeção humana de estilo, símbolos, texto e legibilidade. |
| `revision` | Correções solicitadas; registrar motivo em `observacoes` da revisão/Git. |
| `approved` | Responsável humano aprovou explicitamente a revisão/hash; direitos registrados. |
| `exported` | Além da aprovação humana, exportação existe, hash e dimensões conferem. |
| `integrated` | Registro manual de integração já feita em outra entrega autorizada; edição fica imutável. |

A aprovação tem estado independente `pending`, `approved` ou `rejected`. Validação técnica nunca aprova visualmente uma imagem e **nenhum comando publica arquivos**, independentemente do estado. O validador verifica consistência do estado declarado, não automatiza transições nem confirma a identidade de quem editou o JSON. Revisão humana/Git é a trilha de responsabilidade.

Fluxo normal: planned → generated → review → approved → exported. Havendo correção, review → revision → nova revisão/generated → review. Uma alteração relevante de arte aprovada exige nova revisão, novo hash e nova aprovação. Não levar o objeto de aprovação da revisão antiga para a nova. Ao alterar somente a exportação já validada, usar uma nova revisão preservando a anterior; para uma edição integrada, criar v2.

## Procedimento operacional

Executar da raiz do repositório, em PowerShell, sem `.env`, serviço ou MySQL:

```powershell
node scripts/cartas/cli.cjs validar
node scripts/cartas/cli.cjs progresso
node --test tests/cartas-pipeline.test.js
```

1. Localizar o `assetId` na coleção e ler o brief/Design System. Produzir fora da aplicação, usando material original ou devidamente licenciado. Não executar os antigos geradores para substituir a arte aprovada.
2. Criar o diretório `mestres/revisoes/r001/` dentro do sistema/edição correto. Salvar nele o arquivo real com nome ASCII. O caminho planejado fornece a base/nome; revisões adicionam o nível `revisoes/rNNN` para evitar sobrescrita.
3. Calcular hash com `Get-FileHash -Algorithm SHA256 -LiteralPath 'caminho-do-mestre'`. Usar o resultado em minúsculas no JSON. Acrescentar `revisoes[0]`, selecionar `revisaoAtual: r001`, mudar `estado` para `generated`, conservar `aprovacao: pending`.
4. Para revisão visual, mudar para `review`. Registrar notas e referências de origem. Se recusada, usar `revision`/`rejected`, com motivo em `observacoes`. Para corrigir, preservar r001 e adicionar r002, com arquivo distinto, autor/data/hash novos; selecionar r002 e reiniciar aprovação pendente.
5. O responsável deve inspecionar composição, tradição, nome/número, miniaturas 120/160 px, zoom, simetria dos versos e licenças. Aprovar editando explicitamente `revisoes[n].aprovacao` e `direitos`, e só então usar os estados `approved`/`approved` no registro principal.
6. Exportar para `otimizadas/revisoes/r001/` (ou a revisão atual). Registrar `exportacao` com caminho, SHA-256, largura e altura. Executar o validador; marcar `exported` somente com arquivo presente e validação técnica aprovada. Guardar a evidência de execução no commit/revisão da entrega. A aprovação visual do mestre não é aprovação automática de qualquer exportação diferente.
7. Revisar o diff, incluir mestre/exportação, inventário e licença no commit local apropriado. Não incluir credenciais, metadados privados ou material sem direitos. O pipeline não faz commits nem push automaticamente.

Exemplo **estrutural**, não um registro aprovado ou arquivo produzido (substituir datas/pessoas/hashes apenas com evidência real):

```json
{
  "id": "r001",
  "mestre": "artes/cartas/petit-lenormand/vitral-celestial-v1/mestres/revisoes/r001/lenormand-cavaleiro-v1.svg",
  "sha256": "HASH_REAL_DE_64_CARACTERES_MINUSCULOS",
  "autor": "NOME_REAL_DO_AUTOR",
  "criadoEm": "DATA_ISO_REAL",
  "observacoes": "Referência da revisão e ajustes solicitados",
  "direitos": {"autor":"AUTOR_REAL","origem":"ORIGEM_COMPROVADA","licenca":"LICENCA_OU_AUTORIZACAO_COMPROVADA"},
  "aprovacao": {"responsavel":"RESPONSAVEL_REAL","em":"DATA_ISO_REAL","sha256":"HASH_REAL_DO_MESTRE"},
  "exportacao": {
    "arquivo":"artes/cartas/petit-lenormand/vitral-celestial-v1/otimizadas/revisoes/r001/lenormand-cavaleiro-v1.svg",
    "sha256":"HASH_REAL_DA_EXPORTACAO",
    "largura":800,
    "altura":1240
  }
}
```

Na primeira revisão produzida, omitir `aprovacao` e `exportacao`; esses objetos só entram nas etapas correspondentes. O exemplo deliberadamente não passa no validador, pois não inventa hashes, datas ou aprovação.

## Validação, versões e limites

O CLI retorna código 0 para sucesso e 1 para erro, com mensagens por asset. `progresso` também valida antes de reportar os totais e contagem por estado. JSON inválido, registro faltante, duplicata, nome/número/tipo divergente, edição inconsistente, caminho fora da convenção, travessia, caminho absoluto, ADS, nomes reservados Windows, links/junctions e extensão não permitida são recusados. Somente caminhos ASCII minúsculos são aceitos, eliminando colisões por caixa. Os destinos públicos são apenas strings planejadas: nenhum arquivo é copiado para eles.

Arquivos produzidos exigem existência e SHA-256 exato. O limite por arquivo é 100 MiB. Proporção conferida: 160:248. Exportação mínima: 800×1240; mestre raster PNG/WebP mínimo: 1600×2480. SVG pode ter apenas viewBox proporcional para mestre, mas exportação com apenas viewBox 160×248 não satisfaz o mínimo; usar dimensões absolutas 800×1240 ou superiores. PSD/KRA têm hash/existência verificados, **não dimensões**.

PNG/WebP: leitura de metadados dos cabeçalhos; não há decodificação completa de pixels ou prova de integridade do arquivo todo. SVG: leitura restrita de raiz/viewBox/dimensões e triagem conservadora de conteúdo potencialmente ativo/externo. Não é parser XML completo, sanitizador certificado ou auditoria de CSP. Arquivos rejeitados podem exigir simplificação/exportação autossuficiente; nunca remover a verificação para forçar aprovação. O validador não julga qualidade, tradição, legibilidade, simetria, direitos autorais ou veracidade das declarações humanas.

O CLI compara automaticamente o inventário com sua versão em **HEAD**: revisões anteriores não podem desaparecer nem ter ID/caminho/hash/autor/data alterados; aprovação e exportação já registradas ficam preservadas. Arquivos referenciados continuam com hash verificado. Registros `integrated` não admitem alteração na mesma edição. Essa proteção depende de histórico Git revisado: não impede um usuário de editar os próprios scripts ou falsificar dados e fazer commit deliberadamente. Executar o validador **antes do commit**, revisar o diff e preservar o histórico; não usar amend/reset para apagar aprovações. Esta etapa ainda não tem arquivos reais ou edições integradas para atestar preservação de bytes artísticos reais.

Para nova edição:

```powershell
node scripts/cartas/cli.cjs planejar v2
node scripts/cartas/cli.cjs validar docs/cartas/colecao-v2.json
node scripts/cartas/cli.cjs progresso docs/cartas/colecao-v2.json
```

`planejar` só cria inventário novo e quatro diretórios com notas; usa criação exclusiva (`wx`) e recusa sobrescrever inventário existente. Não duplica as imagens nem aprova/importa revisões de v1. As identidades das cartas são mantidas, os caminhos passam para `vitral-celestial-v2`. A coleção v1 e suas revisões permanecem conservadas. Não é necessário criar v2 agora.

## Integração posterior

Somente após todas as 116 artes aprovadas e exportadas, preparar entrega separada: conferir licenças, checksums e manifesto completo; validar SVG/CSP e decodificação real dos formatos; propor cópia para `destinoFuturo` e registro da nova edição no catálogo. A aplicação atual aceita SVG local, não PNG/WebP; eventual suporte raster exige autorização e testes próprios. Não alterar o motor para aceitar os arquivos desta área de produção.

Publicação deve preservar IDs, métodos e regras; novos snapshots fixam a edição nova, antigos mantêm suas URLs e metadados. Não sobrescrever arquivos históricos nem atualizar tiragens antigas. Testar cliente/tarólogo, ocultação, ampliação, mobile, animações, persistência e recuperação. Só depois de integração autorizada e efetiva registrar `integracao.commit`/`integracao.em` e estado `integrated`; essa anotação não provoca deploy.

## Relatório de entrega — 19/11/2026

Arquivos criados: este guia, `docs/cartas/colecao-v1.json`, os quatro módulos em `scripts/cartas/`, `tests/cartas-pipeline.test.js` e os quatro READMEs nos diretórios de mestres/otimizadas. **Nenhum arquivo preexistente foi modificado.** Estrutura e responsabilidades estão descritas acima; o inventário dos dez modelos continua sendo a referência de briefs, sem duplicar status operacional.

| Execução real | Resultado |
| --- | --- |
| `node scripts/cartas/cli.cjs planejar v1` | Criou inventário e quatro diretórios com notas; zero imagens. |
| `node scripts/cartas/cli.cjs validar` | Aprovado: 116 registros, 37 Lenormand, 79 Marselha; nenhum arquivo produzido a validar. |
| `node scripts/cartas/cli.cjs progresso` | 116 `planned`, todas as aprovações pendentes. |
| `node --test tests/cartas-pipeline.test.js` | 18 casos aprovados, zero falhas. |
| `npm test` | 461 testes offline aprovados, zero falhas/ignorados/cancelados. Inclui regressões existentes da Mesa e proteção financeira. |
| `git diff --check` | Sem erros. |
| Comparação com `13142b6` | `public/`, `src/`, `prisma/`, `package.json`, `package-lock.json` e os três documentos aprovados sem alterações. |

Os 18 testes cobrem: coleção/lote; ID duplicado; referência inválida; nome alterado; tipo errado; edição divergente; colisão por caixa; traversal; quantidade errada; formato inválido; aprovação indevida; exportação sem revisão/arquivo; nomes Windows; leitura dimensional/triagem; hash e aprovação explícita; exportação ausente, dimensões e histórico; v2 isolada; JSON inválido e recusa de sobrescrever inventário v1. Os buffers de imagem para testes existem **somente em memória**: não são artes produzidas e não foram gravados no workspace/disco.

Limitações efetivas: não há imagens reais desta coleção, logo não se atesta qualidade visual, legibilidade, simetria, segurança integral dos arquivos ou preservação de bytes de uma edição artística publicada. Os testes de metadados usam buffers controlados; decodificação completa e formatos nativos adicionais ficam para a integração/produção. A integridade histórica depende também da revisão dos commits Git. A etapa não conectou ao MySQL, não executou migrations, não mudou credenciais/portas/serviços e não iniciou/reiniciou a aplicação. Nenhum comando do pipeline escreve em `public/` ou altera estado de atendimento.

Pendências: receber os arquivos reais de produção externa, registrar revisões/licenças/aprovações humanas, validar exportações reais e, somente depois da aprovação de toda a coleção, preparar integração autorizada. Não há geração ou publicação automática nesta entrega.

## Importação da coleção Vitral Celestial — 22/11/2026

O plano original de 116 itens está em `colecao-v1.json`. Para o lote real recebido, consulte `importacao-vitral-v1.json`. Esse registro associa os PNGs preservados em `img/Tarot cigano/` e `img/Tarot marselha/` a IDs do motor e registra dimensões e SHA-256 dos dois arquivos de cada par. A contagem `planned` do planejamento original refere-se à produção pelo fluxo de revisões autorais. O campo `importacao` do validador informa a conferência física deste lote.

Execute `node scripts/cartas/cli.cjs validar` na raiz com os originais disponíveis. O perfil de importação `vitral-2x3` aceita mestre PNG de 1024 × 1536 e WebP de 800 × 1200. Para reproduzir a conversão, decodifique o PNG completo, reduza com filtro Lanczos e salve como WebP com qualidade 85 e método 4 (Pillow). Preserve título e moldura. Uma nova revisão publicada precisa de URL própria. O servidor continua lendo a referência salva para cada tiragem histórica.

As 37 exportações públicas do Cigano atendem à autorização de ativação após conferência. As 79 de Marselha ficam em `artes/cartas/tarot-marselha/vitral-celestial-v1/otimizadas/`. A revisão visual identificou seis ponteiras superiores no Oito de Paus e sete no Dez de Paus. Ambos exigem correção. Ás a Seis de Ouros estão presentes. Oito e Nove de Ouros apresentam oito e nove moedas. Nenhum comprovante separado de autoria ou licença acompanhou a importação.

No inventário, os nomes impressos Cão, O Louco (0), A Morte (XIII) e A Torre (XVI) correspondem respectivamente a Cachorro, Le Mat sem número, Arcano sem nome e A Casa de Deus. O título e o número visíveis prevaleceram sobre a numeração deslocada nos nomes de arquivo da Torre e da Estrela.

## Publicação de Marselha e recuperação dos mestres — 23/11/2026

As 79 artes ativas de Marselha estão em `public/img/mesa-astral/tarot-marselha/vitral-celestial-v1/otimizadas/`. A publicação reutiliza 77 exportações byte a byte e usa as revisões aprovadas r02 do Oito e do Dez de Paus. O inventário conserva as referências e hashes anteriores. Na primeira publicação, o Nove manteve o mestre identificado pelo SHA-256 original, recuperado do ZIP anterior com sufixo r01.

Para novas tiragens, a revisão r02 do Nove de Paus usa `marselha-paus-09-r02.webp`. A URL `marselha-paus-09.webp` continua servindo os bytes r01 para as tiragens anteriores.

Para reproduzir a validação em um checkout com esta integração, restaure o pacote privado `mestres-vitral-v1-paus-09-r02.zip` na raiz. Ele contém os 116 mestres usados e os três mestres anteriores, com os caminhos relativos do inventário. Obtenha o arquivo com o responsável pelo projeto. O pacote local precisa acompanhar a transferência para outra máquina.

```powershell
$pacote = Join-Path $env:LOCALAPPDATA 'TaroMediunico/revisao-nove-paus-r02/mestres-vitral-v1-paus-09-r02.zip'
if ((Get-FileHash -LiteralPath $pacote).Hash -ne 'db21cb5cf1d98a875be5147d7b00b25b000187036253e30168e0897edd31470c') { throw 'SHA-256 do pacote divergente' }
Expand-Archive -LiteralPath $pacote -DestinationPath .
node scripts/cartas/cli.cjs validar
```
