# Ciclo 01 — Segurança e gestão de contas

**AGUARDANDO REVISÃO MANUAL** na [branch exclusiva](https://github.com/Guih9087/taro-mediunico-api/tree/feature/ciclo-01-seguranca). A integração permanece em `85e6cfccda1b40ea7c65650c77ae2b8f64cfa8fa`. Último commit de implementação validado e confirmado no GitHub em `c51e6b0a0f14f0317add1a767b7a3cdbb6ba8255`. A ponta remota inclui também a documentação.

## Entregas

| Etapa | Estado | Resultado |
| --- | --- | --- |
| 1.1 | VALIDADO | Histórico por conta desde a migração, expiração detectada, retenção opcional e recuperação em outro processo |
| 1.2 | VALIDADO | Vínculo com decisões e revisões profissionais, bloqueios, consultas protegidas e negativas autenticadas |
| 1.3 | VALIDADO | JWT com sid, versão global, mudança de perfil, identificação aproximada e controle da atividade |
| 1.4 | VALIDADO | Revogação individual e em grupo com escopo, confirmação administrativa, motivo e desconexão |
| 1.5 | VALIDADO | Indicadores configuráveis para revisão humana |
| 1.6 | VALIDADO | Minha conta com último acesso, contatos, senha, sessões e histórico do titular |
| 1.7 | VALIDADO | Ficha com oito abas, alertas, filtros, paginação e ações administrativas |

## Como os módulos se comunicam

- A sétima migração `20261223000000_seguranca` adiciona SessaoConta e EventoSeguranca ligados a Usuario. Preserva os seis arquivos anteriores e as candidaturas. Não cria eventos retroativos. Tokens anteriores exigem nova entrada.
- Em `src/services`, perfis.service chama abrir em seguranca-conta. O middleware verificarToken usa validar no HTTP e no chat. A troca de perfil conserva o identificador e a validade. Acesso e cadastro gravam eventos no fluxo das alterações.
- As rotas de segurança chamam painel em painel-seguranca e revogar em seguranca-conta. encerrar faz a atualização condicional e registra o evento antes de sessoes.service desconectar os sockets correspondentes. Os serviços financeiros não recebem comandos novos.
- Em `public/js/celestial`, conta e ficha-cadastro compartilham painelSeguranca. Os dados administrativos exigem permissão no servidor. Ver [decisões](DECISOES-TECNICAS.md) e [testes](TESTES.md).

## Retomar no Ubuntu ou na nuvem

No clone oficial, confira o remoto e a árvore de trabalho. Na nuvem, entre em `/workspace/taro-mediunico-api` e use `export PATH=/workspace/.taro-cloud/node_modules/.bin:$PATH`. Consulte a ponta publicada a cada nova tarefa.

```bash
git status --short --branch
git remote get-url origin
ramo=feature/desenvolvimento-continuo
git ls-remote origin "refs/heads/$ramo"
git fetch origin "refs/heads/$ramo:refs/remotes/origin/$ramo"
```

Com árvore limpa e remoto conferido, use o trecho abaixo. Se houver divergência, preserve o trabalho local e examine o histórico antes de prosseguir.

```bash
if git show-ref --verify --quiet "refs/heads/$ramo"; then
    git switch "$ramo" && git pull --ff-only origin "$ramo"
else
    git switch --track "origin/$ramo"
fi
git rev-parse HEAD "origin/$ramo"
```

Confira os dois hashes e siga a [instalação e suíte Linux](AMBIENTE-CLOUD.md) com npm ci --include=dev e geração local do Prisma. Execute a migração em banco descartável antes de testar. Nenhuma dependência de computador pessoal para a suíte Cloud.

## Próximo ponto

Revisar a migração e os critérios de retenção e alertas. Em duas sessões de uma conta sintética com ambos os perfis, conferir encerramento, reconexão e preservação da Mesa durante atendimento protegido em ambiente isolado. Comparar saldo, movimentos e histórico antes e depois. Validar toque em celular físico e DPAPI em Windows separadamente. Sem autorização para integrar ou publicar o site.

## Validação na branch contínua

Revogação durante atendimento protegido validada no MySQL descartável. O outro participante permaneceu conectado. Uma sessão nova recuperou a mesma Mesa, com duas cartas ocultas. A política definitiva de retenção segue pendente.

node tests/mysql-real/cadastro.cjs --mesa-seguranca passou após corrigir o fechamento duplicado do Prisma. Sete migrações, débito único e evento de revogação conferidos antes e depois de reiniciar mysqld e abrir novo cliente.
