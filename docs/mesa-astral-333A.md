# Etapa 3.3.3-A — métodos do Petit Lenormand

Base Git limpa: `5de5b9f`. Implementação local em 14/11/2026, sem migrations, geração de Prisma Client, mudanças em credenciais MySQL, serviços, carteiras ou regras financeiras. A estrutura permanece com dezesseis modelos e três migrations. Não houve push.

## Métodos e versões

O catálogo corrente do mesmo Petit Lenormand passa à **versão 2**. Edição `svg-inicial`, versão das artes `1`, 36 identidades, nomes, imagens e verso foram preservados.

| Identificador estável | Método | Versão | Posições | Disposição/ordem |
| --- | --- | --- | --- | --- |
| `linha-tres` | Linha de três cartas | 1 | Primeira, segunda, terceira | Linha, esquerda para direita |
| `carta-unica` | Carta única | 1 | Carta central | Uma posição central |
| `linha-cinco` | Linha de cinco cartas | 1 | Primeira a quinta | Linha, esquerda para direita |
| `quadro-nove` | Quadro de nove cartas | 1 | Superior esquerda/centro/direita; centro esquerda/centro/direita; inferior esquerda/centro/direita | Grade 3 × 3, linha a linha; centro na quinta posição |

Cada definição inclui quantidade, posições, descrição e regras próprias: sem repetição, sem cartas invertidas, revelação individual, ordem da disposição e interpretação contextual pelo tarólogo. Não foram atribuídas interpretações temporais obrigatórias nem introduzidos outros sistemas oraculares.

A linha de três conserva identificador, quantidade, posições, nome e descrição originais. Catálogos antigos de versão 1, que não declaravam versão individual do método, continuam sem receber esse campo nos dados armazenados. Não se escreveu versão nova sobre snapshots existentes.

## Compatibilidade e persistência

O motor criptográfico e a representação relacional já aceitavam a quantidade declarada pelo método; nenhuma coluna ou constraint precisou mudar. O embaralhamento continua com Fisher–Yates/crypto.randomInt e 36 identidades privadas; a distribuição usa somente a quantidade do método escolhido.

O backend continua validando conta, perfil, participação, sala, revisão, idempotência, fase e encerramento. Somente o tarólogo autorizado seleciona e comanda. Histórico/cliente permanecem somente leitura; cartas ocultas não são enviadas.

Dois acréscimos compatíveis no transporte:

- `metodoDetalhes` contém a definição pública congelada da tiragem em snapshots, eventos e histórico. A outbox valida/saneia esses dados; eventos antigos sem esse campo continuam aceitos.
- `mesa_obter.sistemasDisponiveis` separa opções atuais do catálogo congelado em `sistemas`. Assim, uma consulta que usou catálogo 1 vê as quatro opções ao preparar a próxima tiragem, sem alterar a anterior. A seleção continua bloqueada durante uma tiragem aberta.

A recuperação e o histórico usam o catálogo salvo, mesmo que a edição deixe de existir no catálogo corrente. Nessa situação, as opções atuais podem ficar indisponíveis; a leitura histórica continua possível. Metadados, cartas, URLs de imagem e ordem histórica permanecem congelados no banco.

## Interface

- Renderização dinâmica de 1, 3, 5 ou 9 posições, a partir do método confirmado no servidor.
- Carta única centralizada, com até 280 px de largura; linha de três conserva a escala/layout anterior.
- Linha de cinco em uma fileira, com mínimo de 160 px por carta; rolagem horizontal quando faltar largura.
- Quadro de nove mantém três colunas e três linhas. No celular, mínimo de 160 px por carta e rolagem horizontal para explorar a grade, sem transformar a disposição em duas colunas.
- Nomes e posições legíveis, ampliação individual e recuperação da posição horizontal durante revelações.
- Altar Celestial e artes existentes preservados. Embaralhamento, voo do maço até cada posição e flip continuam nativos/leves; a rotação intermediária foi adaptada às colunas. Movimento reduzido continua respeitado.

## Artes futuras — verificação e proposta

As identidades `lenormand-1` a `lenormand-36` são independentes da imagem. O sorteio trabalha com essas identidades; o snapshot armazena edição/versões, catálogo e metadados por carta, incluindo o caminho de imagem. Os testes confirmam a preservação das imagens/identidades atuais e da recuperação com catálogo antigo.

**Compatibilidade atual:** artes SVG locais podem receber nova edição e URLs imutáveis/versionadas, mantendo os mesmos IDs. O resolvedor atual oferece somente `svg-inicial`; os validadores do catálogo e da outbox aceitam somente caminhos SVG locais. PNG/WebP/JPEG exigem uma entrega aprovada de compatibilidade.

Proposta para a futura identidade artística, sem ajuste de banco agora:

1. Registrar outra edição/versionamento de arte no resolvedor do catálogo, mantendo a edição anterior disponível para leitura.
2. Acrescentar arquivos em diretório versionado, sem sobrescrever URLs antigas.
3. Preservar IDs, ordem lógica e regras dos métodos; congelar novas referências somente em novas tiragens.
4. Se o formato aprovado não for SVG, ampliar de forma restrita os validadores de caminho/formato do catálogo e da outbox e validar CSP/decodificação.

Não há necessidade estrutural identificada no banco: os metadados são JSON já versionado. Nenhuma arte foi substituída ou gerada e Tarot de Marselha não foi implementado.

## Testes executados

| Teste | Resultado e natureza |
| --- | --- |
| `npm test` | **434 aprovados**, zero falhas/ignorados; inclui sete novos testes de métodos/histórico. Persistência simulada nos testes offline. |
| `node tests/browser/mesa-astral.cjs` | **8 grupos aprovados**, HTTP/Socket.IO e Edge reais com persistência em memória; quatro métodos, ambos os perfis, ampliação, animações, refresh, 320/390/480/768/1024/1440/1920 px conforme cenário, movimento reduzido; zero erros JS/console/CSP. |
| `node tests/browser/atendimento-protegido.cjs` | **5 grupos aprovados**, Prisma simulado; zero erros JS/console/CSP. |
| `mesa-metodos-duravel.cjs` pelo iniciador privado | **7 grupos MySQL reais aprovados**, commit durável e limpeza confirmados. |
| `node tests/mysql-real/agendamento-precisao.cjs` | **7 grupos HTTP/MySQL aprovados**, em transação externa revertida; inclui doze agendamentos naturais e regressão de liquidação/mesa. |
| Sintaxe JS/PowerShell e diff | Sem erros. |

Cobertura durável em `taromediunico_dev`:

1. POST /consultas com a correção temporal, commit real confirmado por **outro PrismaClient**, replay idempotente, um débito e política protegida.
2. Carta única, linha de três, linha de cinco e quadro de nove: quantidade, ausência de duplicatas, projeção segura, revelação sincronizada cliente/tarólogo pela outbox, comando repetido, dois sockets disputando uma revisão e apenas um sucesso, reconexão e recuperação com serviço reinstanciado.
3. Tiragem sintética do catálogo 1 criada antes das novas: registro e 36 metadados de cartas mantidos exatamente iguais após as quatro tiragens do catálogo 2.
4. Saldo e tempo faturável não mudaram durante as ações da Mesa, com atendimento deliberadamente pausado.
5. Finalização pelo fluxo protegido, liquidação concluída, estorno único, comando recusado após encerramento e cinco tiragens em histórico somente leitura.

O teste financeiro com relógio lógico controlado conservou 5.000 ms, cobrança de 25 centavos e estorno de 2.975 centavos. Os doze agendamentos naturais usaram relógios normais. Não se apresenta tempo lógico como medição de cinco segundos de parede.

Os testes de navegador capturam animações em quadros controlados para evitar que uma animação curta termine antes da inspeção em uma aba em segundo plano; depois as liberam. Não foram alteradas durações de produção para acomodar testes. Capturas de desktop/celular foram inspecionadas visualmente.

## Isolamento, limpeza e limites

O ensaio durável usou servidor HTTP/Socket.IO em porta temporária, rotas/autenticação/serviços reais e advisory lock financeiro. Não inicializou o bootstrap nem o worker global da aplicação, para não processar a consulta anterior que já estava em andamento. A outbox do teste ficou restrita ao ID sintético; operações pendentes de outras consultas não foram marcadas/publicadas.

Fixtures `e331e1-UUID`, dois usuários próprios e relações identificadas foram removidos pela limpeza já existente, em transação, com validação de identidade, relações externas e escopo. Resultado: **CONFIRMADA**, com hashes/contagens dos dados anteriores e estrutura iguais ao inventário inicial. AUTO_INCREMENT consumido pelos testes não é rebobinado. Nenhuma migration, conta MySQL ou dado anterior foi alterado.

A senha existente de taro_migrate chegou somente pela janela local. O cache DPAPI CurrentUser temporário, em diretório com ACL exclusiva, foi removido automaticamente ao sucesso e sua ausência foi conferida. Nenhuma senha/token/backup/registro de teste entrou no Git.

Relatório durável sanitizado fora do Git: `%TEMP%\mesa333-real-14a0c5d8-30a7-41fb-82dc-62726d42a20b.json`. Outros resultados/capturas estão nos caminhos temporários retornados pelas ferramentas. O script não executa migrations nem oferece reparo de banco.

Não houve teste de carga, dispositivo físico, outro navegador ou novo reinício real de processo Node para cada método. A recuperação desta etapa cobre persistência, cliente reconectado e serviço reinstanciado; a recuperação de processo do adaptador já foi exercitada na etapa D. O servidor principal existente não foi reiniciado durante os testes; contas/consulta de demonstração anteriores foram preservadas.

## Como experimentar os quatro métodos na Mesa persistente

No diretório do projeto, iniciar o servidor principal:

```powershell
npm start
```

Em **outro terminal**, preparar/relocalizar a consulta sintética e abrir as credenciais privadas existentes:

```powershell
node scripts/preparar-mesa-persistente-demo.js
notepad "$env:LOCALAPPDATA\TaroMediunico\mesa-persistente-demo\acesso-local.txt"
```

Base local: **http://127.0.0.1:3000**. Rota: **`/#/atendimento/ID`**, com o ID real impresso pelo preparador e gravado no arquivo privado. O preparador reaproveita contas próprias e agenda outra consulta quando a anterior já encerrou. Não iniciar uma segunda instância na mesma porta.

1. Abrir a URL do arquivo como **Cliente**, no navegador normal.
2. Abrir a mesma URL como **Tarólogo**, em janela anônima/outro navegador. Recarregar as páginas para obter o frontend atualizado.
3. Ambos confirmam prontidão; o tarólogo inicia a consulta no horário agendado, se ainda estiver agendada.
4. No tarólogo, selecionar Petit Lenormand e um dos quatro métodos. Clicar em **Preparar tiragem → Embaralhar → Distribuir** e revelar individualmente.
5. O cliente acompanha e amplia as reveladas. No celular, deslizar horizontalmente quando necessário; o quadro mantém a grade 3 × 3.
6. Clicar em **Encerrar tiragem** antes de selecionar outro método e repetir para experimentar os quatro. Atualizar/reconectar para confirmar recuperação.
7. Após finalizar a consulta, a mesma rota oferece histórico somente leitura; cartas ocultas continuam protegidas.

Ctrl+C encerra o servidor iniciado no próprio terminal. A persistência usa o MySQL dev; não se trata da demonstração em memória da porta 3103.

## Arquivos desta etapa

- `src/services/mesa-astral/biblioteca.js`, `catalogos.js`: definições e validações versionadas.
- `src/services/mesa-astral/motor.js`, `persistencia.js`, `servico-persistente.js`, `outbox.js`: projeção pública congelada, opções atuais separadas e compatibilidade histórica; motor de sorteio e tabelas reutilizados.
- `public/js/celestial/mesa-astral.mjs`, `public/css/mesa-astral.css`: posições/layouts dinâmicos e responsividade.
- `tests/mesa-astral-metodos.test.js`, `tests/browser/mesa-astral.cjs`: regressão dos quatro métodos e histórico.
- `tests/fixtures/lenormand-catalogo-v1.json`: definição pública histórica congelada a partir de `5de5b9f`, sem depender do histórico Git em execuções futuras dos testes; não contém dados de usuários ou registros MySQL.
- `tests/mysql-real/mesa-metodos-duravel.cjs`, `scripts/Testar-Mesa-Metodos-Duravel.ps1`: ensaio durável e entrada privada para limpeza.
- `tests/fixtures/agendamento-http-transacional.cjs`: expõe o servidor efêmero para conectar o Socket.IO real do teste.
- Este relatório e referência no relatório da precisão HTTP.

Commit e estado final do Git são informados no fechamento da entrega; nenhum push realizado.
