#Requires -Version 5.1
# Reexecução DML sintética com a conta restrita guardada por DPAPI. Sem root/DDL.
$ErrorActionPreference='Stop'
try {
    $mesaStart=New-Object Diagnostics.ProcessStartInfo
    $mesaStart.FileName=(Get-Command node.exe).Source
    $mesaStart.Arguments='"'+(Join-Path $PSScriptRoot 'provisionar-mesa-mysql.js')+'" --testar'
    $mesaStart.WorkingDirectory=Split-Path -Parent $PSScriptRoot
    $mesaStart.UseShellExecute=$false;$mesaStart.CreateNoWindow=$true;$mesaStart.EnvironmentVariables.Clear()
    foreach($mesaKey in @('PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','LOCALAPPDATA')) {
        $mesaValue=[Environment]::GetEnvironmentVariable($mesaKey,'Process');if($mesaValue){$mesaStart.EnvironmentVariables[$mesaKey]=$mesaValue}
    }
    $mesaProcess=New-Object Diagnostics.Process;$mesaProcess.StartInfo=$mesaStart;[void]$mesaProcess.Start()
    $mesaProcess.WaitForExit();$mesaExit=$mesaProcess.ExitCode;$mesaProcess.Dispose();exit $mesaExit
} catch { [Console]::Error.Write('TESTE_MYSQL_ISOLADO_RECUSADO');exit 1 }
