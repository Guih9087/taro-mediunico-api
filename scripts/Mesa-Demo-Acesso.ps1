#Requires -Version 5.1
param([ValidateSet('gravar','parar')][string]$Acao='gravar')
$ErrorActionPreference='Stop'
$mesaEtapa='INICIO'
try {
    $mesaDirectory=Join-Path $env:LOCALAPPDATA 'TaroMediunico\mesa-demo'
    $mesaProcessFile=Join-Path $mesaDirectory 'processo.json'
    if($Acao -eq 'parar') {
        if(-not(Test-Path -LiteralPath $mesaProcessFile)){throw 'REGISTRO_AUSENTE'}
        $mesaInfo=[IO.File]::ReadAllText($mesaProcessFile)|ConvertFrom-Json
        $mesaProcess=Get-Process -Id $mesaInfo.processo -ErrorAction Stop
        $mesaCim=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$mesaInfo.processo)
        $mesaExpected=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'executar-mesa-astral-isolada.js'))
        if($mesaProcess.ProcessName -ne 'node' -or $mesaProcess.StartTime.ToUniversalTime().Ticks.ToString() -cne $mesaInfo.inicio -or $mesaInfo.script -cne $mesaExpected -or
            ($mesaCim.CommandLine -notlike '*executar-mesa-astral-isolada.js*')){throw 'PROCESSO_DIVERGENTE'}
        Stop-Process -Id $mesaProcess.Id -ErrorAction Stop
        [Console]::Out.Write('{"demonstracaoEncerrada":true}');exit 0
    }
    $mesaData=[Console]::In.ReadToEnd()|ConvertFrom-Json
    $mesaEtapa='ACL'
    [void][IO.Directory]::CreateDirectory($mesaDirectory)
    $mesaSid=[Security.Principal.WindowsIdentity]::GetCurrent().User
    $mesaAcl=Get-Acl -LiteralPath $mesaDirectory
    $mesaRules=@($mesaAcl.Access)
    $mesaExclusive=$mesaAcl.AreAccessRulesProtected -and $mesaRules.Count -eq 1 -and $mesaRules[0].IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -eq $mesaSid.Value -and $mesaRules[0].FileSystemRights -eq 'FullControl' -and $mesaRules[0].AccessControlType -eq 'Allow'
    if(-not $mesaExclusive){
        $mesaAcl.SetAccessRuleProtection($true,$false)
        foreach($mesaOldRule in @($mesaAcl.Access)){$mesaAcl.RemoveAccessRuleSpecific($mesaOldRule)}
        $mesaAcl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($mesaSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
        [IO.Directory]::SetAccessControl($mesaDirectory,$mesaAcl)
    }
    $mesaText=@"
TaroMediunico - DEMONSTRACAO ISOLADA EM MEMORIA
Endereco: http://127.0.0.1:3103/#/atendimento/7

Cliente (primeiro navegador):
E-mail: $($mesaData.cliente.email)
Senha: $($mesaData.cliente.senha)

Tarologo (outro navegador ou janela privada):
E-mail: $($mesaData.tarologo.email)
Senha: $($mesaData.tarologo.senha)

O tarologo deve iniciar a consulta agendada e preparar a tiragem.
Atualizar o navegador recupera a mesa enquanto o processo estiver aberto.
REINICIAR O PROCESSO APAGA A MESA EM MEMORIA E GERA NOVAS SENHAS.
Este acesso nao prova persistencia MySQL. Nenhum saldo real e utilizado.
Para encerrar, pressione Ctrl+C no terminal da demonstracao.
Se ela estiver em segundo plano: node scripts/executar-mesa-astral-isolada.js --parar
Depois execute npm start em outro terminal para o servidor normal.
"@
    [IO.File]::WriteAllText((Join-Path $mesaDirectory 'acesso-local.txt'),$mesaText,(New-Object Text.UTF8Encoding($false)))
    $mesaEtapa='IDENTIFICAR_PROCESSO'
    $mesaProcess=Get-Process -Id $mesaData.processo
    $mesaInfo=@{processo=$mesaProcess.Id;inicio=$mesaProcess.StartTime.ToUniversalTime().Ticks.ToString();script=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'executar-mesa-astral-isolada.js'))}|ConvertTo-Json -Compress
    $mesaEtapa='REGISTRAR_PROCESSO'
    [IO.File]::WriteAllText($mesaProcessFile,$mesaInfo,(New-Object Text.UTF8Encoding($false)))
    $mesaText=$null;$mesaData=$null;[Console]::Out.Write('{"acessoLocalGravado":true}')
} catch { [Console]::Error.Write(('ACESSO_DEMO_LOCAL_FALHOU_'+$mesaEtapa+'_'+$_.Exception.GetType().Name));exit 1 }
