#Requires -Version 5.1
param([string]$Relatorio)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class MesaCredentialWindow{[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int n);[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);}'
$mesaForm=New-Object Windows.Forms.Form
$mesaForm.Text='TaroMediunico - validacao MySQL isolada';$mesaForm.Size=New-Object Drawing.Size(580,285)
$mesaForm.StartPosition='CenterScreen';$mesaForm.TopMost=$true;$mesaForm.FormBorderStyle='FixedDialog';$mesaForm.MaximizeBox=$false
$mesaLabel=New-Object Windows.Forms.Label;$mesaLabel.Location=New-Object Drawing.Point(18,18);$mesaLabel.Size=New-Object Drawing.Size(530,50)
$mesaLabel.Text='Destino autorizado: 127.0.0.1:3307/taromediunico_mesa_validacao. Informe a credencial administrativa local. A senha nao sera gravada nem exibida em logs.'
$mesaUserLabel=New-Object Windows.Forms.Label;$mesaUserLabel.Location=New-Object Drawing.Point(18,85);$mesaUserLabel.Text='Conta MySQL:'
$mesaUser=New-Object Windows.Forms.TextBox;$mesaUser.Location=New-Object Drawing.Point(170,82);$mesaUser.Width=350;$mesaUser.Text='root'
$mesaPassLabel=New-Object Windows.Forms.Label;$mesaPassLabel.Location=New-Object Drawing.Point(18,125);$mesaPassLabel.Text='Senha (oculta):'
$mesaPass=New-Object Windows.Forms.TextBox;$mesaPass.Location=New-Object Drawing.Point(170,122);$mesaPass.Width=350;$mesaPass.UseSystemPasswordChar=$true
$mesaSubmit=New-Object Windows.Forms.Button;$mesaSubmit.Location=New-Object Drawing.Point(170,175);$mesaSubmit.Size=New-Object Drawing.Size(225,32);$mesaSubmit.Text='Executar no banco isolado';$mesaSubmit.DialogResult='OK'
$mesaCancel=New-Object Windows.Forms.Button;$mesaCancel.Location=New-Object Drawing.Point(405,175);$mesaCancel.Text='Cancelar';$mesaCancel.DialogResult='Cancel'
$mesaForm.Controls.AddRange(@($mesaLabel,$mesaUserLabel,$mesaUser,$mesaPassLabel,$mesaPass,$mesaSubmit,$mesaCancel));$mesaForm.AcceptButton=$mesaSubmit;$mesaForm.CancelButton=$mesaCancel
$mesaForm.Add_Shown({[void][MesaCredentialWindow]::ShowWindow($mesaForm.Handle,5);[void][MesaCredentialWindow]::SetForegroundWindow($mesaForm.Handle);$mesaPass.Focus()})
if($mesaForm.ShowDialog() -ne 'OK'){if($Relatorio){[IO.File]::WriteAllText($Relatorio,'{"resultado":"CANCELADO_LOCALMENTE","concluido":true}')};exit 1}
try {
    if(-not $Relatorio){$Relatorio=Join-Path ([IO.Path]::GetTempPath()) ('taro-mesa-mysql-'+[guid]::NewGuid().ToString()+'.json')}
    $mesaStart=New-Object Diagnostics.ProcessStartInfo
    $mesaStart.FileName=(Get-Command node.exe).Source;$mesaStart.Arguments='"'+(Join-Path $PSScriptRoot 'provisionar-mesa-mysql.js')+'"'
    $mesaStart.WorkingDirectory=Split-Path -Parent $PSScriptRoot;$mesaStart.UseShellExecute=$false;$mesaStart.CreateNoWindow=$true
    $mesaStart.RedirectStandardInput=$true;$mesaStart.RedirectStandardOutput=$true;$mesaStart.RedirectStandardError=$true
    $mesaStart.StandardOutputEncoding=[Text.Encoding]::UTF8;$mesaStart.StandardErrorEncoding=[Text.Encoding]::UTF8
    $mesaStart.EnvironmentVariables.Clear()
    foreach($mesaKey in @('PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','LOCALAPPDATA')){ $mesaValue=[Environment]::GetEnvironmentVariable($mesaKey,'Process');if($mesaValue){$mesaStart.EnvironmentVariables[$mesaKey]=$mesaValue} }
    $mesaProcess=New-Object Diagnostics.Process;$mesaProcess.StartInfo=$mesaStart;[void]$mesaProcess.Start()
    $mesaOut=$mesaProcess.StandardOutput.ReadToEndAsync();$mesaErr=$mesaProcess.StandardError.ReadToEndAsync()
    $mesaPayload=@{administrador=$mesaUser.Text;senhaAdministrador=$mesaPass.Text;confirmacao='AUTORIZO_MESA_VALIDACAO_332C';endpoint='127.0.0.1:3307/taromediunico_mesa_validacao';relatorio=$Relatorio}|ConvertTo-Json -Compress
    $mesaBytes=[Text.Encoding]::UTF8.GetBytes($mesaPayload)
    try{$mesaProcess.StandardInput.BaseStream.Write($mesaBytes,0,$mesaBytes.Length);$mesaProcess.StandardInput.Close()}finally{[Array]::Clear($mesaBytes,0,$mesaBytes.Length);$mesaPayload=$null;$mesaPass.Clear();$mesaForm.Dispose()}
    $mesaProcess.WaitForExit();$mesaExit=$mesaProcess.ExitCode;$mesaProcess.Dispose()
    [void][Windows.Forms.MessageBox]::Show(('Execucao encerrada. Relatorio sanitizado: '+$Relatorio),'TaroMediunico - MySQL isolado')
    exit $mesaExit
} catch {
    if($Relatorio -and -not(Test-Path -LiteralPath $Relatorio)){[IO.File]::WriteAllText($Relatorio,'{"resultado":"FALHA_ENTRADA_LOCAL","concluido":true}')}
    exit 1
} finally {if($mesaForm){$mesaForm.Dispose()}}
