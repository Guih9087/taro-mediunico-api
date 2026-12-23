#Requires -Version 5.1
param([ValidateSet('guardar','ler')][string]$Acao='guardar')
$ErrorActionPreference='Stop'
try{
    Add-Type -AssemblyName System.Security
    $mesaPasta=Join-Path $env:LOCALAPPDATA 'TaroMediunico\mesa-persistente-demo'
    $mesaArquivo=Join-Path $mesaPasta 'acesso.dpapi'
    if($Acao -eq 'ler'){
        if(-not(Test-Path -LiteralPath $mesaArquivo)){[Console]::Out.Write('null');exit 0}
        $mesaBytes=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($mesaArquivo),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        [Console]::Out.Write([Text.Encoding]::UTF8.GetString($mesaBytes));[Array]::Clear($mesaBytes,0,$mesaBytes.Length);exit 0
    }
    $mesaTexto=[Console]::In.ReadToEnd();$mesaData=$mesaTexto|ConvertFrom-Json
    [void][IO.Directory]::CreateDirectory($mesaPasta)
    $mesaSid=[Security.Principal.WindowsIdentity]::GetCurrent().User
    $mesaAcl=Get-Acl -LiteralPath $mesaPasta;$mesaAcl.SetAccessRuleProtection($true,$false)
    foreach($mesaRegra in @($mesaAcl.Access)){$mesaAcl.RemoveAccessRuleSpecific($mesaRegra)}
    $mesaAcl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($mesaSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
    [IO.Directory]::SetAccessControl($mesaPasta,$mesaAcl)
    $mesaBytes=[Text.Encoding]::UTF8.GetBytes($mesaTexto)
    [IO.File]::WriteAllBytes($mesaArquivo,[Security.Cryptography.ProtectedData]::Protect($mesaBytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))
    [Array]::Clear($mesaBytes,0,$mesaBytes.Length)
    $mesaAcesso=@"
TaroMediunico - MESA PERSISTENTE MYSQL DEV - CONTAS SINTETICAS
Endereco: $($mesaData.url)
Inicio agendado: $($mesaData.inicio)

CLIENTE - navegador normal
Email: $($mesaData.cliente.email)
Senha: $($mesaData.cliente.senha)

TAROLOGO - janela anonima ou outro navegador
Email: $($mesaData.tarologo.email)
Senha: $($mesaData.tarologo.senha)

Ambos devem entrar na sala e clicar em Estou pronto.
O tarologo inicia no horario agendado e escolhe o sistema e o metodo:
Petit Lenormand: carta unica, linha de tres, linha de cinco ou quadro de nove.
Tarot de Marselha: carta unica, linha de tres ou linha de cinco (arte temporaria).
Preparar tiragem, embaralhar, distribuir e revelar. Somente ele controla a mesa.
Encerrar tiragem antes de escolher outro metodo ou baralho.
Refresh recupera a tiragem. Reiniciar o servidor preserva a tiragem MySQL;
apos reconectar, ambos precisam confirmar prontidao novamente.
O atendimento protegido continua usando suas regras normais sobre dados sinteticos.
Apos finalizar, a mesma rota oferece historico somente leitura.
Se a consulta ja encerrou, preparar outra com:
node scripts/preparar-mesa-persistente-demo.js
Servidor principal: npm start (Ctrl+C para encerrar no proprio terminal).
Para parar a instancia iniciada pelo helper:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Servidor-Mesa-Dev.ps1 -Acao parar
"@
    [IO.File]::WriteAllText((Join-Path $mesaPasta 'acesso-local.txt'),$mesaAcesso,(New-Object Text.UTF8Encoding($false)))
    $mesaTexto=$null;$mesaData=$null;$mesaAcesso=$null;[Console]::Out.Write('{"acessoGravado":true}')
}catch{[Console]::Error.Write('ACESSO_PERSISTENTE_PRIVADO_RECUSADO');exit 1}
