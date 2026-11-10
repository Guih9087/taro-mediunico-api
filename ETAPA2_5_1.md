# Etapa 2.5.1 — conexões locais, sem criação de tabelas

O ambiente autorizado é MySQL 8.4.13 em `127.0.0.1:3307`. O schema continua
usando `DATABASE_URL` e `SHADOW_DATABASE_URL` explicitamente. Nenhum comando
descrito nesta seção de validação cria tabelas ou redefine o shadow.

## Configurar e validar com entrada oculta no Windows PowerShell 5.1

Na raiz do projeto, em uma sessão sem `DATABASE_MODE`, `DATABASE_URL` ou
`SHADOW_DATABASE_URL` herdadas:

```powershell
powershell.exe -NoProfile -File .\scripts\Configurar-Prisma.ps1
```

Digite somente nos prompts mascarados as senhas **existentes** de `taro_dev` e
`taro_migrate`. Não coloque senhas em comandos ou mensagens. O iniciador:

1. Restringe a ACL do `.env` ao usuário Windows atual, sem alterar seu conteúdo.
2. Envia as duas senhas ao Node pela entrada padrão; nenhum arquivo de senha é criado.
3. Codifica os componentes das URLs, inclusive `$`, aspas e caracteres especiais.
4. Executa Prisma version, validate e generate com URLs de migração somente no processo filho.
5. Consulta SELECT 1, identidade, bancos, SHOW GRANTS e inventário de tabelas,
   usando Prisma e cada conexão restrita. Confirma também a negação da API no shadow.
6. Exige que ambos os bancos continuem sem tabelas. Somente então acrescenta
   `DATABASE_MODE=mysql` e `DATABASE_URL` da API ao `.env`, preservando seus bytes anteriores.
7. Salva um relatório sem credenciais em um diretório temporário com ACL exclusiva,
   cujo caminho aparece no terminal.

Se o `.env` já tiver qualquer variável de banco, se existir `prisma/.env` ou se o
conteúdo do `.env` mudar durante a validação, o script interrompe sem substituir
essas configurações. O relatório indica a etapa de falha, sem reproduzir erros
nativos que possam conter credenciais. Ele não registra senhas ou URLs.

As strings gerenciadas dos processos podem permanecer na memória até a coleta
de lixo. BSTRs e o buffer de envio do PowerShell são limpos no `finally`.
Não há arquivos temporários com senhas a remover. O `.env` passa a conter a
credencial local da API e deve continuar ignorado pelo Git e com ACL restrita.

## Precedência e separação

`npm start`, `npm run dev` e `npm run db:check` usam o carregamento nativo do Node
com `--env-file=.env`. Variáveis já existentes no processo têm precedência.
O cliente da API verifica o destino antes de importar Prisma e fixa explicitamente
a URL no construtor. A API recusa `taro_migrate` e qualquer `SHADOW_DATABASE_URL`.
O modo memory não importa Prisma, mesmo com URLs herdadas inválidas.

Prisma 6 carrega automaticamente `.env` e pode expandir `${VAR}`. No iniciador,
as duas URLs são codificadas e passadas explicitamente ao processo filho do CLI;
não se depende do `.env` da API para as operações de migração. Não exporte essas
credenciais na sessão principal do terminal nem configure variáveis de usuário/máquina.

Os scripts npm `db:validate`, `db:generate`, `db:migrate` e `db:deploy` passam
pelo guardião `scripts/prisma-local.js`. Ele exige URLs temporárias de
`taro_migrate` nos dois bancos distintos e rejeita destinos ausentes, contas
incorretas, parâmetros de URL ou hosts/portas diferentes. Chamadas diretas a
`npx prisma` não passam pelo guardião; não as use para migrações.

## Depois da configuração

```powershell
npm.cmd run db:check
npm.cmd run check
npm.cmd test
```

`db:check` consulta metadados e não depende das tabelas da aplicação. `/health`
continua informando o modo e não comprova autenticação MySQL. Os seis testes
legados permanecem em memória; testes adicionais de destinos são offline.

## Migração futura — exige nova autorização

Não executar migrate, deploy, reset, db push ou seed nesta etapa. A primeira
migration deverá ser preparada e revisada antes da aplicação. O guardião de
migração verifica identidade e permissões por SELECT/SHOW GRANTS antes de chamar
o CLI e inclui `--skip-seed` em migrate dev. Será necessário um iniciador
interativo separado, revisado e autorizado, para fornecer as credenciais de
migração ao processo filho; o iniciador desta etapa só valida e configura a API.
O shadow é descartável e o Prisma Migrate poderá redefini-lo durante a etapa futura.
