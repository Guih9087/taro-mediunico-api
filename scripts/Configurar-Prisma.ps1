#Requires -Version 5.1
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$exitCode = 1
$api = $null
$migracao = $null
$processo = $null
$etapa = 'ambiente'
$relatorio = $null
try {
    if ($PSVersionTable.PSEdition -ne 'Desktop' -or -not [Environment]::Is64BitOperatingSystem) { throw 'Ambiente Windows PowerShell x64 necessario.' }
    $raizProjeto = Split-Path -Parent $PSScriptRoot
    foreach ($nome in @('DATABASE_URL', 'SHADOW_DATABASE_URL', 'DATABASE_MODE')) {
        if ([Environment]::GetEnvironmentVariable($nome, 'Process')) { throw 'Abra um terminal sem variaveis de banco herdadas.' }
    }
    $identidade = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $aclPasta = New-Object Security.AccessControl.DirectorySecurity
    $aclPasta.SetOwner($identidade)
    $aclPasta.SetAccessRuleProtection($true, $false)
    $regraPasta = New-Object Security.AccessControl.FileSystemAccessRule($identidade, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $aclPasta.AddAccessRule($regraPasta)
    $pasta = Join-Path ([IO.Path]::GetTempPath()) ('TaroMediunico-Prisma-' + [Guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($pasta, $aclPasta)
    $relatorio = Join-Path $pasta 'validation-result.json'
    $etapa = 'permissoes_env'
    # Restringir leitura do .env antes de acrescentar a credencial da API; não mudar seu conteúdo aqui.
    $arquivoEnv = Join-Path $raizProjeto '.env'
    if (-not (Test-Path -LiteralPath $arquivoEnv -PathType Leaf)) { throw '.env nao encontrado; nenhum arquivo sera substituido.' }
    $aclArquivo = New-Object Security.AccessControl.FileSecurity
    $aclArquivo.SetAccessRuleProtection($true, $false)
    $aclArquivo.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($identidade, 'FullControl', 'Allow')))
    # Alterar somente a DACL. Set-Acl pode tentar gravar outras seções e exigir privilégios extras.
    [IO.File]::SetAccessControl($arquivoEnv, $aclArquivo)
    $aclEfetiva = [IO.File]::GetAccessControl($arquivoEnv, [Security.AccessControl.AccessControlSections]::Access)
    $regras = @($aclEfetiva.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
    if (-not $aclEfetiva.AreAccessRulesProtected -or @($regras | Where-Object {
        $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -ne $identidade.Value
    }).Count -ne 0) { throw 'ACL do .env nao ficou restrita.' }
    $etapa = 'entrada_senhas'
    $api = Read-Host 'Senha existente de taro_dev (entrada oculta)' -AsSecureString
    $migracao = Read-Host 'Senha existente de taro_migrate (entrada oculta)' -AsSecureString
    $ptrApi = [IntPtr]::Zero
    $ptrMigracao = [IntPtr]::Zero
    $etapa = 'preparar_entrada'
    try {
        $ptrApi = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($api)
        $ptrMigracao = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($migracao)
        $payload = @{
            api = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptrApi)
            migracao = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptrMigracao)
        } | ConvertTo-Json -Compress
    } finally {
        if ($ptrApi -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptrApi) }
        if ($ptrMigracao -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptrMigracao) }
    }
    $etapa = 'preparar_processo'
    $inicio = New-Object Diagnostics.ProcessStartInfo
    $inicio.FileName = (Get-Command node.exe -ErrorAction Stop).Source
    $inicio.WorkingDirectory = $raizProjeto
    $inicio.Arguments = '"' + (Join-Path $PSScriptRoot 'prisma-local.js') + '" configure "' + $relatorio + '"'
    $inicio.UseShellExecute = $false
    $inicio.CreateNoWindow = $true
    $inicio.RedirectStandardInput = $true
    foreach ($chave in @('DEBUG','DOTENV_CONFIG_DEBUG','PRISMA_LOG_LEVEL','RUST_LOG','NODE_OPTIONS','MYSQL_PWD')) {
        [void]$inicio.EnvironmentVariables.Remove($chave)
    }
    $processo = New-Object Diagnostics.Process
    $processo.StartInfo = $inicio
    $etapa = 'iniciar_processo'
    [void]$processo.Start()
    $etapa = 'enviar_entrada'
    # API compatível com .NET Framework/PowerShell 5.1: enviar UTF-8 pelo stream base.
    $bytes = [Text.Encoding]::UTF8.GetBytes($payload)
    try {
        $processo.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
        $processo.StandardInput.BaseStream.Flush()
        $processo.StandardInput.Close()
    } finally {
        [Array]::Clear($bytes, 0, $bytes.Length)
        $payload = $null
    }
    $etapa = 'aguardar_validacao'
    $processo.WaitForExit()
    $exitCode = $processo.ExitCode
    Write-Host ('Relatorio privado: ' + $relatorio)
} catch {
    Write-Host ('Configuracao interrompida na etapa ' + $etapa + '; detalhes privados suprimidos.')
    if ($relatorio) {
        $diagnostico = @{ success=$false; stage=$etapa; exceptionType=$_.Exception.GetType().FullName; hresult=$_.Exception.HResult; migrationOrSeedExecuted=$false }
        try {
            $diagnostico | ConvertTo-Json | Set-Content -LiteralPath (Join-Path (Split-Path -Parent $relatorio) 'launcher-result.json') -Encoding UTF8
        } catch { }
    }
    $exitCode = 1
} finally {
    foreach ($segredo in @($api, $migracao)) { if ($segredo) { try { $segredo.Dispose() } catch { $exitCode = 1 } } }
    if ($processo) {
        try { if (-not $processo.HasExited) { $processo.Kill(); $processo.WaitForExit() } } catch { $exitCode = 1 }
        $processo.Dispose()
    }
    $payload = $null
}
exit $exitCode
