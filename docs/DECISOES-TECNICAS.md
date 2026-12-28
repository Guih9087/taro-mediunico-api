# Decisões técnicas

## Segurança
Usar o ID da conta como chave comum entre áreas. Preservar versaoSessao e verificar a sessão individual em paralelo à autorização de perfil. Restringir o histórico a códigos estruturados, sem texto livre, IP, token ou dados pessoais. Registrar somente a partir da implantação.

## Eventos e autenticação
A migração 20261223000000_seguranca cria SessaoConta e EventoSeguranca com FK restritiva. Não há preenchimento retroativo. JWT anterior sem sid exige login. A troca de área mantém sid e prazo de oito horas. A consulta de conta inclui apenas a sessão assinada. A atividade avança no máximo uma vez a cada cinco minutos. Estado deriva de encerradaEm, motivo e expiraEm. O bloqueio temporário suspende o uso conforme o perfil e desconecta sockets. A reativação preserva o contrato anterior de tokens ainda válidos. Revogação explícita é definitiva. Senha e e-mail invalidam todas as sessões dentro da transação.

O serviço seguranca-conta recebe códigos internos. Nenhuma URL, corpo livre, endereço de rede ou agente bruto é gravado. Eventos de ficha acompanham a leitura transacional, decisões usam a revisão de EventoProfissional como referência a EnvioProfissional e OrientacaoProfissional. O console continua registrando o desfecho do transporte. Negativas autenticadas são registradas na conta solicitante após a resposta, em melhor esforço. Falhas sem conta identificada ficam fora do histórico. Limite em processo de 20 negativas por conta e tipo por minuto, também aplicado a solicitações de recuperação. A demonstração mantém até 500 eventos por objeto de conta.

## Consultas e comandos
GET /auth/seguranca e GET /admin/usuarios/:id/sessoes usam o mesmo painel. A primeira rota resolve o titular pelo JWT e omite ações e justificativas administrativas. A segunda exige ADMIN ativo no MySQL e exclui alvos administradores. POST no sufixo /revogar recebe alvo UUID ou outras (titular) ou todas (admin). Admin também precisa confirmar e escolher uma justificativa permitida. POST /auth/seguranca/sair registra logout. Atualização condicional em transação serializável antes da desconexão local. Desconexão em múltiplos servidores exigirá coordenação externa.

Filtros categoria, gravidade, resultado, dias (1, 7, 30 ou 90) e antes (ID exclusivo) paginam dez eventos por vez. Indicadores são sinais para revisão humana. SEGURANCA_JANELA_MINUTOS tem padrão 60. Variáveis SEGURANCA_LIMITE_ com sufixos LOGIN_FALHOU, RECUPERACAO_SOLICITADA, ACESSO_NEGADO e REVOGACAO têm padrões 5, 3, 3 e 2. Qualquer evento crítico sinaliza revisão. Nenhum bloqueio automático.

SEGURANCA_RETENCAO_DIAS é opcional (1 a 3650). Desligada por padrão. O processo principal verifica a cada 24 horas quando ativada. Remove somente eventos antigos e sessões expiradas há mais que esse prazo. Não definir em produção sem deliberação de retenção. O histórico profissional segue sua política própria.

## Ciclo 01 — Segurança e gestão de contas

O teste usa os serviços persistentes com coordenador local, socket Unix privado e portas HTTP efêmeras. Aguarda saídas da sala antes de desligar o banco. Não executa o bootstrap TCP pessoal.

## Ciclo 02 — Perfis profissionais

A migração 20261228000000_oferta adiciona PerfilTarologo.oferta opcional. A validação utiliza os nove métodos da biblioteca e distingue experiência zero de desconhecida. Preservamos nomes, textos, aprovações e envios legados.

## Ciclo 03 — Avaliações e reputação

A migração 20261228010000_moderacao estende Avaliacao. A consulta pública e o histórico recebido omitem cliente, consulta e data. Denúncias suspendem a exibição do comentário até decisão. A transação de moderação registra o administrador, a decisão e o identificador da avaliação, sem copiar o texto.

## Ciclo 04 — Favoritos

A migração 20261228020000_favoritos cria Favorito com chave composta e duas referências restritivas. O servidor identifica o cliente pelo JWT. Em memória o vínculo de conta identifica o próprio profissional.

## Ciclo 05 — Agenda e disponibilidade

20261228030000_agenda cria PerfilTarologo.agenda opcional. Intervalos locais semiabertos no fuso IANA escolhido. Bloqueios prevalecem. A grade sugere inícios a cada 15 minutos. A validação da operação nova precede o débito dentro da transação e não muda o replay nem o preço.

## Ciclo 06 — Notificações internas

20261228040000_notificacoes cria Notificacao com restrição por conta e chave de evento. Agendamentos programam o aviso 15 minutos antes. Transações confirmadas invalidam a lista por Socket.IO sem transportar conteúdo. A memória identifica a conta inclusive entre perfis e limita o histórico a 500 registros.

## Ciclo 07 — Painel do cliente

Consultas sem grupo mantêm o contrato antigo. O extrato usa a identidade autenticada e omite chaves internas.

## Ciclo 08 — Painel do tarólogo

GET /tarologos/indicadores agrega consultas finalizadas pela mesma projeção da ficha. Valores cobrados ficam separados de ganhos líquidos e lacunas de medição são explícitas.

## Ciclo 09 — Administração avançada

GET /admin/relatorio usa transação de leitura. Filas atuais são separadas do período de consultas e eventos. Apenas acertos concluídos entram no valor cobrado. Corrigidos rótulos de perfis e valor contratado.

## Ciclo 10 — Patrocinadores

Migração 20261228050000_patrocinadores, 13ª da sequência, cria Patrocinador. PNG local reprocessado até 9 KiB, datas locais convertidas para UTC, fim exclusivo. Sem rastreamento. Revisar o destino editorialmente antes de ativar.

## Ciclo 11 — Desempenho e responsividade

Preservada a faixa focável da tiragem. Atalhos mantêm summary na ordem de Tab. Abrir avisos em até cinco segundos da última leitura evita nova consulta. Eventos e reconexões continuam atualizando o painel. Revisar contraste e toque também em dispositivos físicos.

## Ciclo 12 — Auditoria e regressão

O executor de jornada liga HTTP, Socket.IO e Prisma aos serviços de atendimento e Mesa em processo de teste com socket MySQL privado. A repetição do encerramento preservou um débito e o estorno devido. Um novo cliente após reinício de mysqld conferiu saldo, notificações, avaliação, mensagem e auditoria. Banco vazio e atualização de legado com 13 migrações, 28 tabelas, 239 colunas, 82 índices, 41 FKs e 36 checks efetivos. Sem alterações em política financeira ou de retenção.
