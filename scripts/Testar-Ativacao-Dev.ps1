#Requires -Version 5.1
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$PastaBackup,[switch]$Executar,[switch]$SomentePrazos)
$ErrorActionPreference='Stop'
$taskPassword=$null; $taskProcess=$null; $taskBytes=$null; $taskExit=1
try {
    $Host.UI.RawUI.WindowTitle='TaroMediunico E2 - Testes reais sinteticos - MySQL dev'
    if(-not $Executar -or [Console]::IsInputRedirected -or [Console]::IsOutputRedirected){throw 'Console protegido necessario.'}
    Write-Host 'Testes E2 autorizados somente no dev. Nao executa migration nem altera usuarios existentes.'
    Write-Host 'Duracao aproximada: 12 minutos; inclui consulta de dez minutos reais e limpeza propria.'
    $taskDestino=Read-Host '[1/2] Confirme 127.0.0.1:3307/taromediunico_dev'
    if($taskDestino -cne '127.0.0.1:3307/taromediunico_dev'){throw 'Destino recusado.'}
    $taskPassword=Read-Host '[2/2] Senha conhecida de taro_migrate (NAO root; somente limpeza sintetica)' -AsSecureString
    if($taskPassword.Length -eq 0){throw 'Senha ausente.'}
    $taskPtr=[IntPtr]::Zero
    try {
        $taskPtr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskPassword)
        $taskNome=if($SomentePrazos){'testes-e2-prazos-resultado.json'}else{'testes-e2-resultado.json'}
        $taskDados=@{senhaLimpeza=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPtr);relatorio=(Join-Path $PastaBackup $taskNome);confirmacao='TESTES_FINANCEIROS_SINTETICOS_E2_NO_DEV'}
        if($SomentePrazos){$taskDados.somentePrazos=$true}
        $taskPayload=$taskDados|ConvertTo-Json -Compress;$taskDados=$null
    }finally{if($taskPtr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPtr)}}
    $taskStart=New-Object Diagnostics.ProcessStartInfo
    $taskStart.FileName=(Get-Command node.exe).Source
    $taskStart.Arguments='"'+(Join-Path (Split-Path -Parent $PSScriptRoot) 'tests/mysql-real/e2-fluxos.cjs')+'"'
    $taskStart.WorkingDirectory=Split-Path -Parent $PSScriptRoot
    $taskStart.UseShellExecute=$false;$taskStart.CreateNoWindow=$true
    $taskStart.RedirectStandardInput=$true;$taskStart.RedirectStandardOutput=$true;$taskStart.RedirectStandardError=$true
    $taskStart.StandardOutputEncoding=[Text.Encoding]::UTF8;$taskStart.StandardErrorEncoding=[Text.Encoding]::UTF8
    $taskStart.EnvironmentVariables.Clear()
    foreach($taskKey in @('PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','LOCALAPPDATA')){
        $taskValue=[Environment]::GetEnvironmentVariable($taskKey,'Process');if($taskValue){$taskStart.EnvironmentVariables[$taskKey]=$taskValue}
    }
    $taskProcess=New-Object Diagnostics.Process;$taskProcess.StartInfo=$taskStart
    [void]$taskProcess.Start()
    $taskOut=$taskProcess.StandardOutput.ReadToEndAsync();$taskErr=$taskProcess.StandardError.ReadToEndAsync()
    $taskBytes=[Text.Encoding]::UTF8.GetBytes($taskPayload)
    try{$taskProcess.StandardInput.BaseStream.Write($taskBytes,0,$taskBytes.Length);$taskProcess.StandardInput.Close()}
    finally{[Array]::Clear($taskBytes,0,$taskBytes.Length);$taskBytes=$null;$taskPayload=$null;$taskPassword.Dispose();$taskPassword=$null}
    $taskProcess.WaitForExit()
    if($taskOut.Result){$taskResult=$taskOut.Result|ConvertFrom-Json;$taskResult|ConvertTo-Json -Depth 12}
    else{Write-Host 'Teste bloqueado; detalhes privados suprimidos.'}
    $taskExit=$taskProcess.ExitCode
}catch{Write-Host 'Teste interrompido; nenhuma repeticao automatica. Detalhes privados suprimidos.'}
finally{
    if($taskPassword){$taskPassword.Dispose()};if($taskBytes){[Array]::Clear($taskBytes,0,$taskBytes.Length)}
    $taskPayload=$null;if($taskProcess){$taskProcess.Dispose()}
}
Write-Host ('Codigo final: '+$taskExit)
[void](Read-Host 'Pressione Enter para fechar esta janela')
exit $taskExit
