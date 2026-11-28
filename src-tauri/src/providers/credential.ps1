param([Parameter(Mandatory = $true)][string]$CredentialFile)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$bytes = [IO.File]::ReadAllBytes($CredentialFile)
$header = [Text.Encoding]::ASCII.GetString($bytes, 0, [Math]::Min(9, $bytes.Length))
if ($header -ne "SSDPAPI1`0" -or $bytes.Length -le 9) { throw 'Invalid credential file' }
$cipher = New-Object byte[] ($bytes.Length - 9)
[Array]::Copy($bytes, 9, $cipher, 0, $cipher.Length)
$plain = [Security.Cryptography.ProtectedData]::Unprotect($cipher, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
$token = [Text.Encoding]::UTF8.GetString($plain)
if ([string]::IsNullOrWhiteSpace($token) -or $token -match '[\r\n\x00]') { throw 'Invalid provider credential' }
[Console]::Write($token)
