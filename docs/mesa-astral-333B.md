# Etapa 3.3.3-B — Tarot de Marselha

Base limpa verificada: `1e02be5`. Entrega local em 14/11/2026. Segundo sistema independente, com 78 cartas e três métodos próprios. Os quatro métodos e a edição corrente do Petit Lenormand foram preservados. Sem alteração de schema, migration, geração do Client, credenciais/configurações de serviços ou regras financeiras. Não houve push.

## Catálogo e métodos

Definição independente em `src/services/mesa-astral/tarot-marselha.js`; registro em `biblioteca.js`. Sistema `tarot-marselha`, catálogo 1, edição `temporaria-v1`, artes 1. Identidades `marselha-*`, 22 maiores e 56 menores, 14 por naipe (Paus, Copas, Espadas e Ouros). Mat sem número, Justiça VIII, Força XI e XIII sem título tradicional. Categoria, naipe, numeração de apresentação e referência visual versionada acompanham cada carta.

| Método | ID estável | Versão | Posições / regra |
| --- | --- | --- | --- |
| Carta única | `marselha-carta-unica` | 1 | Carta da questão; posição única |
| Linha de três | `marselha-linha-tres` | 1 | Primeiro, segundo e terceiro arcano; esquerda para direita |
| Linha de cinco | `marselha-linha-cinco` | 1 | Primeiro, segundo, central, quarto e quinto arcano; esquerda para direita |

Todos usam maiores e menores, sem repetição, sem invertidas e com revelação individual. A interpretação contextual de Marselha tem identificador próprio. Não há correspondências interpretativas importadas do Lenormand ou posições passado/presente/futuro impostas. Outros métodos poderão declarar novas definições, posições e layouts sobre o mesmo motor e persistência; Cruz Celta não foi implementada.

Catálogo completo, arquivos das 78 cartas, convenções, fontes consultadas e plano da edição artística: **[tarot-marselha-artes.md](tarot-marselha-artes.md)**. São 78 cartões tipográficos temporários mais um verso próprio. Não se usaram artes comerciais ou do Lenormand. O gerador recusa sobrescrever arquivos existentes divergentes. As artes definitivas continuam pendentes de criação/aprovação.

## Persistência e segurança

O schema atual de 16 modelos já suporta 78 cartas: quantidade positiva, ordem/posição sem limite de 36, IDs VARCHAR(64) e metadados/catálogo em JSON. Não houve incompatibilidade estrutural nem necessidade de proposta de migration.

O motor Fisher–Yates/`crypto.randomInt`, autorização, transações, revisões e idempotência permanecem os existentes. O catálogo é resolvido por sistema/edição; as opções atuais oferecem os dois sistemas. Histórico e recuperação continuam usando o JSON congelado, independentemente da edição corrente. IDs, versões e snapshots anteriores não foram atualizados.

Os metadados próprios de Marselha são validados e projetados apenas para cartas reveladas, inclusive Mat e corte sem número. A outbox continua recusando uma identidade em posição oculta. Categoria/naipe/numeração/referência visual são uma extensão compatível da carta revelada; a projeção Lenormand permanece igual. Nenhum evento Socket.IO foi renomeado: `mesa_obter`, `mesa_comando` e `mesa_atualizada` continuam os mesmos. Não existe evento para enviar o maço privado.

Somente o tarólogo da consulta, aprovado, ativo e dentro da sala autenticada pode selecionar e comandar. Cliente acompanha/amplia. Consulta finalizada/cancelada ou atendimento encerrado bloqueia comandos no backend. Histórico é somente leitura. Não foram modificados carteira, cobrança, início faturável, duração contratada, estornos ou tolerâncias.

## Interface

Seletor com os dois sistemas e métodos próprios; contador do maço passa de 36 a 78 conforme o sistema confirmado. Avisos de arte temporária no cabeçalho e na ampliação. Ampliação usa a numeração tradicional, sem atribuir zero ao Mat nem números às figuras da corte.

Altar Celestial, embaralhamento em camadas, distribuição a partir do maço e flip 3D preservados. Uma carta fica centralizada; três cartas de Marselha mantêm mínimo de 160 px, assim como a linha de cinco. No celular há rolagem horizontal e ampliação, sem compressão excessiva. Os estilos da linha de três Lenormand foram preservados. Sem dependências novas ou relaxamento de CSP.

## Testes efetivamente executados

| Execução | Resultado |
| --- | --- |
| `npm test` | **443 aprovados**, zero falhas, ignorados ou cancelados; 9 novos casos de Marselha. Persistência simulada nos testes offline. |
| `node tests/browser/mesa-astral.cjs` | **11 grupos aprovados**, HTTP/Socket.IO e Edge reais, armazenamento em memória; sete métodos, cliente/tarólogo, segurança do DOM, animações, ampliação, refresh, movimento reduzido e responsividade. Zero erros JS/console/CSP. |
| `node tests/browser/atendimento-protegido.cjs` | **5 grupos aprovados na repetição isolada**, Prisma simulado. A primeira execução em paralelo terminou por timeout aguardando “Liquidação confirmada”; não houve erro JS/CSP. Nenhuma regra financeira foi alterada para acomodar o teste. |
| `Testar-Mesa-Metodos-Duravel.ps1` | **10 grupos aprovados no MySQL dev real**, com commit, leitura por outro Client, sete métodos, outbox, sockets, revisão concorrente, idempotência e limpeza confirmada. |
| `node tests/mysql-real/agendamento-precisao.cjs` | **7 grupos HTTP/MySQL aprovados**, incluindo 12 agendamentos naturais, fronteira de 1 ms, UTC/-03:00 e liquidação proporcional. Rollback real confirmado. |
| `mesa-dev-browser.cjs` no servidor principal | **Aprovado com MySQL real**, Marselha/linha de três, dois logins, início protegido, revelação, relógios confirmados, atualização de página, desktop/mobile e finalização protegida. Outra execução confirmou o histórico somente leitura para os dois perfis após encerramento. Zero erros JS/CSP. |
| Sintaxe JS/PowerShell, gerador e `git diff --check` | Sem erros. |

No teste durável, cada um dos três métodos Marselha foi recuperado em **dois processos Node novos e independentes**, com novo PrismaClient e JWT real: seis recuperações comparadas exatamente ao snapshot anterior, além da reconexão Socket.IO e reinstanciação do serviço. A ordem privada persistida contém 78 IDs distintos; cada distribuição tem a quantidade correta. Foram preservados registro e metadados de uma tiragem sintética do catálogo Lenormand 1. Saldo e tempo faturável não mudaram durante os comandos da Mesa, com atendimento deliberadamente pausado. Finalização gerou estorno único e oito tiragens em histórico somente leitura.

O teste de precisão conservou 5.000 ms, cobrança de 25 centavos e estorno de 2.975 centavos, com relógio lógico controlado; não é medição de cinco segundos de parede.

As primeiras rodadas apontaram largura insuficiente para três cartas Marselha no celular e configuração de autenticação incorreta no novo processo de teste. Ambas foram corrigidas, com repetição aprovada. O smoke do servidor principal inicialmente terminou por timeout ao finalizar; a causa dessa primeira recusa não foi isolada. O harness passou a repetir a ação pelo botão, preservando a validação normal do backend diante de revisões concorrentes, e a nova rodada finalizou com sucesso.

## Isolamento, limpeza e limites

O ensaio durável usa servidor de teste em porta efêmera, rotas/JWT/serviços e MySQL reais, lock financeiro e outbox restrita à própria consulta. Não executa o bootstrap/worker global. As fixtures `e331e1-UUID` foram removidas pelo guardião existente, por manifesto e transação. Hashes/contagens de dados anteriores e estrutura foram iguais antes/depois: **limpeza CONFIRMADA; dados preexistentes preservados**. AUTO_INCREMENT consumido não é rebobinado. A senha temporária DPAPI de taro_migrate foi removida após sucesso; senhas/tokens não entraram em logs ou Git.

Relatório sanitizado da rodada aprovada: `%TEMP%\mesa333-real-57dc9c66-fe64-4b89-9c22-3ab9e5186920.json`. Logs/capturas auxiliares estão fora do Git. As capturas da Mesa em desktop e celular foram inspecionadas visualmente.

Depois dos ensaios isolados, o servidor principal foi iniciado para o acesso solicitado. O bootstrap e os workers aplicam as regras protegidas normais, inclusive recuperação/encerramento por ausência. A demonstração usa somente as contas sintéticas identificadas já existentes; a consulta usada no smoke foi finalizada pelo fluxo da aplicação. Uma consulta nova é preparada para o teste manual. Essas contas/consulta de demonstração ficam retidas para o desenvolvedor; não são parte das fixtures descartáveis do ensaio durável.

Limites: não houve carga, dispositivo físico ou outro navegador além do Edge emulado. A arte definitiva e suporte a formatos raster seguem pendentes. O teste financeiro de navegador apresentou o timeout intermitente descrito acima; sua causa não foi investigada nesta integração oracular.

## Como experimentar os sete métodos

Servidor local principal: **http://127.0.0.1:3000**. Rota **`/#/atendimento/ID`**, com ID atual no arquivo privado. Não iniciar outra instância na mesma porta.

```powershell
node scripts/preparar-mesa-persistente-demo.js
notepad "$env:LOCALAPPDATA\TaroMediunico\mesa-persistente-demo\acesso-local.txt"
```

O arquivo contém URL, horário, e-mail e senha do cliente e do tarólogo. As credenciais sintéticas anteriores são reaproveitadas, sem troca de senha. Não publicar esse arquivo.

1. Abrir a URL como cliente no navegador normal e como tarólogo em janela anônima/outro navegador. Recarregar para obter o frontend atualizado.
2. Ambos clicam em **Estou pronto**; tarólogo inicia no horário agendado. As regras e limites financeiros normais continuam ativos sobre os dados sintéticos.
3. Tarólogo escolhe **Tarot de Marselha** e Carta única, Linha de três ou Linha de cinco. Clicar em **Preparar tiragem → Embaralhar → Distribuir**, depois revelar individualmente. Cliente pode ampliar as reveladas.
4. **Encerrar tiragem** antes de mudar de método/sistema. Selecionar **Petit Lenormand** para experimentar seus quatro métodos na mesma consulta.
5. Atualizar/reconectar confirma recuperação; após finalizar a consulta, a mesma rota permite ler o histórico. Ausência/reconexão continuam sujeitas às tolerâncias existentes. Se a consulta já encerrou, repetir o preparador acima.

Para parar somente a instância iniciada pelo helper, usando sua identificação de processo:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Servidor-Mesa-Dev.ps1 -Acao parar
```

## Arquivos criados ou modificados

- `src/services/mesa-astral/tarot-marselha.js` (novo catálogo).
- `src/services/mesa-astral/biblioteca.js`, `catalogos.js`, `persistencia.js`, `outbox.js`, `servico-persistente.js` (registro, edição, validação/projeção e opções dos sistemas).
- `public/js/celestial/mesa-astral.mjs`, `public/css/mesa-astral.css` (interface e escala).
- `public/img/mesa-astral/tarot-marselha/temporaria-v1/*.svg` (**79 arquivos novos**, enumerados no documento de artes).
- `scripts/gerar-marselha-temporario.js` (novo gerador tipográfico com proteção contra sobrescrita).
- `scripts/Mesa-Persistente-Demo-Acesso.ps1`, `scripts/Testar-Mesa-Metodos-Duravel.ps1` (instruções privadas e identificação da etapa).
- `tests/mesa-astral-marselha.test.js` (novo), `tests/mesa-astral-metodos.test.js`, `tests/browser/mesa-astral.cjs`.
- `tests/mysql-real/mesa-dev-recuperar.cjs` (novo), `mesa-metodos-duravel.cjs`, `mesa-dev-browser.cjs`.
- `docs/tarot-marselha-artes.md` e este relatório.
