#Requires -Version 5.1
[CmdletBinding()]
param([switch]$Executar,[string]$Relatorio)
$ErrorActionPreference='Stop'
$taskPassword=$null;$taskProcess=$null;$taskPayload=$null;$taskBytes=$null;$taskExit=1
$taskEtapa='CONFIRMACAO'
try {
    $Host.UI.RawUI.WindowTitle='TaroMediunico - VALIDACAO MYSQL 3307 - entrada protegida'
    if(-not $Executar){throw 'Execucao explicita necessaria.'}
    if($PSVersionTable.PSEdition -ne 'Desktop' -or [Console]::IsInputRedirected -or [Console]::IsOutputRedirected){throw 'Console interativo necessario.'}
    Write-Host 'Validacao autorizada: apenas criar/provisionar o banco descartavel e executar testes nele.'
    Write-Host 'Dev e shadow nao recebem migrations ou dados de teste. Nenhuma senha sera gravada.'
    $taskEndpoint=Read-Host '[1/3] Destino: digite 127.0.0.1:3307/taromediunico_tempo_validacao (sem mysql://)'
    if($taskEndpoint -cne '127.0.0.1:3307/taromediunico_tempo_validacao'){throw 'Destino recusado.'}
    $taskAdmin=Read-Host '[2/3] Nome da conta MySQL administrativa: Enter para root (nao digite a senha aqui)'
    if(-not $taskAdmin){$taskAdmin='root'}
    if(-not $Relatorio){$Relatorio=Join-Path ([IO.Path]::GetTempPath()) ('taro-atendimento-execucao-'+[guid]::NewGuid().ToString()+'.json')}
    $taskEtapa='SENHA_LOCAL'
    $taskPassword=Read-Host '[3/3] Senha MySQL dessa conta administrativa (entrada oculta)' -AsSecureString
    $taskPtr=[IntPtr]::Zero
    try {
        $taskPtr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskPassword)
        $taskPayload=@{administrador=$taskAdmin;senhaAdministrador=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPtr);
            confirmacao='AUTORIZO_SOMENTE_BANCO_DESCARTAVEL';endpoint=$taskEndpoint;relatorio=$Relatorio}|ConvertTo-Json -Compress
    }finally{if($taskPtr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPtr)}}
    $taskEtapa='PREPARAR_PROCESSO'
    $taskStart=New-Object Diagnostics.ProcessStartInfo
    $taskStart.FileName=(Get-Command node.exe).Source
    $taskStart.Arguments='"'+(Join-Path $PSScriptRoot 'executar-atendimento-isolado.js')+'"'
    $taskStart.WorkingDirectory=Split-Path -Parent $PSScriptRoot
    $taskStart.UseShellExecute=$false;$taskStart.CreateNoWindow=$true
    $taskStart.RedirectStandardInput=$true;$taskStart.RedirectStandardOutput=$true;$taskStart.RedirectStandardError=$true
    $taskStart.StandardOutputEncoding=[Text.Encoding]::UTF8;$taskStart.StandardErrorEncoding=[Text.Encoding]::UTF8
    $taskStart.EnvironmentVariables.Clear()
    foreach($taskKey in @('PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP')){
        $taskValue=[Environment]::GetEnvironmentVariable($taskKey,'Process');if($taskValue){$taskStart.EnvironmentVariables[$taskKey]=$taskValue}
    }
    $taskEtapa='INICIAR_PROCESSO'
    $taskProcess=New-Object Diagnostics.Process;$taskProcess.StartInfo=$taskStart;[void]$taskProcess.Start()
    $taskOut=$taskProcess.StandardOutput.ReadToEndAsync();$taskErr=$taskProcess.StandardError.ReadToEndAsync()
    $taskEtapa='ENVIAR_ENTRADA'
    $taskBytes=[Text.Encoding]::UTF8.GetBytes($taskPayload)
    try{$taskProcess.StandardInput.BaseStream.Write($taskBytes,0,$taskBytes.Length);$taskProcess.StandardInput.Close()}
    finally{[Array]::Clear($taskBytes,0,$taskBytes.Length);$taskBytes=$null;$taskPayload=$null;$taskPassword.Dispose();$taskPassword=$null}
    Write-Host 'Executando preflight. Em caso de divergencia ou falha parcial, nao havera nova tentativa automatica.'
    Write-Host ('Relatorio sanitizado: '+$Relatorio)
    $taskEtapa='AGUARDAR_RESULTADO'
    $taskProcess.WaitForExit()
    $taskEtapa='LER_RESULTADO'
    if($taskOut.Result){
        $taskResultado=$taskOut.Result|ConvertFrom-Json
        $taskResultado|ConvertTo-Json -Depth 12
        if($Relatorio -and -not (Test-Path -LiteralPath $Relatorio)){$taskResultado|ConvertTo-Json -Depth 12|Set-Content -LiteralPath $Relatorio -Encoding UTF8}
    }
    else{Write-Host 'Operacao bloqueada; detalhes privados suprimidos.'}
    $taskExit=$taskProcess.ExitCode
}catch{
    $taskTipoErro=$_.Exception.GetType().Name
    Write-Host ('Operacao bloqueada na etapa '+$taskEtapa+' ('+$taskTipoErro+'). Sem nova tentativa automatica; detalhes privados suprimidos.')
    if($Relatorio -and -not (Test-Path -LiteralPath $Relatorio)){
        $taskFalhaLocal=@{resultado='BLOQUEIO_LOCAL';etapa=$taskEtapa;tipo=$taskTipoErro;concluido=$true;preflightMySQL='NAO_CONFIRMADO';repetirAutomaticamente=$false}
        try{$taskFalhaLocal|ConvertTo-Json|Set-Content -LiteralPath $Relatorio -Encoding UTF8}catch{}
    }
}
finally{if($taskPassword){$taskPassword.Dispose()};if($taskBytes){[Array]::Clear($taskBytes,0,$taskBytes.Length)};$taskPayload=$null;if($taskProcess){$taskProcess.Dispose()}}
Write-Host ('Codigo final: '+$taskExit)
exit $taskExit
