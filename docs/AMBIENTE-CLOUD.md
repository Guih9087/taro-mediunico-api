# Ambiente de desenvolvimento e testes

Use a ponta de `feature/desenvolvimento-continuo`. Consulte a [continuidade](CONTINUIDADE.md) para atualizar o clone. O provisionamento TCP pessoal fica fora da suíte Cloud.

## Ferramentas

| Componente | Requisito e referência |
| --- | --- |
| Git e Bash | Use um clone com índice e migrações rastreadas. O verificador da Mesa Astral executa `git ls-files` e falha em um ZIP sem Git. |
| Node.js | O pacote exige pelo menos 20.12.0. Use 24.24.0 para reproduzir a execução com o filtro de testes abaixo. |
| npm | Validado com 11.21.3. O projeto usa lockfile v3 e não fixa uma versão do npm. |
| Prisma CLI e Client | Ambos em 6.19.3. Os scripts conferem a versão. Instale também as dependências de desenvolvimento. |
| MySQL Community | Use 8.4.13. As verificações da instância TCP exigem essa versão. Para os testes reais, forneça a distribuição completa com binários, bibliotecas, plugins e arquivos de suporte. |
| Navegador | Chromium 156 na nuvem e Chrome 159 no ambiente anterior, com playwright-core 1.66.0 no ambiente validado. O navegador é instalado separadamente. |

A referência é Ubuntu 24.04 x86-64 com glibc, libstdc++, OpenSSL 3, libaio.so.1, libnuma.so.1, ncurses e tinfo 6. Preserve as bibliotecas privadas da distribuição MySQL. Confira as dependências com `ldd` se faltar uma biblioteca. Para a interface, instale as dependências nativas do Chrome, incluindo NSS, GTK, fontes e bibliotecas de áudio e gráficos. O modo headless dispensa uma sessão gráfica.

## Instalação e suíte Ubuntu

Na raiz de um clone limpo, use um usuário comum, com diretório pessoal gravável e sem variáveis herdadas de bancos ou serviços reais. Estes testes dispensam o arquivo `.env`. A instalação pode precisar de acesso ao registro npm e aos binários do Prisma ou de cache compatível com a plataforma.

```bash
git ls-files prisma/migrations
node --version
npm --version
npm ci --include=dev
npm run db:validate:offline
npm run db:generate:offline
npm run check
SystemRoot=/ LOCALAPPDATA="$HOME" node --test --test-skip-pattern='^Helpers locais: DPAPI e ACL' tests/*.test.js
```

A geração cria o Prisma Client para a plataforma atual sem conectar ao banco. Não copie `node_modules` de outra máquina. O filtro exclui apenas o teste de DPAPI e ACL em `tests/mesa-astral-mysql-guardiao.test.js`. Execute `npm test` em Windows com `powershell.exe` para incluir essa validação. As duas variáveis do comando valem apenas para os testes simulados. Na nuvem foi usado LOCALAPPDATA=/workspace/.taro-cloud. A referência deste ciclo é de 498 aprovações Linux.

## Banco descartável e Central Administrativa

Use caminhos absolutos. Os exemplos abaixo pressupõem que os binários já estão instalados. Reserve um diretório temporário privado, gravável e com caminho curto para o socket Unix.

```bash
export MYSQL_HOME=/opt/mysql-8.4.13
export CHROME_BIN=/usr/bin/google-chrome
export TMPDIR="$(mktemp -d /tmp/taro.XXXXXXXX)"
export NODE_DISABLE_COMPILE_CACHE=1
LD_LIBRARY_PATH="$MYSQL_HOME/usr/lib/x86_64-linux-gnu" "$MYSQL_HOME/bin/mysqld" --no-defaults --version
"$MYSQL_HOME/bin/mysql" --no-defaults --version
"$MYSQL_HOME/bin/mysqladmin" --no-defaults --version
npm run test:central -- --api
"$CHROME_BIN" --version
npm run test:central
```

Cada execução de [cadastro.cjs](../tests/mysql-real/cadastro.cjs) cria sua própria instância. O executor inicializa um diretório de dados vazio, desativa a rede MySQL e o MySQL X e usa um socket privado. Cria `taromediunico_dev` com `utf8mb4_unicode_ci`, aplica as três primeiras migrações com Prisma Migrate Deploy, insere exemplos sintéticos de versões anteriores e aplica as dez restantes em sequência. Ao final, confere o esquema, encerra o servidor e remove os dados temporários. A referência é de 13 migrações e 28 tabelas da aplicação. Não é necessário importar um backup nem executar seed.

O ambiente precisa permitir iniciar `mysqld --daemonize`, criar sockets e abrir portas HTTP efêmeras em loopback. O teste completo exige Chrome com sandbox habilitado para o usuário comum. Se o ambiente restringir o navegador, execute a variante `--api` e registre a interface como pendente. Ela cobre larguras de 375, 768, 1280 e 1920 pixels no teste completo. Para capturas opcionais, aponte `CAPTURAS_CENTRAL` para fora do repositório.

Testes adicionais disponíveis são `npm run test:cadastro`, `npm run test:cadastro:historico` e `npm run test:cadastro:ui`.

## Validação integrada em Linux

Na instância Cloud restaurada, a partir da raiz do clone oficial, configure o PATH antes da instalação acima. Para o MySQL isolado e Chromium, use os caminhos da instância. Mantenha as capturas opcionais em um diretório privado fora do Git.

```bash
export PATH=/workspace/.taro-cloud/node_modules/.bin:$PATH
export MYSQL_HOME=/workspace/.taro-cloud/mysql-8.4.13-linux-glibc2.28-x86_64
export CHROME_BIN=/usr/bin/chromium
export TMPDIR="$(mktemp -d /tmp/taro.XXXXXXXX)"
export NODE_DISABLE_COMPILE_CACHE=1
node tests/mysql-real/cadastro.cjs --vazio
node tests/mysql-real/cadastro.cjs --acesso
node tests/mysql-real/cadastro.cjs --mesa-seguranca
node tests/mysql-real/cadastro.cjs --jornada
node tests/mysql-real/cadastro.cjs --responsivo
node tests/browser/responsivo.cjs
```

O primeiro teste aplica todas as migrações de uma vez. As variantes de Mesa com segurança e de jornada reiniciam mysqld dentro do próprio teste. O servidor HTTP usa injeção dos serviços persistentes na instância local do processo de teste. A última linha mede a Mesa em memória em duas sessões de navegador. A opção `CAPTURAS_CICLOS` recebe o caminho de uma pasta existente. O script de instalação do ambiente pode restaurar outra branch. Consulte o remoto em cada retomada.

## Aplicar as 13 migrações em um banco vazio sem dados de teste

Este fluxo separado exige uma instância descartável previamente provisionada e exclusiva. Confirme que o destino não é a instância pessoal antes de continuar.

1. Disponibilize MySQL 8.4.13 em `127.0.0.1:3307` com os bancos vazios `taromediunico_dev` e `taromediunico_shadow`. Confira as permissões em [mysql-databases.sql](../scripts/mysql-databases.sql). O arquivo contém um bloqueio intencional contra execução em lote.
2. Injete no processo de migração as variáveis temporárias `DATABASE_URL` e `SHADOW_DATABASE_URL` para a conta `taro_migrate`, respectivamente no banco principal e no auxiliar. Use o formato canônico de [criarUrl](../src/db/destinos.js). As duas conexões são verificadas antes do deploy.
3. Execute `npm run db:deploy` na raiz. Confira se as 13 entradas de `_prisma_migrations` têm `finished_at` preenchido e `rolled_back_at` nulo. Encerre o processo com as variáveis temporárias. Preserve as barreiras de destino se o ambiente só oferecer um banco remoto ou outra porta.

## Configuração da API e limites da validação

`npm start` lê um arquivo privado `.env`. Para uma sessão de desenvolvimento em memória, use os valores fictícios abaixo e forneça separadamente `JWT_SECRET` aleatório de pelo menos 32 caracteres. A ficha completa requer MySQL.

```dotenv
NODE_ENV=development
HOST=127.0.0.1
PORT=3000
ALLOWED_ORIGINS=http://127.0.0.1:3000
DATABASE_MODE=memory
DEMO_MODE=false
DOCS_ENABLED=false
```

- Para a API MySQL, use `DATABASE_MODE=mysql` e `DATABASE_URL` da conta `taro_dev` no banco principal. Mantenha `SHADOW_DATABASE_URL` ausente. Separe as credenciais de migração das credenciais da aplicação.
- Em testes locais de cadastro, `CADASTRO_SINTETICO=true` exige ambiente compatível em loopback. `CADASTRO_REVISORES` identifica os administradores sintéticos habilitados por ID numérico.
- O atendimento protegido e a Mesa Astral persistente possuem verificações próprias de inicialização. Revise `ATENDIMENTO_PROTEGIDO`, `ATENDIMENTO_CONFIRMACAO`, `ATENDIMENTO_INICIO_POLITICA`, `MESA_ASTRAL_PERSISTENTE` e `MESA_ASTRAL_CONFIRMACAO` antes de usar uma instância TCP migrada. Não transfira confirmações pessoais para os testes.
- No computador pessoal, valide o serviço de usuário do Ubuntu, o navegador habitual e seu cache, a integração do atendimento por Socket.IO e a persistência da Mesa Astral. Confira a experiência móvel em aparelho físico. Os testes sintéticos não comprovam entregas reais de e-mail ou SMS.
- Nesta instância os binários, sockets locais e sandbox do Chromium funcionaram. Mantenha credenciais, documentos, selfies, bancos, logs e capturas fora do Git.
