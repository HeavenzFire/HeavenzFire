#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$TitleBase64,
    [Parameter(Mandatory = $true)]
    [string]$MessageBase64
)

$ErrorActionPreference = 'Stop'
try {
    $Title = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($TitleBase64))
    $Message = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($MessageBase64))
    $SafeTitle = [Security.SecurityElement]::Escape($Title)
    $SafeMessage = [Security.SecurityElement]::Escape($Message)
    [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
    [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
    $Xml = New-Object Windows.Data.Xml.Dom.XmlDocument
    $Xml.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$SafeTitle</text><text>$SafeMessage</text></binding></visual></toast>")
    $Toast = [Windows.UI.Notifications.ToastNotification]::new($Xml)
    $Notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Microsoft.Windows.PowerShell')
    $Notifier.Show($Toast)
    Write-Output 'TOAST_SUBMITTED'
} catch {
    [Console]::Error.WriteLine(('TOAST_FAILED: ' + $_.Exception.Message))
    exit 1
}
