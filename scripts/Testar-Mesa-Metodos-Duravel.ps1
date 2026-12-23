#Requires -Version 5.1
param([switch]$Reusar)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$mesaPrivado=Join-Path $env:LOCALAPPDATA 'TaroMediunico\mesa333-testes'
$mesaCredencial=Join-Path $mesaPrivado 'credencial.dpapi'
$mesaForm=$null
try{
    [void][IO.Directory]::CreateDirectory($mesaPrivado)
    $mesaSid=[Security.Principal.WindowsIdentity]::GetCurrent().User;$mesaAcl=Get-Acl -LiteralPath $mesaPrivado
    $mesaAcl.SetAccessRuleProtection($true,$false);foreach($mesaRegra in @($mesaAcl.Access)){$mesaAcl.RemoveAccessRuleSpecific($mesaRegra)}
    $mesaAcl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($mesaSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
    [IO.Directory]::SetAccessControl($mesaPrivado,$mesaAcl)
    if($Reusar){
        $mesaBytes=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($mesaCredencial),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        $mesaSenha=[Text.Encoding]::UTF8.GetString($mesaBytes);[Array]::Clear($mesaBytes,0,$mesaBytes.Length)
    }else{
        if(Test-Path -LiteralPath $mesaCredencial){throw 'CREDENCIAL_TEMPORARIA_JA_EXISTENTE'}
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class Mesa333Window{[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int n);[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);}'
        $mesaForm=New-Object Windows.Forms.Form;$mesaForm.Text='TaroMediunico - testes duraveis Mesa 3.3.3-B';$mesaForm.Size=New-Object Drawing.Size(620,280);$mesaForm.TopMost=$true;$mesaForm.StartPosition='CenterScreen'
        $mesaLabel=New-Object Windows.Forms.Label;$mesaLabel.Location=New-Object Drawing.Point(18,18);$mesaLabel.Size=New-Object Drawing.Size(565,85)
        $mesaLabel.Text='Somente testes sinteticos no MySQL dev e limpeza por manifesto. Sem migrations ou alteracao de contas. Senha existente de taro_migrate, mantida temporariamente em DPAPI privado e removida ao concluir os testes.'
        $mesaPass=New-Object Windows.Forms.TextBox;$mesaPass.Location=New-Object Drawing.Point(18,115);$mesaPass.Width=560;$mesaPass.UseSystemPasswordChar=$true
        $mesaOk=New-Object Windows.Forms.Button;$mesaOk.Text='Executar testes';$mesaOk.Location=New-Object Drawing.Point(215,165);$mesaOk.Width=160;$mesaOk.DialogResult='OK'
        $mesaCancel=New-Object Windows.Forms.Button;$mesaCancel.Text='Cancelar';$mesaCancel.Location=New-Object Drawing.Point(400,165);$mesaCancel.DialogResult='Cancel'
        $mesaForm.Controls.AddRange(@($mesaLabel,$mesaPass,$mesaOk,$mesaCancel));$mesaForm.AcceptButton=$mesaOk;$mesaForm.CancelButton=$mesaCancel
        $mesaForm.Add_Shown({[void][Mesa333Window]::ShowWindow($mesaForm.Handle,5);[void][Mesa333Window]::SetForegroundWindow($mesaForm.Handle);$mesaPass.Focus()})
        if($mesaForm.ShowDialog() -ne 'OK'){exit 1};$mesaSenha=$mesaPass.Text
        $mesaBytes=[Text.Encoding]::UTF8.GetBytes($mesaSenha)
        [IO.File]::WriteAllBytes($mesaCredencial,[Security.Cryptography.ProtectedData]::Protect($mesaBytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))
        [Array]::Clear($mesaBytes,0,$mesaBytes.Length);$mesaPass.Clear();$mesaForm.Dispose()
    }
    $mesaRelatorio=Join-Path ([IO.Path]::GetTempPath()) ('mesa333-real-'+[guid]::NewGuid()+'.json')
    $mesaStart=New-Object Diagnostics.ProcessStartInfo;$mesaStart.FileName=(Get-Command node.exe).Source
    $mesaStart.Arguments='"'+(Join-Path (Split-Path -Parent $PSScriptRoot) 'tests\mysql-real\mesa-metodos-duravel.cjs')+'"';$mesaStart.WorkingDirectory=Split-Path -Parent $PSScriptRoot
    $mesaStart.UseShellExecute=$false;$mesaStart.CreateNoWindow=$true;$mesaStart.RedirectStandardInput=$true;$mesaStart.RedirectStandardOutput=$true;$mesaStart.RedirectStandardError=$true;$mesaStart.EnvironmentVariables.Clear()
    foreach($mesaKey in @('PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','LOCALAPPDATA')){$mesaValue=[Environment]::GetEnvironmentVariable($mesaKey,'Process');if($mesaValue){$mesaStart.EnvironmentVariables[$mesaKey]=$mesaValue}}
    $mesaProcess=New-Object Diagnostics.Process;$mesaProcess.StartInfo=$mesaStart;[void]$mesaProcess.Start()
    $mesaOut=$mesaProcess.StandardOutput.ReadToEndAsync();$mesaErr=$mesaProcess.StandardError.ReadToEndAsync()
    $mesaJson=@{senha=$mesaSenha;relatorio=$mesaRelatorio}|ConvertTo-Json -Compress;$mesaBytes=[Text.Encoding]::UTF8.GetBytes($mesaJson)
    try{$mesaProcess.StandardInput.BaseStream.Write($mesaBytes,0,$mesaBytes.Length);$mesaProcess.StandardInput.Close()}finally{[Array]::Clear($mesaBytes,0,$mesaBytes.Length);$mesaSenha=$null;$mesaJson=$null}
    $mesaProcess.WaitForExit();$mesaExit=$mesaProcess.ExitCode;$mesaProcess.Dispose()
    if($mesaExit -eq 0){Remove-Item -LiteralPath $mesaCredencial}
    [Console]::Out.WriteLine('Relatorio sanitizado: '+$mesaRelatorio);exit $mesaExit
}catch{[Console]::Error.Write('TESTE_DURAVEL_LOCAL_RECUSADO');exit 1}finally{if($mesaForm){$mesaForm.Dispose()}}
