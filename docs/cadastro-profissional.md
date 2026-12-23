# Cadastro profissional e revisão manual

**Somente para simulação local com dados fictícios.** Não use nomes, e-mails, imagens ou documentos reais. O código local de teste não comprova a posse de uma caixa de e-mail real. Os textos são modelos de desenvolvimento e precisam de revisão antes de qualquer contratação.

## Como experimentar

1. Inicie com `taro abrir`. No [cadastro profissional](http://127.0.0.1:3000/#/cadastro/tarologo), use um nome profissional inventado, um celular fictício com DDD e um endereço como `ensaio@example.test`. A verificação abre automaticamente. Se já for cliente, entre e escolha **Quero ser tarólogo** no seu painel.
2. Se já houver um rascunho, use **Continuar cadastro profissional**. A primeira etapa incompleta abre com os dados salvos. Em **Perfil profissional**, preencha nome público, especialidades, apresentação, experiência, baralhos e nome civil fictício privado. Em **Preços**, informe a tarifa por minuto e o valor de referência. A tarifa deve ser positiva para agendamento. Os campos aceitam vírgula ou ponto. O valor de referência pode ser zero e não afeta o cálculo por duração. Use **Salvar rascunho** antes de sair ou **Salvar e continuar** para avançar.
3. Leia os textos e solicite a verificação de e-mail se o endereço ainda não foi confirmado. A caixa local fica em `~/.local/share/taro-mediunico/private/correio-teste/`. Na instalação atual ela também está em `ambiente/private/correio-teste/` ao lado da pasta de código. Abra o arquivo cujo nome aparece na tela. A terceira linha contém o código. Não compartilhe a pasta.
4. Digite o nome completo salvo. Marque separadamente o aceite dos termos e a ciência do aviso. Solicite um segundo código e confirme. O comprovante permite consultar e baixar o registro e os dois textos originais. Mudar o nome privado durante uma edição exige nova assinatura e remove os anexos de identidade anteriores.
5. Baixe as amostras das respectivas seções. Selecione um PNG por item, anexe e clique em **Revisar candidatura**. Confira o resumo e corrija as pendências. Somente **Enviar para análise** encaminha a candidatura. A foto é opcional e será pública após aprovação. As imagens de documento e selfie são privadas.
6. Em outro navegador ou janela privada, entre como administrador autorizado. Em **Revisão profissional**, escolha o envio, abra os arquivos e decida. A aprovação exige a leitura de todas as imagens pelo mesmo revisor naquela revisão. Para pedir correção, selecione o primeiro item, use **Adicionar outro item** quando necessário e escreva o motivo comum. Não transcreva dados pessoais na mensagem.
7. No painel do candidato, clique em **Atualizar situação**. A comunicação de correção ou recusa fica no painel. Em uma correção de imagem, use a outra amostra. Confira as pendências e escolha **Reenviar para análise**. O histórico de orientações continua no painel. Uma recusa encerra a candidatura nessa versão.

## Ativação e migração

O fluxo exige o Prisma 6.19.3, a configuração local MySQL do projeto, `NODE_ENV=development`, host de loopback e `CADASTRO_SINTETICO=true`. Em `CADASTRO_REVISORES`, liste os IDs de administradores ativos autorizados, separados por vírgula. Sem lista, nenhum revisor tem acesso. A opção vem desligada em `.env.example`. O modo em memória não aceita primeiras aprovações.

A migração `20261216000000_cadastro_profissional` cria quatro tabelas. A carga inicial lê o perfil existente, sem atualizar `Usuario`, `PerfilTarologo`, consultas, mensagens, atendimento ou carteira. A quinta migração, `20261221000000_acesso_conta`, acrescenta `AcessoConta` com chave no ID do usuário, preserva o login de contas sem celular e aproveita somente verificações documentais datadas para o mesmo e-mail. A sexta migração, `20261221220000_historico_candidatura`, cria `EnvioProfissional` e `OrientacaoProfissional`. A verificação do banco cobre 23 modelos e seis migrações. Em outra instalação, faça backup antes da implantação. Use as duas URLs temporárias da conta de migração com os comandos do projeto `db:validate`, `db:generate` e `db:deploy`. Não salve credenciais de migração no ambiente da API.

### Contas existentes e proposta de regularização

Os aprovados antes da migração são marcados como legado. Continuam em operação, sem inventar comprovação e sem mudar os agendamentos e históricos. Os demais não recebem aprovação automática. Perfis bloqueados continuam bloqueados. Desbloquear uma conta nunca concede a primeira aprovação. Uma suspensão de perfil já aprovado pode ser revertida sem nova assinatura se nenhum dado de verificação foi substituído.

**Proposta para decisão futura.** Convocar os profissionais antigos por etapas, comunicar os requisitos, oferecer atendimento para dúvidas e definir prazo e recurso. Após o prazo, avaliar restringir apenas novos agendamentos pendentes de regularização. Preservar integralmente atendimentos já marcados, histórico e acesso à carteira. Não há bloqueio automático ou data de corte nesta entrega. O ambiente sintético não recebe documentos reais de contas antigas.

### Revisões, correções e registros legados

O contador do cadastro muda a cada gravação do rascunho, envio ou decisão. Cada envio guarda o número do contador após a transição para ENVIADO. A numeração das submissões pode ter intervalos. Somente esse número autoriza a leitura de imagens e a decisão enquanto a submissão está em análise. Uma janela desatualizada recebe conflito e deve reabrir a ficha.

O revisor vê o envio anterior durante uma correção. **Histórico da candidatura** mostra os itens, a justificativa, a data, a revisão de reenvio e a decisão posterior. **Consultar revisão** abre o resumo histórico. Só a versão atual em análise tem controles de decisão. O titular vê as orientações sem os IDs dos revisores.

A comparação usa centavos, texto em Unicode NFC com espaços normalizados, conjuntos de especialidades e baralhos e hashes das imagens. Os campos de seleção permanecem no formato textual aceito pela API. A validação é refeita no reenvio, independentemente do marcador antigo `corrigido`. Os dados comerciais atuais podem mudar no catálogo depois da aprovação.

Um registro antigo já decidido sem cópia da ficha aparece como legado. Não se inferem preços anteriores. Um envio anterior ainda em análise pode ser consultado na revisão bloqueada para edição. Na primeira decisão nova, a transação preserva o conteúdo analisado sem atribuir uma data de envio desconhecida. Uma correção já aberta antes da migração e sem versão de origem requer conferência manual. O sistema aceita o reenvio e identifica a falta da comparação original. Um motivo já perdido não pode ser recuperado.

## Uma conta em duas áreas

O cadastro público com e-mail em uso oferece login e não altera a conta. No MySQL, o cliente mantém `Usuario.tipo=CLIENTE`, o ID e a carteira. A candidatura autenticada cria `PerfilTarologo` e `CadastroProfissional` na mesma transação, com o ID do usuário como chave de ambos. A criação bloqueia a linha da conta e repetições retomam os dados. O catálogo e a autoria profissional usam o nome profissional. O vínculo de perfis continua independente do telefone.

A entrada geral usa o tipo original da conta. Também é possível escolher [cliente](http://127.0.0.1:3000/#/entrar/cliente) ou [tarólogo](http://127.0.0.1:3000/#/entrar/tarologo) e alternar pelos painéis. O token representa uma área por aba. A troca conserva a expiração original e cada operação consulta as permissões atuais. Uma candidatura pendente, em correção ou recusada não libera atendimento. O bloqueio do perfil profissional deixa a área pessoal disponível. Desativar a conta bloqueia ambas. Durante a análise o e-mail fica fixo para preservar o vínculo da assinatura.

A carteira pertence ao cliente. Na consulta, a área e o ID precisam corresponder ao participante. Agendar consigo ou ocupar horários sobrepostos em áreas distintas é proibido. Em memória, os dados antigos de demonstração repetem números em listas distintas. Um vínculo explícito com o cliente distingue essas contas. O simulador documental e a primeira aprovação exigem MySQL local.

## Contatos e senhas

Em **Minha conta · Contatos e senha**, confirme cada canal separadamente com a senha atual e um código. O celular informado no cadastro fica privado e pendente até essa confirmação. O número confirmado é único, no formato brasileiro com +55 e DDD. Durante uma troca, o contato anterior permanece válido até a confirmação do novo destino. Uma troca de e-mail exige novo login e invalida a assinatura vigente de um rascunho ou correção. O comprovante antigo é preservado conforme a retenção.

Em **Esqueci minha senha**, escolha e-mail ou SMS e use um contato já confirmado. A mensagem pública é a mesma para contatos inexistentes, inativos ou sem verificação. Sem acesso a um contato confirmado, não há recuperação automática. Quem ainda consegue entrar pode confirmar um contato no painel. O código vale dez minutos e aceita cinco tentativas. Aguarde um minuto entre envios, com limite de três por conta, canal e finalidade em quinze minutos. Após a validação, defina a senha em até cinco minutos no mesmo navegador. A alteração autenticada e a redefinição invalidam desafios e sessões das duas áreas, inclusive no Socket.IO.

A entrega de desenvolvimento usa a terceira linha do arquivo mais recente em `~/.local/share/taro-mediunico/private/correio-teste/` ou `~/.local/share/taro-mediunico/private/sms-teste/`. O destino vem mascarado. Em produção, implemente os transportes reais pela função `entregar` de `src/routes/acesso.routes.js`, configure HTTPS, limite distribuído de requisições e revogação entre instâncias. Não publique as caixas de teste ou o banco local.

## Contrato HTTP

As rotas privadas recebem o token Bearer existente. A identidade do candidato vem da sessão. Os conteúdos de documentos nunca são devolvidos no JSON de perfil ou de listagem.

| Operação | Finalidade |
| --- | --- |
| `POST /auth/login` | E-mail, senha e campo opcional `perfil` com `CLIENTE` ou `TAROLOGO`. A entrada geral atende também administradores |
| `GET /auth/canais` | Informa se a entrega está em simulação local |
| `GET /auth/contatos` | Verificações e últimos quatro dígitos do celular da conta autenticada |
| `POST /auth/contatos` | Reautentica com senhaAtual e solicita confirmação de canal e destino |
| `POST /auth/contatos/confirmar` | Confirma canal e codigo pela sessão |
| `POST /auth/senha` | Exige senhaAtual, novaSenha e confirmacao |
| `POST /auth/recuperar` | Recebe canal (email ou sms) e destino previamente verificado |
| `POST /auth/recuperar/validar` | Confere canal, destino e codigo e emite cookie HttpOnly de uso único |
| `POST /auth/recuperar/redefinir` | Exige o cookie, canal, destino, novaSenha e confirmacao |
| `GET /auth/sessao` | Área ativa, vínculo e situação da candidatura da própria conta |
| `POST /auth/candidatura` | Sessão de cliente e corpo vazio. Abre ou retoma a candidatura e devolve sessão profissional |
| `POST /auth/area` | Recebe `perfil` e devolve sessão para uma área já autorizada |
| `GET /cadastro/textos` | Modelos vigentes, versões e SHA-256 |
| `GET /cadastro/meu` | Estado, revisão, correção, textos e comprovantes da própria conta |
| `PUT /cadastro/meu` | Rascunho com revisão, nomeCompleto, nomeProfissional, apresentacao, experiencia, especialidade, baralhos, valorMinuto e valorConsulta. A API recebe preços numéricos em reais e persiste centavos |
| `POST /cadastro/meu/codigo` | Desafio de finalidade email ou assinar. Assinar inclui nomeCompleto, aceite, ciencia e versao |
| `POST /cadastro/meu/confirmar` | Dados da solicitação mais id e codigo |
| `GET /cadastro/meu/amostra/{tipo}/{variante}` | PNG fictício de documento, selfie ou foto, variante 1 ou 2 |
| `PUT /cadastro/meu/arquivos/{tipo}?revisao=N` | Corpo binário image/png, limite de 512 KiB, apenas amostras íntegras do tipo selecionado |
| `POST /cadastro/meu/enviar` | Submissão ou reenvio com revisao |
| `GET /cadastro/revisoes?estado=ENVIADO&pagina=1` | Fila filtrada e paginada |
| `GET /cadastro/revisoes/{id}` | Última ficha enviada e histórico. Use `?revisao=N` para consultar um envio específico. Rascunhos não têm ficha aberta para consulta |
| `GET /cadastro/revisoes/{id}/arquivos/{tipo}?revisao=N` | Abertura auditada de uma imagem durante análise |
| `POST /cadastro/revisoes/{id}/decisao` | revisao e estado APROVADO, CORRECAO ou RECUSADO. Motivo obrigatório nos dois últimos, um ou mais itens em correção pelo campo `itens` (lista) ou `item` (compatibilidade) |
| `PATCH /admin/tarologos/{id}/status` | A primeira aprovação exige revisao e passa pela mesma decisão transacional |
| `GET /tarologos/{id}/foto` | Somente foto pública do perfil ativo e aprovado |

Os códigos têm seis dígitos, validade de dez minutos, cinco tentativas e intervalo de um minuto entre solicitações para o mesmo desafio pendente. O banco recebe um HMAC, vinculado ao identificador do desafio. A transação confere conta, e-mail, finalidade, revisão, versões e nome. O texto é versionado pelo conteúdo. Mudança em qualquer texto invalida a confirmação pendente e o comprovante anterior conserva o conteúdo assinado.

## Retenção de teste

Valores fictícios em dias. Cada célula é configurável pelas seis variáveis `CADASTRO_*_DIAS` do `.env.example`. Reinicie a API após alterar a configuração. A mudança dos prazos modifica o aviso apresentado ao candidato.

| Situação | Identidade | Comprovante |
| --- | ---: | ---: |
| Aprovado | 7 | 90 |
| Recusado | 7 | 30 |
| Abandonado | 30 | 60 |

O relógio inicia na decisão ou na última atividade em rascunho ou correção. Uma análise em andamento não é abandono. Uma conta desativada com envio pendente entra na limpeza de abandonados. A rotina roda na inicialização e a cada hora com o fluxo habilitado. Não depende de login do candidato.

Os anexos ficam em colunas binárias do MySQL, fora do servidor de arquivos. Cada substituição sobrescreve o conteúdo do item atual na mesma transação. Chaves estrangeiras impedem arquivos sem cadastro. No vencimento, o sistema remove o conteúdo, hashes, nome privado e dados de verificação da ficha. O comprovante, com nome e textos, tem prazo independente. O expurgo zera seu conteúdo e mantém o identificador técnico e a data. A foto pública continua disponível para contas ativas aprovadas. A ficha de cada envio referencia as imagens pelo tipo e hash, sem repetir os bytes. A substituição descarta os bytes antigos. Uma revisão antiga nunca abre a imagem atual. Após o reenvio, a ficha indica a indisponibilidade de imagens substituídas. O prazo de identidade também elimina as referências privadas, oculta o nome civil na ficha e apaga as justificativas. Um abandono remove o conteúdo profissional das revisões abandonadas. Preservam-se IDs, tipos de item, ação, revisão, instante e versões dos textos. A rotina não apaga contas, logs técnicos, eventos, backups ou o histórico de consultas.

## Pendências para produção

- Definir o controlador, canal de privacidade, atendimento aos titulares, bases legais por finalidade, prestadores, compartilhamentos e responsabilidades.
- Revisar os textos e definir os requisitos de comprovação da assinatura. Validar a identificação dos revisores, sua concessão e revogação de acesso.
- Definir prazos e regras de descarte para dados de perfil, documentos, comprovantes, auditoria, fila sem decisão, contas inativas e cópias de segurança. Prever reaplicação de exclusões após restauração. O expurgo lógico não remove dados de backups anteriores.
- Integrar envio transacional real, verificar entregas e proteger reenvios. Substituir os modelos sintéticos por um processo aprovado de validação de arquivos reais, com inspeção, limites, saneamento de metadados e proteção de armazenamento e backups.
- Revisar credenciais, segregação de acesso ao banco, monitoração e execução periódica do expurgo. Não expor o servidor de desenvolvimento.

## Validação reproduzível

- `taro testar` executa os testes em memória compatíveis com Ubuntu. O teste isolado de DPAPI e ACL depende de Windows.
- `npm run test:cadastro` inicia um servidor MySQL temporário por socket local, sem TCP. Aplica as três migrações anteriores, inclui consulta e mensagem sintéticas, aplica da quarta à sexta e verifica API, concorrência e retenção.
- `npm run test:cadastro:historico` testa duas correções, conflitos, integridade dos envios, conta compartilhada, retenção, legado e leitura após reiniciar processos de teste.
- `node tests/mysql-real/cadastro.cjs --acesso` confere validade, limites, consumo concorrente e revogação de sessões. Com `--acesso-ui`, usa Chrome e caixas privadas temporárias. Com `--retomada`, compara o login e os dois caminhos da candidatura.
- `node tests/mysql-real/cadastro.cjs --cliente-ui` percorre a candidatura pelo painel do cliente em tela móvel, incluindo assinatura, análise, correção, reenvio e aprovação.
- `npm run test:cadastro:ui` repete o cenário e usa Chrome em duas sessões isoladas. O teste injeta o correio simulado, sem gravar segredos na pasta real. Configure `MYSQL_HOME` e `CHROME_BIN` se os executáveis estiverem fora dos caminhos locais. Os códigos são manipulados somente em memória no teste.
