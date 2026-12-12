#Requires -Version 5.1
[CmdletBinding()]
param([string]$Cliente,[switch]$Executar)
$ErrorActionPreference='Stop'
$taskPassword=$null;$taskProcess=$null;$taskPayload=$null;$taskBytes=$null;$taskExit=1
try {
    if(-not $Executar -or -not $Cliente){throw 'Execucao explicita e client isolado necessarios.'}
    if($PSVersionTable.PSEdition -ne 'Desktop' -or [Console]::IsInputRedirected -or [Console]::IsOutputRedirected){throw 'Console interativo necessario.'}
    $taskBanco=Read-Host 'Confirme o banco descartavel digitando taromediunico_tempo_validacao'
    if($taskBanco -cne 'taromediunico_tempo_validacao'){throw 'Destino recusado.'}
    $taskPassword=Read-Host 'Senha da conta exclusiva taro_tempo_teste (nao usar conta dev/migrate)' -AsSecureString
    $taskPtr=[IntPtr]::Zero
    try {
        $taskPtr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskPassword)
        $taskPayload=@{banco=$taskBanco;cliente=$Cliente;confirmacao='AUTORIZO_SOMENTE_BANCO_DESCARTAVEL';
            senhaTeste=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPtr)}|ConvertTo-Json -Compress
    }finally{if($taskPtr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPtr)}}
    $taskStart=New-Object Diagnostics.ProcessStartInfo
    $taskStart.FileName=(Get-Command node.exe).Source
    $taskStart.Arguments='"'+(Join-Path $PSScriptRoot 'atendimento-mysql-isolado.js')+'" --executar'
    $taskStart.WorkingDirectory=Split-Path -Parent $PSScriptRoot
    $taskStart.UseShellExecute=$false;$taskStart.CreateNoWindow=$true
    $taskStart.RedirectStandardInput=$true;$taskStart.RedirectStandardOutput=$true;$taskStart.RedirectStandardError=$true
    $taskStart.StandardOutputEncoding=[Text.Encoding]::UTF8;$taskStart.StandardErrorEncoding=[Text.Encoding]::UTF8
    $taskStart.EnvironmentVariables.Clear()
    foreach($taskKey in @('PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP')){
        $taskValue=[Environment]::GetEnvironmentVariable($taskKey,'Process');if($taskValue){$taskStart.EnvironmentVariables[$taskKey]=$taskValue}
    }
    $taskProcess=New-Object Diagnostics.Process;$taskProcess.StartInfo=$taskStart;[void]$taskProcess.Start()
    $taskOut=$taskProcess.StandardOutput.ReadToEndAsync();$taskErr=$taskProcess.StandardError.ReadToEndAsync()
    $taskBytes=[Text.Encoding]::UTF8.GetBytes($taskPayload)
    try{$taskProcess.StandardInput.BaseStream.Write($taskBytes,0,$taskBytes.Length);$taskProcess.StandardInput.Close()}
    finally{[Array]::Clear($taskBytes,0,$taskBytes.Length);$taskBytes=$null;$taskPayload=$null;$taskPassword.Dispose();$taskPassword=$null}
    $taskProcess.WaitForExit()
    if($taskOut.Result){$taskOut.Result|ConvertFrom-Json|ConvertTo-Json -Depth 12}
    else{Write-Host 'Validacao interrompida; detalhes privados suprimidos.'}
    $taskExit=$taskProcess.ExitCode
}catch{Write-Host 'Validacao bloqueada ou falhou; nao repetir automaticamente. Detalhes privados suprimidos.'}
finally{if($taskPassword){$taskPassword.Dispose()};if($taskBytes){[Array]::Clear($taskBytes,0,$taskBytes.Length)};$taskPayload=$null;if($taskProcess){$taskProcess.Dispose()}}
exit $taskExit
