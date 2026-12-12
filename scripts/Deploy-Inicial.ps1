#Requires -Version 5.1
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$taskPassword = $null
$taskProcess = $null
$taskPayload = $null
$taskBytes = $null
$taskExit = 1
try {
    # Nao aceitar entrada redirecionada, prompts no chat ou captura manual de teclas.
    if ($PSVersionTable.PSEdition -ne 'Desktop' -or
        [Console]::IsInputRedirected -or [Console]::IsOutputRedirected) {
        throw 'Console interativo protegido necessario.'
    }
    $taskRoot = Split-Path -Parent $PSScriptRoot
    $taskStart = New-Object Diagnostics.ProcessStartInfo
    $taskStart.FileName = (Get-Command node.exe -ErrorAction Stop).Source
    $taskStart.Arguments = '"' + (Join-Path $PSScriptRoot 'deploy-inicial.js') + '"'
    $taskStart.WorkingDirectory = $taskRoot
    $taskStart.UseShellExecute = $false
    $taskStart.CreateNoWindow = $true
    $taskStart.RedirectStandardInput = $true
    $taskStart.RedirectStandardOutput = $true
    $taskStart.RedirectStandardError = $true
    $taskStart.StandardOutputEncoding = [Text.Encoding]::UTF8
    $taskStart.StandardErrorEncoding = [Text.Encoding]::UTF8
    # Nao herdar URLs, DEBUG, NODE_OPTIONS, preload, MYSQL_PWD ou configuracao Prisma.
    $taskStart.EnvironmentVariables.Clear()
    foreach ($taskKey in @('PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP')) {
        $taskValue = [Environment]::GetEnvironmentVariable($taskKey, 'Process')
        if ($taskValue) { $taskStart.EnvironmentVariables[$taskKey] = $taskValue }
    }
    $taskPassword = Read-Host 'Senha existente de taro_migrate (entrada oculta; deploy unico autorizado)' -AsSecureString
    if ($taskPassword.Length -eq 0) { throw 'Senha ausente.' }
    $taskPtr = [IntPtr]::Zero
    try {
        $taskPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskPassword)
        $taskPayload = @{ senha = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPtr) } | ConvertTo-Json -Compress
    } finally {
        if ($taskPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPtr) }
    }
    $taskProcess = New-Object Diagnostics.Process
    $taskProcess.StartInfo = $taskStart
    [void]$taskProcess.Start()
    $taskOutRead = $taskProcess.StandardOutput.ReadToEndAsync()
    $taskErrRead = $taskProcess.StandardError.ReadToEndAsync()
    $taskBytes = [Text.Encoding]::UTF8.GetBytes($taskPayload)
    try {
        $taskProcess.StandardInput.BaseStream.Write($taskBytes, 0, $taskBytes.Length)
        $taskProcess.StandardInput.BaseStream.Flush()
        $taskProcess.StandardInput.Close()
    } finally {
        [Array]::Clear($taskBytes, 0, $taskBytes.Length)
        $taskBytes = $null
        $taskPayload = $null
        $taskPassword.Dispose()
        $taskPassword = $null
    }
    if (-not $taskProcess.WaitForExit(180000)) { throw 'Tempo limite excedido.' }
    if ($taskProcess.ExitCode -ne 0 -or $taskErrRead.Result) { throw 'Inspecao interrompida.' }
    # O modulo somente emite metadados selecionados; erros nativos nunca sao repassados.
    $taskResult = $taskOutRead.Result | ConvertFrom-Json
    if ($taskResult.resultado -notin @('INTERROMPIDO_ANTES_DO_DEPLOY','RESULTADO_NAO_CONFIRMADO','APLICADA_E_VALIDADA','FALHA_OU_DIVERGENCIA')) {
        throw 'Resposta inesperada.'
    }
    $taskResult | ConvertTo-Json -Depth 12
    $taskExit = 0 # Relatorio emitido; o resultado da aplicacao deve ser conferido.
} catch {
    Write-Host 'Execucao interrompida; detalhes privados suprimidos. Se a tentativa iniciou, nao repita.'
} finally {
    if ($taskPassword) { $taskPassword.Dispose() }
    if ($taskBytes) { [Array]::Clear($taskBytes, 0, $taskBytes.Length) }
    $taskPayload = $null
    if ($taskProcess) {
        try { if (-not $taskProcess.HasExited) { $taskProcess.Kill(); $taskProcess.WaitForExit() } } catch { }
        $taskProcess.Dispose()
    }
}
exit $taskExit
