# Proposta de persistência da Mesa Astral — implementação candidata preparada

O desenho abaixo foi materializado em um candidato isolado, sem aplicação de DDL ou ativação. O runtime permanece restrito à memória local, com MySQL bloqueado por configuração. O schema e o Prisma Client ativos continuam com onze modelos.

Implementação e procedimento: [relatório da preparação](../../mesa-astral-persistencia-preparada.md). Schema completo, adições e migration versionada ficam em `prisma/candidatos/mesa-astral-v1/`, fora da cadeia ativa de deploy. A proposta foi detalhada em cinco entidades: cartas ordenadas e posições são tabelas próprias para impor as unicidades e FKs previstas abaixo.

## Dados propostos

| Entidade | Conteúdo e restrições principais |
| --- | --- |
| MesaAstral | Relação com consulta, instância UUID, revisão monotônica, sistema/método selecionados e estado. Uma mesa corrente por consulta; FK sem exclusão em cascata do histórico da consulta. |
| TiragemAstral | UUID, mesa, versão do catálogo, método e posições congelados, cartas sorteadas por posição, revelações e encerramento. Unicidade da posição e da identidade da carta dentro da tiragem; somente uma tiragem aberta por mesa. |
| OperacaoMesaAstral | Mesa, UUID da operação, autor, hash do comando, revisão resultante, UUID do evento e projeção pública para publicação. Unicidade de operação por mesa e revisão por mesa. Funciona também como outbox com marcação de publicação. |

O formato final dos campos e índices será apresentado em um diff de schema separado. Para cartas e posições, preferir registros relacionais se necessários para impor a unicidade no banco; não depender de JSON para essa restrição. Catálogos permanecem no código, versionados e imutáveis; uma tiragem guarda a versão e os metadados relevantes para continuar legível após futuras mudanças.

## Operação transacional

1. Revalidar JWT, conta, perfil, vínculo e sala. Dentro da transação, conferir o estado atual da consulta e bloquear a mesa/consulta na mesma ordem adotada pelo atendimento protegido, sem escrever em suas tabelas financeiras.
2. Validar a instância, revisão e UUID da operação. Duplicatas idênticas retornam o estado corrente; UUID reutilizado com outro conteúdo é recusado. Concorrência por atualização condicional da revisão ou bloqueio de linha.
3. Sortear no servidor com `crypto.randomInt`, gravar a tiragem privada e registrar a operação e sua projeção pública na mesma transação. Restrições impedem cartas repetidas e posições duplicadas.
4. Publicar somente depois do commit, usando outbox com entrega pelo menos uma vez. Consumidores descartam revisão/UUID repetidos; lacunas exigem snapshot autorizado. Uma falha de publicação não perde o estado persistido.
5. Reconexão consulta o snapshot persistido autorizado. Encerramento/cancelamento da consulta bloqueia novos comandos na mesma fronteira transacional, inclusive em disputa simultânea entre finalização e revelação.

A identidade de cartas ocultas permanece em armazenamento privado, acessível apenas ao backend com permissões mínimas. Não deve aparecer no outbox público, logs, respostas HTTP/Socket.IO ou dados analíticos. Definir retenção, backups e eventual criptografia com gestão de chaves antes da ativação; a projeção pública continua sendo uma lista explícita de campos permitidos.

## Sequência de aprovação e validação

1. Aprovar entidades, retenção, concorrência e integração com encerramento protegido.
2. Revisar diff de schema/migration e permissões do usuário da API em entrega separada, incluindo rollback e backup. A ativação não é consequência automática dessa aprovação de desenho.
3. Implementar o adaptador durável por trás do mesmo motor e validar em banco exclusivamente descartável: concorrência, rollback, queda antes/depois do commit, outbox duplicado, reconexão após reinício e duas instâncias do servidor.
4. Executar regressão financeira e de encerramento protegido, demonstrando que nenhum comando da mesa altera carteira, liquidação ou tempo faturável.
5. Somente após validação e autorização específica liberar por flag para consultas persistidas no ambiente de desenvolvimento. Produção requer validação própria e autorização posterior.
