#Requires -Version 5.1
param([ValidateSet('iniciar','parar')][string]$Acao='iniciar')
$ErrorActionPreference='Stop'
try{
    $mesaPasta=Join-Path $env:LOCALAPPDATA 'TaroMediunico\mesa-persistente-demo'
    $mesaArquivo=Join-Path $mesaPasta 'servidor.json'
    $mesaRaiz=Split-Path -Parent $PSScriptRoot;$mesaScript=Join-Path $mesaRaiz 'server.js'
    if($Acao -eq 'parar'){
        $mesaInfo=[IO.File]::ReadAllText($mesaArquivo)|ConvertFrom-Json
        $mesaProcesso=Get-Process -Id $mesaInfo.id;$mesaCim=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$mesaInfo.id)
        if($mesaProcesso.ProcessName -ne 'node' -or $mesaProcesso.StartTime.ToUniversalTime().Ticks.ToString() -cne $mesaInfo.inicio -or $mesaInfo.script -cne $mesaScript -or -not($mesaCim.CommandLine.Contains($mesaScript))){throw 'PROCESSO_DIVERGENTE'}
        Stop-Process -Id $mesaProcesso.Id; 'Servidor principal local encerrado.';exit 0
    }
    [void][IO.Directory]::CreateDirectory($mesaPasta)
    $mesaSid=[Security.Principal.WindowsIdentity]::GetCurrent().User;$mesaAcl=Get-Acl -LiteralPath $mesaPasta;$mesaAcl.SetAccessRuleProtection($true,$false)
    foreach($mesaRegra in @($mesaAcl.Access)){$mesaAcl.RemoveAccessRuleSpecific($mesaRegra)}
    $mesaAcl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($mesaSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
    [IO.Directory]::SetAccessControl($mesaPasta,$mesaAcl)
    $mesaPorta=& node -e "const c=require('./scripts/mesa-dev-operacoes').cfg();process.stdout.write(String(Number(c.PORT||3000)))"
    if($LASTEXITCODE -ne 0 -or $mesaPorta -notmatch '^\d+$'){throw 'CONFIGURACAO_RECUSADA'}
    if(Get-NetTCPConnection -LocalPort ([int]$mesaPorta) -State Listen -ErrorAction SilentlyContinue){throw 'PORTA_OCUPADA'}
    foreach($mesaKey in @('DEBUG','NODE_DEBUG','RUST_LOG','NODE_OPTIONS','PRISMA_LOG_LEVEL','DOTENV_CONFIG_DEBUG','DATABASE_URL','SHADOW_DATABASE_URL','DATABASE_MODE','ATENDIMENTO_PROTEGIDO','MESA_ASTRAL_PERSISTENTE')){[Environment]::SetEnvironmentVariable($mesaKey,$null,'Process')}
    $mesaArgs=@('--env-file="'+(Join-Path $mesaRaiz '.env')+'"','"'+$mesaScript+'"')
    $mesaProcesso=Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList $mesaArgs -WorkingDirectory $mesaRaiz -WindowStyle Hidden -RedirectStandardOutput (Join-Path $mesaPasta 'servidor-out.log') -RedirectStandardError (Join-Path $mesaPasta 'servidor-err.log') -PassThru
    $mesaInfo=@{id=$mesaProcesso.Id;inicio=$mesaProcesso.StartTime.ToUniversalTime().Ticks.ToString();script=$mesaScript}|ConvertTo-Json -Compress
    [IO.File]::WriteAllText($mesaArquivo,$mesaInfo,(New-Object Text.UTF8Encoding($false)))
    $mesaPronto=$false
    for($mesaI=0;$mesaI -lt 100;$mesaI++){
        if($mesaProcesso.HasExited){throw 'BOOTSTRAP_RECUSADO'}
        try{$mesaHealth=Invoke-RestMethod -Uri ('http://127.0.0.1:'+$mesaPorta+'/health') -TimeoutSec 1;if($mesaHealth.persistencia -eq 'mysql'){$mesaPronto=$true;break}}catch{}
        Start-Sleep -Milliseconds 100
    }
    if(-not $mesaPronto){throw 'BOOTSTRAP_NAO_CONFIRMADO'}
    'Servidor principal local iniciado; registro em '+$mesaArquivo
}catch{[Console]::Error.Write('CONTROLE_SERVIDOR_LOCAL_RECUSADO');exit 1}
