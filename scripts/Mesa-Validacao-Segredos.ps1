#Requires -Version 5.1
param([ValidateSet('guardar','ler')][string]$Acao)
$ErrorActionPreference='Stop'
try {
    Add-Type -AssemblyName System.Security
    $mesaDirectory=Join-Path $env:LOCALAPPDATA 'TaroMediunico\mesa-validacao'
    $mesaFile=Join-Path $mesaDirectory 'acesso.dpapi'
    if($Acao -eq 'guardar') {
        if(Test-Path -LiteralPath $mesaFile){throw 'EXISTENTE'}
        [void][IO.Directory]::CreateDirectory($mesaDirectory)
        $mesaSid=[Security.Principal.WindowsIdentity]::GetCurrent().User
        $mesaAcl=Get-Acl -LiteralPath $mesaDirectory
        $mesaAcl.SetAccessRuleProtection($true,$false)
        foreach($mesaOldRule in @($mesaAcl.Access)){$mesaAcl.RemoveAccessRuleSpecific($mesaOldRule)}
        $mesaRule=New-Object Security.AccessControl.FileSystemAccessRule($mesaSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
        $mesaAcl.AddAccessRule($mesaRule);[IO.Directory]::SetAccessControl($mesaDirectory,$mesaAcl)
        $mesaText=[Console]::In.ReadToEnd();$mesaBytes=[Text.Encoding]::UTF8.GetBytes($mesaText)
        $mesaEncrypted=[Security.Cryptography.ProtectedData]::Protect($mesaBytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        $mesaStream=New-Object IO.FileStream($mesaFile,[IO.FileMode]::CreateNew)
        try{$mesaStream.Write($mesaEncrypted,0,$mesaEncrypted.Length)}finally{$mesaStream.Dispose()}
        [Array]::Clear($mesaBytes,0,$mesaBytes.Length);$mesaText=$null
        [Console]::Out.Write('{"protegido":true}')
    } else {
        $mesaBytes=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($mesaFile),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        try{[Console]::Out.Write([Text.Encoding]::UTF8.GetString($mesaBytes))}finally{[Array]::Clear($mesaBytes,0,$mesaBytes.Length)}
    }
} catch { [Console]::Error.Write('ACESSO_LOCAL_PRIVADO_RECUSADO');exit 1 }
