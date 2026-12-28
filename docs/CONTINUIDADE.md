# Continuidade do Tarô Mediúnico

**Desenvolvimento contínuo** · feature/desenvolvimento-continuo · [Ciclo 12](CICLO-12.md) validado. A seguir — revisão manual. [Base confirmada](https://github.com/Guih9087/taro-mediunico-api/commit/888c52ed8e7478e6898c7aa475fa6619aa8c28a0)


## Retomar em uma nova instância ou no Ubuntu

A origem oficial é Guih9087/taro-mediunico-api. A branch contínua deriva de [82aa799](https://github.com/Guih9087/taro-mediunico-api/commit/82aa7995ce758b186156be7fd89742a20ccf7a16). Consulte o [roadmap](ROADMAP.md) e a [validação](TESTES.md). Em Cloud use /workspace/taro-mediunico-api e o PATH do [guia](AMBIENTE-CLOUD.md).

```bash
git status --short --branch
git remote get-url origin
ramo=feature/desenvolvimento-continuo
git ls-remote origin "refs/heads/$ramo"
git fetch origin "refs/heads/$ramo:refs/remotes/origin/$ramo"
```

Com a árvore limpa e a origem confirmada, selecione o ramo já existente ou acompanhe a referência remota. Compare os hashes. Havendo divergência, preserve os commits de ambos os lados para revisão.

```bash
if git show-ref --verify --quiet "refs/heads/$ramo"; then
    git switch "$ramo" && git pull --ff-only origin "$ramo"
else
    git switch --track "origin/$ramo"
fi
git rev-parse HEAD "origin/$ramo"
```

Execute a instalação, geração do Prisma e regressão do guia com bancos descartáveis. Não fixe um commit anterior no script. Ficam para revisão humana a retenção de segurança, o navegador habitual, o toque em aparelho físico e DPAPI/ACL no Windows. Integração e produção requerem decisões separadas.

## Commits anteriores conferidos no GitHub

- Ciclo 01 · [a8aa3d2](https://github.com/Guih9087/taro-mediunico-api/commit/a8aa3d220063ae6b535cae94f0165b7ad478703d)
- Ciclo 02 · [56afdde](https://github.com/Guih9087/taro-mediunico-api/commit/56afdde82ccc8ce6595ac7573527716f04124581)
- Ciclo 03 · [a95311a](https://github.com/Guih9087/taro-mediunico-api/commit/a95311a1195087f5465c435f416c682eb45b7eaf)
- Ciclo 04 · [8f22e62](https://github.com/Guih9087/taro-mediunico-api/commit/8f22e62d067f17805a455033aa04a08d12c254cf)
- Ciclo 05 · [22a34d0](https://github.com/Guih9087/taro-mediunico-api/commit/22a34d0b4c8097e956fd749bbe1dd98aac598c6e)
- Ciclo 06 · [25f981b](https://github.com/Guih9087/taro-mediunico-api/commit/25f981b9830c00717ee803ceb70a451c0a2b6c1f)
- Ciclo 07 · [dad9fe9](https://github.com/Guih9087/taro-mediunico-api/commit/dad9fe97a3c1912c59ee59bb493638073e6abffa)
- Ciclo 08 · [02124c7](https://github.com/Guih9087/taro-mediunico-api/commit/02124c7910a2393f9b54df4f4707a4ac80b5aec2)
- Ciclo 09 · [4956f0c](https://github.com/Guih9087/taro-mediunico-api/commit/4956f0c23f56135e182a0a47aaa40f69f9d5e80d)
- Ciclo 10 · [d33e22b](https://github.com/Guih9087/taro-mediunico-api/commit/d33e22bbafd20948b26385ebe5802c4fd0b4000f)
- Ciclo 11 · [888c52e](https://github.com/Guih9087/taro-mediunico-api/commit/888c52ed8e7478e6898c7aa475fa6619aa8c28a0)

## Histórico anterior à branch contínua

Registro histórico — AGUARDANDO REVISÃO MANUAL — [Ciclo de segurança](CICLO-01-SEGURANCA.md) em `feature/ciclo-01-seguranca`. Implementação publicada em `c51e6b0`. Consultar a ponta remota antes de retomar. [Resultados](TESTES.md) com 489 testes Linux aprovados. As seções abaixo são registros históricos.

**Preparação para desenvolvimento em nuvem · 23/12/2026** · Branch `integracao/publicacao-taromediunico` · [PR #1](https://github.com/Guih9087/taro-mediunico-api/pull/1)

## Central administrativa de usuários · 22/12/2026

A Central parte de `7e33105` e dispensa migração adicional. Em clone isolado no Ubuntu, passaram 484 testes e as verificações da Central com API e navegador. O [guia de ambiente](AMBIENTE-CLOUD.md) descreve a reprodução. A configuração do Codex Cloud continua pendente.

Se o frontend apontar uma API MySQL sem os dados da ficha, confira a versão do processo em execução. No Ubuntu local, `taro abrir` pode manter o processo anterior. Após garantir que não há atendimento ativo, reinicie o serviço com `systemctl --user restart taro-api.service` e recarregue o painel.

A aprovação manual informada pelo desenvolvedor ocorreu depois do registro de retomada abaixo. A situação descrita em 21/12 é histórica. Preserve a conta e a aprovação existentes e use dados fictícios para testar.

- Nos cartões MySQL, o botão **Ver ficha completa**, a foto e a área de identificação abrem um diálogo. Bloquear e desbloquear continuam independentes. Em **Pedir correção**, cada seleção pode ser removida antes de registrar a decisão. O motivo é comum a todos os itens.
- A ficha usa `/admin/usuarios/:id` e carrega resumo, dados e depois cada seção solicitada. Apenas administradores autenticados podem abrir uma ficha. Candidaturas e documentos exigem a habilitação de revisor. Cada consulta de contato, nome civil, arquivo ou comprovante exige uma finalidade. Os eventos `FICHA_*` não contam para aprovar na fila.
- O log estruturado `ADMIN_FICHA` registra escopo e resultado sem conteúdo pessoal. Bloqueios permanecem no log `ADMIN_USUARIO_STATUS`. O extrato usa movimentos reais do banco selecionado, com créditos de demonstração identificados, e distingue débito, liquidação e estorno.
- Execute `npm run test:central` com `MYSQL_HOME` apontando para a distribuição local de testes e Chrome disponível. O executor cria um MySQL descartável sem rede e usa contas sintéticas. A opção `-- --api` dispensa o navegador. Para salvar capturas, indique uma pasta local fora do repositório em `CAPTURAS_CENTRAL`.
- Mantenha a aprovação visual antes da publicação em produção. As próximas decisões incluem persistência e retenção da auditoria por conta, histórico de segurança, experiência móvel em aparelho físico, Mercado Pago, comissões, saques e repasses. A ficha não cria registros para preencher lacunas históricas.

## Ponto de partida da etapa anterior

As cinco falhas da auditoria da candidatura foram corrigidas e têm cobertura permanente. A análise usa uma cópia dos dados de cada envio. O catálogo acompanha os preços e as especialidades atuais. O revisor pode consultar as revisões anteriores, os motivos e as versões assinadas. A simulação continua restrita ao desenvolvimento local. Consulte também o [guia de cadastro e retenção](cadastro-profissional.md).

A etapa inclui o trabalho anterior que ainda estava fora do Git. Foram integrados cadastro profissional, documentos sintéticos, termos, revisão administrativa, conta compartilhada, troca de área, gestão de contatos e senha, recuperação simulada e ajustes móveis do formulário. As regras de cobrança e a identidade visual foram preservadas.

## Roteiro histórico de retomada anterior à aprovação manual

1. Na instalação Ubuntu já migrada, confira `git status -sb` e `taro status`. Se os serviços estiverem desligados, use `taro abrir`. Uma API iniciada antes desta etapa precisa carregar o código novo antes de qualquer análise. Reabra a página para carregar os módulos atuais.
2. Em 21/12, a candidatura reservada para conferência estava em **ENVIADO, revisão 9, perfil PENDENTE**. Consultas somente leitura antes e depois da migração confirmaram aquela situação. O envio era anterior ao versionamento. Não altere o cadastro para simular uma correção. A leitura administrativa de anexos gera eventos.
3. Faça a jornada completa com outras contas fictícias em banco descartável. Peça dois ajustes, altere e desfaça um deles, saia e retorne. Confira a ficha, a busca e a fila em outra sessão. Somente **Reenviar para análise** deve mostrar as alterações. Reabra a revisão anterior pelo histórico e confirme que não possui decisão nem acesso a imagens novas.
4. Após a aprovação, altere tarifa, referência e especialidades. Confira a ficha congelada, o catálogo, o saldo e as consultas da área pessoal. Repita a leitura de parágrafos e textos extensos no celular físico quando disponível.
5. Em outra máquina, obtenha a branch de integração, instale as dependências com `npm ci` e configure o ambiente privado separadamente. A instalação validada usa Node 24, MySQL 8.4.13 e Prisma 6.19.3. Valide e gere o cliente com `npm run db:validate:offline` e `npm run db:generate:offline`. Verifique o destino, faça backup e aplique apenas as migrações pendentes com `npm run db:deploy` no contexto de migração. Confira `npm run db:check` com a configuração da API. O atalho `taro`, os serviços, credenciais e o banco local não acompanham o Git. Restaurar a mesma candidatura exige uma transferência privada do backup e a sexta migração se a cópia for anterior a ela.

## Decisões de implementação

| Componente | Responsabilidade |
| --- | --- |
| `public/js/celestial/cadastro.mjs` | O formulário usa `GET/PUT /cadastro/meu` e transmite a revisão que leu. O protocolo usa `POST /cadastro/meu/enviar`. O revisor pode selecionar vários itens e consultar o histórico. |
| `src/routes/cadastro.routes.js` | A fila oculta conteúdo em edição. `GET /cadastro/revisoes/{id}?revisao=N` abre uma ficha específica. Os anexos exigem revisor designado, envio atual em análise, revisão e hash correspondentes. |
| `src/services/cadastro/fluxo.js` | `enviar` valida pendências e grava a versão na mesma transação. `decidir` confere estado, perfil e versão, exige leituras do próprio revisor para aprovar e registra a decisão. A rota administrativa antiga usa a mesma validação na primeira aprovação. |
| `src/services/cadastro/historico.js` | `versao` seleciona o conteúdo entregue. `pendentes` e `mudou` comparam o estado final com a origem. `ficha` projeta a revisão. `historico` liga decisões, orientações, reenvios e resultados pela candidatura e pela sequência das revisões. |
| `src/services/cadastro/retencao.js` | `expurgar` elimina hashes privados, motivos, dados de identidade e comprovantes nos prazos aplicáveis. O abandono remove o conteúdo profissional histórico. |
| `src/services/admin-usuarios.service.js` e `src/controllers/mysql/admin.controller.js` | A busca e as respostas de gestão geral não revelam os campos profissionais do rascunho. |
| `public/js/celestial/catalogo.mjs`, `agendamento.mjs` e `public/css/paineis.css` | Cartão e detalhes usam nós de texto e a classe `.bio` de `celestial.css`, com quebras preservadas e palavras longas ajustadas. O painel acomoda o histórico na tela pequena. |

A chave da versão é o par `usuarioId, revisao`. O contador também avança em edições e decisões, por isso podem existir intervalos. Transações serializáveis, conferência de revisão e chave composta protegem contra cliques repetidos e decisões antigas. O servidor recalcula as pendências no resumo e no reenvio. Dinheiro é comparado em centavos, textos com normalização Unicode e espaços, listas sem depender da ordem e imagens pelo conteúdo.

## Prisma, compatibilidade e descarte

A migração `20261221220000_historico_candidatura` acrescentou duas tabelas sem alterar linhas anteriores. `EnvioProfissional` guarda o perfil enviado, data, identificador da assinatura, versões dos textos e referências dos arquivos. `OrientacaoProfissional` liga itens e motivo a `EventoProfissional`, que já registra o autor, instante, ação e revisão. O titular recebe orientações sem a identidade do administrador. Não há cópia de PNG, código ou comprovante nos eventos.

O nome civil da ficha vem do comprovante referenciado enquanto admitido pela retenção. A substituição sobrescreve os bytes do arquivo ativo. A ficha anterior identifica o item substituído como indisponível após o reenvio e não abre os bytes novos. O descarte do comprovante mantém a referência técnica, data e versões, sem reconstruir o texto aceito a partir do texto vigente. O histórico é protegido pelo fluxo da aplicação e permanece sujeito à retenção.

Aprovações antigas sem versão não ganham evidências retroativas. O envio legado ainda em análise só é registrado ao decidir, com a data de envio original desconhecida. Uma correção já aberta antes da migração sem base de comparação precisa de conferência manual. Motivos e arquivos já descartados não são recuperáveis.

Em 21/12 a migração passou primeiro no MySQL isolado. Antes da implantação local foi gerada e conferida uma cópia SQL privada compactada com checksum. As 21 tabelas de aplicação preexistentes permaneceram idênticas por resumo de conteúdo, com dois profissionais aprovados e um pendente. As duas tabelas novas ficaram vazias. A validação encontrou 23 tabelas de aplicação, seis migrações, 198 colunas, 66 índices, 35 chaves estrangeiras e 36 restrições CHECK ativas. Também passaram as verificações de permissões, cliente e estrutura do atendimento. Em 22/12 os serviços estavam desligados. A retomada utilizou apenas bancos descartáveis para os testes.

## Evidências de regressão

| Nº | Verificação | Resultado |
| --- | --- | --- |
| 01 | Tarifa aprovada de R$ 2,75, catálogo a R$ 5,00 e referência de R$ 55,00 para R$ 100,00 | Passou. A ficha manteve os dois valores originais. |
| 02 | Especialidade após aprovação | Passou. A alteração ficou no perfil comercial. |
| 03 | Baralhos | Passou. Revisões diferentes mantiveram seleções próprias. A API recusou edição comercial desse campo. |
| 04 | Rascunho de correção | Passou. Ficha, fila, busca, imagens e foto não revelaram a edição. |
| 05 | Reenvio | Passou. A nova revisão apareceu somente após protocolo. |
| 06 | Alterar e reverter | Passou. A experiência voltou a cinco anos e ficou pendente. |
| 07 | Correção válida | Passou. O reenvio foi aceito. |
| 08 | Sete itens, equivalências e arquivo restaurado | Passou. A falta de um item ainda bloqueou o envio. |
| 09 | Dois ciclos de correção | Passou. Itens, datas, motivos, responsáveis e resultados preservados até os prazos aplicáveis. |
| 10 | Vínculo da aprovação | Passou. A decisão aponta para a revisão examinada. |
| 11 | Concorrência e decisão antiga | Passou. Dois pedidos simultâneos resultaram em 200 e 409. |
| 12 | Documento e foto substituídos | Passou. As referências ficaram separadas e a revisão antiga não abriu o conteúdo novo. |
| 13 | Novas versões dos textos e expurgo | Passou. Referência, data e versões históricas preservadas e indisponibilidade indicada. |
| 14 | Documentos privados | Passou. Sem sessão, titular, outro cliente e administrador não designado tiveram acesso negado. |
| 15 | Parágrafos, acentos, texto literal e linhas extensas | Passou no cartão e nos detalhes em 375 e 1280 px. |
| 16 | Legado aprovado e enviado | Passou. Sem reconstrução da aprovação, leitura sem escrita e recusa após correção. |
| 17 | Conta de cliente | Passou. Identidade, saldo e consultas preservados. |
| 18 | Persistência | Passou. Duas novas instâncias HTTP com Prisma em processos distintos leram a mesma ficha no banco isolado. |

### Execuções concluídas

- `npm test` em memória em 21 e 22/12 concluiu 481 testes, com 480 aprovações, uma falha e nenhum teste pulado ou cancelado. O teste de DPAPI e ACL em `tests/mesa-astral-mysql-guardiao.test.js:44` requer `powershell.exe` no Windows. A falha foi reproduzida antes das alterações. A primeira rodada após a migração também detectou o hash antigo no verificador do schema. A referência foi atualizada após a revisão e a verificação voltou a passar.
- `node --test --test-skip-pattern='^Helpers locais: DPAPI e ACL' tests/*.test.js` com o ambiente em memória passou em 480 de 480 nas duas datas. Os totais das suítes se sobrepõem. Os seis novos testes de `tests/historico-candidatura.test.js` fazem parte desses totais. Passaram também `npm run check`, a validação e a geração offline do Prisma.
- MySQL isolado, com rede do banco desativada e socket exclusivo por execução. Passaram `npm run test:cadastro`, `npm run test:cadastro:historico`, `npm run test:cadastro:ui` e as opções `--cliente-ui`, `--retomada`, `--acesso` e `--acesso-ui` de `node tests/mysql-real/cadastro.cjs`. As sete modalidades cobrem cadastro, administração, autorização, recuperação, carteira, agendamento, atendimento, Socket.IO e Mesa persistente. Em 22/12 foram repetidos histórico, cadastro direto no navegador, jornada do cliente e retomada.
- Chrome 159 com Playwright Core 1.66 validou a experiência desktop e o toque emulado em 375 × 812. O teste permanente de tela está em `tests/browser/cadastro.cjs`. A Mesa Astral e o atendimento protegido também passaram no Edge 159 em 21/12, com 13 e 5 grupos, respectivamente. Para os dois executores antigos, um atalho temporário resolveu o caminho do Edge no Linux.
- As execuções de integração são independentes da contagem de testes do Node. As 20 verificações temporárias da auditoria antiga não eram um script permanente e não foram contabilizadas. As regressões de API estão em `tests/mysql-real/historico.cjs`. Nenhuma falha nova permanece nas execuções finais. Não houve teste em aparelho físico, entrega real de códigos ou uso da sessão da candidatura reservada.

## Pendências futuras

- Adicionar campo numérico de anos de experiência, idiomas de atendimento e métodos de tiragem por profissional.
- Testar no celular físico, incluindo câmera, teclado, navegação e acessibilidade.
- Planejar espaços para patrocinadores.
- Especificar integração com Mercado Pago, comissão da plataforma, saldo líquido do profissional e solicitação de saque Pix.
- Integrar provedores reais de e-mail e SMS.
- Concluir a revisão de privacidade e retenção, incluindo cópias de segurança e permissões de revisão.
- Executar o teste de DPAPI e ACL em Windows.

Nenhuma dessas funcionalidades futuras foi implementada nesta etapa.
