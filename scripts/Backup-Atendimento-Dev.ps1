#Requires -Version 5.1
[CmdletBinding()]
param([switch]$Executar)
$ErrorActionPreference='Stop'
$taskPassword=$null; $taskProcess=$null; $taskBytes=$null; $taskExit=1
try {
    $Host.UI.RawUI.WindowTitle='TaroMediunico E2 - Backup e restauracao - MySQL 3307'
    if(-not $Executar -or $PSVersionTable.PSEdition -ne 'Desktop' -or [Console]::IsInputRedirected -or [Console]::IsOutputRedirected){throw 'Console interativo necessario.'}
    Write-Host 'AUTORIZACAO E2: backup do dev e restauracao SOMENTE em taromediunico_restore_validacao.'
    Write-Host 'Nao aplica migration nem altera contas. Em falha, para sem repetir.'
    $taskDestino=Read-Host '[1/3] Confirme o destino digitando 127.0.0.1:3307/taromediunico_dev'
    if($taskDestino -cne '127.0.0.1:3307/taromediunico_dev'){throw 'Destino recusado.'}
    $taskAdmin=Read-Host '[2/3] Nome da conta administrativa MySQL: Enter para root (nao digite senha neste campo)'
    if(-not $taskAdmin){$taskAdmin='root'}
    $taskPassword=Read-Host '[3/3] Senha da conta administrativa acima no MySQL84/3307 (NAO e a senha de taro_dev/taro_migrate)' -AsSecureString
    $taskIdentidade=[Security.Principal.WindowsIdentity]::GetCurrent().User
    $taskAcl=New-Object Security.AccessControl.DirectorySecurity
    $taskAcl.SetOwner($taskIdentidade);$taskAcl.SetAccessRuleProtection($true,$false)
    $taskAcl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($taskIdentidade,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
    $taskBase=Join-Path $env:LOCALAPPDATA 'TaroMediunico\backups'
    [void][IO.Directory]::CreateDirectory($taskBase)
    $taskPasta=Join-Path $taskBase ('e2-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($taskPasta,$taskAcl)
    $taskResultado=Join-Path $taskPasta 'console-resultado.json'
    $taskPtr=[IntPtr]::Zero
    try {
        $taskPtr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskPassword)
        $taskPayload=@{administrador=$taskAdmin;senha=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPtr);pasta=$taskPasta;confirmacao='BACKUP_E_RESTAURACAO_E2_SOMENTE_DEV'}|ConvertTo-Json -Compress
    }finally{if($taskPtr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPtr)}}
    $taskStart=New-Object Diagnostics.ProcessStartInfo
    $taskStart.FileName=(Get-Command node.exe).Source
    $taskStart.Arguments='"'+(Join-Path $PSScriptRoot 'backup-atendimento-dev.js')+'"'
    $taskStart.WorkingDirectory=Split-Path -Parent $PSScriptRoot
    $taskStart.UseShellExecute=$false;$taskStart.CreateNoWindow=$true
    $taskStart.RedirectStandardInput=$true;$taskStart.RedirectStandardOutput=$true;$taskStart.RedirectStandardError=$true
    $taskStart.StandardOutputEncoding=[Text.Encoding]::UTF8;$taskStart.StandardErrorEncoding=[Text.Encoding]::UTF8
    $taskStart.EnvironmentVariables.Clear()
    foreach($taskKey in @('PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','LOCALAPPDATA')){
        $taskValue=[Environment]::GetEnvironmentVariable($taskKey,'Process');if($taskValue){$taskStart.EnvironmentVariables[$taskKey]=$taskValue}
    }
    $taskProcess=New-Object Diagnostics.Process;$taskProcess.StartInfo=$taskStart;[void]$taskProcess.Start()
    $taskOut=$taskProcess.StandardOutput.ReadToEndAsync();$taskErr=$taskProcess.StandardError.ReadToEndAsync()
    $taskBytes=[Text.Encoding]::UTF8.GetBytes($taskPayload)
    try{$taskProcess.StandardInput.BaseStream.Write($taskBytes,0,$taskBytes.Length);$taskProcess.StandardInput.Close()}
    finally{[Array]::Clear($taskBytes,0,$taskBytes.Length);$taskBytes=$null;$taskPayload=$null;$taskPassword.Dispose();$taskPassword=$null}
    Write-Host 'Executando uma unica vez. O backup privado inclui dados existentes; nao compartilhe o SQL.'
    Write-Host ('Relatorio sanitizado: '+$taskResultado)
    $taskProcess.WaitForExit()
    if(-not $taskOut.Result){throw 'Sem relatorio; detalhes privados suprimidos.'}
    $taskR=$taskOut.Result|ConvertFrom-Json
    if($taskR.resultado -notin @('BACKUP_E_RESTAURACAO_APROVADOS','BLOQUEADO')){throw 'Resposta inesperada.'}
    $taskR|ConvertTo-Json -Depth 14|Set-Content -LiteralPath $taskResultado -Encoding UTF8
    $taskR|ConvertTo-Json -Depth 14
    if($taskProcess.ExitCode -eq 0 -and $taskR.resultado -eq 'BACKUP_E_RESTAURACAO_APROVADOS'){$taskExit=0}
}catch{Write-Host 'Operacao bloqueada; nenhuma nova tentativa automatica. Detalhes privados suprimidos.'}
finally{if($taskPassword){$taskPassword.Dispose()};if($taskBytes){[Array]::Clear($taskBytes,0,$taskBytes.Length)};$taskPayload=$null;if($taskProcess){$taskProcess.Dispose()}}
Write-Host ('Codigo final: '+$taskExit)
Read-Host 'Pressione Enter para fechar esta janela'
exit $taskExit
