# 🔮 TaroMediunico — Etapa 2: MySQL + Prisma

> **Cadastro profissional no Ubuntu** — Consulte o [guia de simulação, revisão e retenção](docs/cadastro-profissional.md). O fluxo local usa MySQL 8.4.13 na porta 3307, seis migrações e recuperação de acesso por e-mail e SMS simulados. Veja a [continuidade de 21/12/2026](docs/CONTINUIDADE.md) para retomar os testes manuais. As instruções históricas abaixo descrevem etapas anteriores.
>
> **Etapa 2.6.3** — [schema consolidado e primeira migration preparada para revisão](ETAPA2_6_3.md).
> Nenhuma migration foi aplicada. Não executar comandos de aplicação ou seed nesta etapa.
>
> **Configuração local anterior:** siga [ETAPA2_5_1.md](ETAPA2_5_1.md) para MySQL84
> em `127.0.0.1:3307`, com contas separadas para API e migrações. Preserve o `.env`
> existente. As instruções originais de instalação abaixo são históricas; nesta
> etapa estão autorizadas somente validações, sem provisionamento, migrations ou seeds.

Esta versão acrescenta persistência com **MySQL + Prisma ORM 6.19.3**, mantendo os endpoints Express, Socket.io e a página técnica `public/teste-chat.html` da Etapa 1. O modo anterior em memória permanece selecionável para comparação e para os testes legados. **Não é um frontend comercial completo e não está pronto para receber dinheiro real.**

> Escolhemos Prisma 6 para preservar o projeto CommonJS sem uma migração geral para ESM/TypeScript. A versão 7 possui requisitos distintos para a inicialização do cliente; não altere as versões do Prisma isoladamente.

## 0 — Preserve o que já funciona

1. Faça uma cópia da pasta anterior. Extraia este ZIP em **outra pasta**, mantendo `server.js`, `src/`, `public/`, `prisma/` e `scripts/` juntos.
2. **Copie a chave `JWT_SECRET` de seu `.env` antigo** (ou gere outra, sabendo que invalida os tokens emitidos anteriormente).
3. Não copie `node_modules` de versões anteriores. O `package-lock.json` antigo foi excluído de propósito porque não contém Prisma e corresponde à revisão anterior. **Nesta primeira instalação use `npm.cmd install`, e não `npm.cmd ci`**. O npm criará um novo `package-lock.json`; nas próximas instalações já poderá usar `npm.cmd ci`.
4. Os dados antigos em arrays vivem apenas na memória do processo. Não há arquivo ou banco de onde migrá-los. As contas de demonstração podem ser recriadas pelo seed; **agendamentos e mensagens antigos não podem ser recuperados**.

## 1 — Instalar MySQL na máquina Windows

Instale **MySQL Community Server 8.0 ou 8.4 LTS** e deixe seu serviço Windows iniciado. Durante o instalador, configure uma senha forte para a conta administrativa `root`, mantenha a porta local padrão **3306** e evite expor o banco à internet. Se já possui MySQL instalado, aproveite o serviço existente e faça backup antes de alterar qualquer schema.

Abra o **MySQL Command Line Client** como administrador do banco (ou MySQL Workbench, em uma conexão root local) e execute os comandos do arquivo [`scripts/mysql-databases.sql`](scripts/mysql-databases.sql). Escolha uma senha forte para `taro_dev` e substitua `SUA_SENHA_FORTE_AQUI` **antes** de executar o SQL. O script cria:

- `taromediunico_dev`: banco do aplicativo de desenvolvimento.
- `taromediunico_shadow`: banco temporário que o Prisma Migrate usa para comparar alterações no schema.
- `taro_dev@localhost`: usuário do MySQL com permissões apenas nesses dois bancos.

**Atenção:** não use esses nomes/credenciais de desenvolvimento em produção. Não adicione `.env` ao Git.

## 2 — Configurar `.env` e instalar dependências

Na nova pasta `taro-mediunico-api` no VS Code (PowerShell):

```powershell
Copy-Item .env.example .env
npm.cmd install
```

Edite `.env`: preserve/gere um segredo forte de `JWT_SECRET`, mantenha `DATABASE_MODE=mysql`, e coloque sua senha escolhida nos dois endereços:

```ini
DATABASE_MODE=mysql
DATABASE_URL="mysql://taro_dev:SUA_SENHA_FORTE_AQUI@localhost:3306/taromediunico_dev"
SHADOW_DATABASE_URL="mysql://taro_dev:SUA_SENHA_FORTE_AQUI@localhost:3306/taromediunico_shadow"
DEMO_MODE=true
```

Se a senha tiver caracteres especiais como `@`, `:`, `#` ou `/`, faça URL encoding antes de escrever na connection string (`@` → `%40`; `#` → `%23`). O MySQL e o Prisma devem alcançar **o mesmo banco** nas duas configurações; *shadow* deve ser outra base, nunca a mesma do aplicativo.

Para gerar `JWT_SECRET` no PowerShell, execute:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

## 3 — Criar as tabelas e gerar o cliente Prisma

```powershell
npm.cmd run db:migrate
npm.cmd run db:generate
npm.cmd run db:check
```

O comando `db:migrate` conecta ao banco e aplica alterações; **não o execute na Etapa 2.6.3**. A primeira migration já está preparada em `prisma/migrations/20261110000000_inicial/migration.sql`, exclusivamente para revisão. Validação e geração offline pelo guardião estão descritas em [ETAPA2_6_3.md](ETAPA2_6_3.md). Aplicação, seed e commit exigem autorização futura.

> Se `P1001`: verifique se o serviço MySQL está ligado e a porta 3306 está acessível. Se `P1000`: revise usuário/senha e encoding da URL. Se `P3014`: verifique se o banco shadow existe e se `taro_dev` possui permissões nele. **Nunca use `prisma migrate reset` em banco contendo dados importantes**, pois ele apaga as tabelas.

## 4 — Criar contas demonstrativas (opcional, só local)

Com `DEMO_MODE=true` e `NODE_ENV=development`:

```powershell
npm.cmd run db:seed
```

O seed cria **somente se ainda não existirem**:

| Perfil | E-mail | Senha | Configuração |
| --- | --- | --- | --- |
| Cliente | `cliente.demo@exemplo.test` | `demo12345` | saldo de desenvolvimento R$ 100,00 |
| Cliente 2 | `cliente2.demo@exemplo.test` | `demo12345` | saldo de desenvolvimento R$ 50,00 |
| Tarólogo | `astra@taro.com` | `demo12345` | aprovado, disponível, R$ 3/min |
| Tarólogo | `sol@taro.com` | `demo12345` | pendente, R$ 4/min |

**IDs diferentes da Etapa 1:** o MySQL usa uma tabela `Usuario` comum, com **IDs globais**. Em um banco vazio criado pelo seed, normalmente os IDs serão 1, 2, 3 e 4, nesta ordem. Use o ID impresso pelo seed (ou consultado em `/tarologos`), e **não presuma que Astra Tarot seja ID 1**. O seed é bloqueado em modo production e quando a URL aponta para MySQL remoto. Não reseta saldos nem modifica usuários existentes.

## 5 — Iniciar e testar

```powershell
npm.cmd audit
npm.cmd test
npm.cmd run db:check
npm.cmd start
```

Abra http://127.0.0.1:3000/health. O retorno esperado é:

```json
{ "status": "ok", "persistencia": "mysql" }
```

Em http://127.0.0.1:3000/tarologos o catálogo deve mostrar `Astra Tarot` (aprovado), com seu **ID real** no banco. Abra http://127.0.0.1:3000/teste-chat.html em duas janelas e teste login cliente/tarólogo + a mesma consulta. O agendamento via API é igual ao da Etapa 1, mas use o `idTarologo` real.

**Teste essencial de persistência:** crie uma consulta, anote o ID, envie mensagens no chat, pare o processo com `Ctrl+C`, inicie novamente e acesse `/consultas/minhas` com novo login. A consulta deve continuar lá; entrando na mesma sala, o evento `historico_mensagens` retorna as últimas 100 mensagens. O navegador de teste já mostra esse histórico. A terceira conta não deve acessar a conversa.

A consulta precisa de saldo demonstrativo e de um tarólogo `APROVADO` + `disponivel=true`. Recargas livres continuam bloqueadas. Teste também cancelamento de consulta e verifique se o saldo volta **uma única vez**.

### Testar sem banco (modo antigo)

Altere `DATABASE_MODE=memory` (ou remova esta variável). Não execute seed nesse modo. A aplicação usará arrays voláteis e os testes antigos; **não compare dados do memory com os dados MySQL**.

## 6 — Criar administrador manualmente (sem endpoint público)

Em ambiente MySQL, você pode criar um admin **manualmente**, fornecendo credenciais por variáveis de ambiente temporárias no PowerShell (não as inclua no código):

```powershell
$env:ADMIN_EMAIL = 'admin@seu-dominio.com'
$env:ADMIN_NAME = 'Administrador'
$senhaSegura = Read-Host 'Senha forte do admin (12+ caracteres)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($senhaSegura)
try { $env:ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
npm.cmd run db:admin
Remove-Item Env:ADMIN_PASSWORD
```

O comando **não transforma clientes ou tarólogos existentes em administradores**. Para múltiplas contas, use e-mails distintos e limite o acesso à máquina que executa o comando. Depois, remova também `ADMIN_EMAIL` e `ADMIN_NAME` da sessão, se desejar.

## Estrutura do banco e integridade

- `Usuario`: perfil (`CLIENTE`, `TAROLOGO`, `ADMIN`), e-mail único, hash bcrypt e `saldoCentavos`.
- `PerfilTarologo`: aprovado/pendente/bloqueado, disponibilidade e tarifas em centavos.
- `Consulta`: participantes, intervalo, valor de tarifa congelado e estado; índices por participante/horário.
- `MovimentoCarteira`: registro imutável dos débitos e estornos, com chave única para evitar repetições.
- `Mensagem`: registro de mensagens autenticadas por sala e remetente.
- `Avaliacao`: avaliação única por consulta finalizada, vinculada ao cliente e profissional.

Agendamento e cancelamento usam transações com isolamento **Serializable** e repetição controlada em deadlocks; saldo não pode ser debitado além do disponível. Desativação de contas preserva histórico financeiro. **`valorConsultasFinalizadas` no admin é valor bruto das consultas finalizadas, não receita líquida da plataforma** (comissões serão modeladas na etapa de pagamentos).

## Limitações antes da publicação

- Código e schema preparados, mas **a execução real no MySQL depende da sua instalação local**; não foi possível verificar uma instância MySQL ou baixar Prisma no ambiente que produziu o ZIP. Verifique `npm audit` e os testes após instalar.
- Sem integração de pagamentos (nada de saldo real ou gateway). Créditos de demonstração só no seed local.
- A recuperação de senha ainda depende de provedores reais em produção. Sem refresh token, auditoria abrangente, proteção distribuída contra brute force ou política definitiva de reembolso.
- Chat mantém histórico e autoriza acesso por consulta, mas a regra de abrir sala enquanto o agendamento está futuro continua igual à Etapa 1 e deve ser revisada antes da publicação.
- Não há interface completa do cliente/tarólogo/admin. `public/` é a página técnica de teste.
- `npm test` executa **testes unitários + integração legado no modo memory**; o banco precisa de **validação manual real** descrita acima. Não trate `0 vulnerabilities` do npm como auditoria de segurança completa.

## Alterações por etapa

- [`ALTERACOES_ETAPA1.md`](ALTERACOES_ETAPA1.md): segurança inicial.
- [`ALTERACOES_ETAPA2.md`](ALTERACOES_ETAPA2.md): integração MySQL e diferenças relevantes.
