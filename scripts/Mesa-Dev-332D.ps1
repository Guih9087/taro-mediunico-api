#Requires -Version 5.1
param([ValidateSet('backup','deploy','testar')][string]$Acao='backup',[string]$Pasta)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class MesaDevWindow{[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int n);[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);}'
if(-not $Pasta){if($Acao -ne 'backup'){throw 'PASTA_NECESSARIA'};$Pasta=Join-Path $env:LOCALAPPDATA ('TaroMediunico\backups\mesa-332d-'+[guid]::NewGuid())}
$mesaBase=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'TaroMediunico\backups'))
$Pasta=[IO.Path]::GetFullPath($Pasta)
if([IO.Path]::GetDirectoryName($Pasta) -ine $mesaBase -or [IO.Path]::GetFileName($Pasta) -notmatch '^mesa-332d-[a-f0-9-]{36}$'){throw 'PASTA_RECUSADA'}
if((Test-Path -LiteralPath $Pasta) -and ((Get-Item -LiteralPath $Pasta).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'PASTA_REDIRECIONADA_RECUSADA'}
[void][IO.Directory]::CreateDirectory($Pasta)
$mesaSid=[Security.Principal.WindowsIdentity]::GetCurrent().User
$mesaAcl=Get-Acl -LiteralPath $Pasta;$mesaAcl.SetAccessRuleProtection($true,$false)
foreach($mesaOldRule in @($mesaAcl.Access)){$mesaAcl.RemoveAccessRuleSpecific($mesaOldRule)}
$mesaAcl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($mesaSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
[IO.Directory]::SetAccessControl($Pasta,$mesaAcl)
$mesaForm=New-Object Windows.Forms.Form;$mesaForm.Text='TaroMediunico - Mesa persistente 3.3.2-D';$mesaForm.Size=New-Object Drawing.Size(610,260)
$mesaForm.StartPosition='CenterScreen';$mesaForm.TopMost=$true;$mesaForm.FormBorderStyle='FixedDialog';$mesaForm.MaximizeBox=$false
$mesaLabel=New-Object Windows.Forms.Label;$mesaLabel.Location=New-Object Drawing.Point(18,18);$mesaLabel.Size=New-Object Drawing.Size(555,80)
$mesaConta=if($Acao -eq 'backup'){'root'}else{'taro_migrate'}
$mesaLabel.Text=if($Acao -eq 'backup'){'Backup de taromediunico_dev e restauracao em taromediunico_mesa_restore_332d. Informe a senha de root. Nenhuma migration nesta operacao.'}elseif($Acao -eq 'deploy'){'Aplicacao unica da terceira migration no dev, seguida de promocao, integracao e testes sinteticos. Informe a senha EXISTENTE de taro_migrate. Nenhuma credencial sera alterada.'}else{'Somente testes integrados DML e limpeza sintetica no dev. Nao executa migrations, promocao ou backup. Senha existente de taro_migrate; entrada privada.'}
$mesaPassLabel=New-Object Windows.Forms.Label;$mesaPassLabel.Location=New-Object Drawing.Point(18,110);$mesaPassLabel.Width=175;$mesaPassLabel.Text=('Senha de '+$mesaConta+':')
$mesaPass=New-Object Windows.Forms.TextBox;$mesaPass.Location=New-Object Drawing.Point(195,106);$mesaPass.Width=360;$mesaPass.UseSystemPasswordChar=$true
$mesaOk=New-Object Windows.Forms.Button;$mesaOk.Text='Executar '+$Acao;$mesaOk.Location=New-Object Drawing.Point(195,155);$mesaOk.Width=180;$mesaOk.DialogResult='OK'
$mesaCancel=New-Object Windows.Forms.Button;$mesaCancel.Text='Cancelar';$mesaCancel.Location=New-Object Drawing.Point(400,155);$mesaCancel.DialogResult='Cancel'
$mesaForm.Controls.AddRange(@($mesaLabel,$mesaPassLabel,$mesaPass,$mesaOk,$mesaCancel));$mesaForm.AcceptButton=$mesaOk;$mesaForm.CancelButton=$mesaCancel
$mesaForm.Add_Shown({[void][MesaDevWindow]::ShowWindow($mesaForm.Handle,5);[void][MesaDevWindow]::SetForegroundWindow($mesaForm.Handle);$mesaPass.Focus()})
if($mesaForm.ShowDialog() -ne 'OK'){exit 1}
try{
    $mesaStart=New-Object Diagnostics.ProcessStartInfo;$mesaStart.FileName=(Get-Command node.exe).Source
    $mesaStart.Arguments='"'+(Join-Path $PSScriptRoot 'mesa-dev-operacoes.js')+'"';$mesaStart.WorkingDirectory=Split-Path -Parent $PSScriptRoot
    $mesaStart.UseShellExecute=$false;$mesaStart.CreateNoWindow=$true;$mesaStart.RedirectStandardInput=$true;$mesaStart.RedirectStandardOutput=$true;$mesaStart.RedirectStandardError=$true
    $mesaStart.EnvironmentVariables.Clear()
    foreach($mesaKey in @('PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','LOCALAPPDATA')){$mesaValue=[Environment]::GetEnvironmentVariable($mesaKey,'Process');if($mesaValue){$mesaStart.EnvironmentVariables[$mesaKey]=$mesaValue}}
    $mesaProcess=New-Object Diagnostics.Process;$mesaProcess.StartInfo=$mesaStart;[void]$mesaProcess.Start()
    $mesaOut=$mesaProcess.StandardOutput.ReadToEndAsync();$mesaErr=$mesaProcess.StandardError.ReadToEndAsync()
    $mesaPayload=@{confirmacao='AUTORIZO_MESA_332D_NO_DEV';acao=$Acao;pasta=$Pasta;senha=$mesaPass.Text}|ConvertTo-Json -Compress
    $mesaBytes=[Text.Encoding]::UTF8.GetBytes($mesaPayload)
    try{$mesaProcess.StandardInput.BaseStream.Write($mesaBytes,0,$mesaBytes.Length);$mesaProcess.StandardInput.Close()}finally{[Array]::Clear($mesaBytes,0,$mesaBytes.Length);$mesaPass.Clear();$mesaPayload=$null;$mesaForm.Dispose()}
    $mesaProcess.WaitForExit();$mesaExit=$mesaProcess.ExitCode;$mesaProcess.Dispose();exit $mesaExit
}finally{$mesaForm.Dispose()}
