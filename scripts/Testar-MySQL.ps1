#Requires -Version 5.1
[CmdletBinding()]
param([switch]$ComCommit)
$ErrorActionPreference = 'Stop'
$taskPassword = $null
$taskPayload = '{}'
$taskBytes = $null
$taskProcess = $null
$taskExit = 1
try {
    if ($ComCommit) {
        if ([Console]::IsInputRedirected -or [Console]::IsOutputRedirected) { throw 'Console protegido necessario.' }
        $taskPassword = Read-Host 'Senha existente de taro_migrate (somente limpeza dos dados sinteticos no dev)' -AsSecureString
        if ($taskPassword.Length -eq 0) { throw 'Senha ausente.' }
        $taskPtr = [IntPtr]::Zero
        try {
            $taskPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskPassword)
            $taskPayload = @{ senhaLimpeza = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPtr) } | ConvertTo-Json -Compress
        } finally {
            if ($taskPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPtr) }
        }
    }
    $taskStart = New-Object Diagnostics.ProcessStartInfo
    $taskStart.FileName = (Get-Command node.exe).Source
    $taskStart.Arguments = '"' + (Join-Path $PSScriptRoot 'testar-mysql.js') + '"'
    $taskStart.WorkingDirectory = Split-Path -Parent $PSScriptRoot
    $taskStart.UseShellExecute = $false
    $taskStart.CreateNoWindow = $true
    $taskStart.RedirectStandardInput = $true
    $taskStart.RedirectStandardOutput = $true
    $taskStart.RedirectStandardError = $true
    $taskStart.StandardOutputEncoding = [Text.Encoding]::UTF8
    $taskStart.StandardErrorEncoding = [Text.Encoding]::UTF8
    $taskStart.EnvironmentVariables.Clear()
    foreach ($taskKey in @('PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP')) {
        $taskValue = [Environment]::GetEnvironmentVariable($taskKey, 'Process')
        if ($taskValue) { $taskStart.EnvironmentVariables[$taskKey] = $taskValue }
    }
    $taskProcess = New-Object Diagnostics.Process
    $taskProcess.StartInfo = $taskStart
    [void]$taskProcess.Start()
    $taskOut = $taskProcess.StandardOutput.ReadToEndAsync()
    $taskErr = $taskProcess.StandardError.ReadToEndAsync()
    $taskBytes = [Text.Encoding]::UTF8.GetBytes($taskPayload)
    try {
        $taskProcess.StandardInput.BaseStream.Write($taskBytes, 0, $taskBytes.Length)
        $taskProcess.StandardInput.Close()
    } finally {
        [Array]::Clear($taskBytes, 0, $taskBytes.Length)
        $taskBytes = $null
        $taskPayload = $null
        if ($taskPassword) { $taskPassword.Dispose(); $taskPassword = $null }
    }
    $taskProcess.WaitForExit()
    # O runner sanitiza seus resultados; nunca repassar stderr nativo.
    if ($taskOut.Result) { $taskResult = $taskOut.Result | ConvertFrom-Json; $taskResult | ConvertTo-Json -Depth 12 }
    else { Write-Host 'Testes interrompidos; detalhes privados suprimidos.' }
    $taskExit = $taskProcess.ExitCode
} catch { Write-Host 'Testes interrompidos; detalhes privados suprimidos.' }
finally {
    if ($taskPassword) { $taskPassword.Dispose() }
    if ($taskBytes) { [Array]::Clear($taskBytes, 0, $taskBytes.Length) }
    $taskPayload = $null
    if ($taskProcess) { $taskProcess.Dispose() }
}
exit $taskExit
