param([string]$Zip, [string]$Dest)
# Simula o que o Windows faz com um .zip baixado da internet e descompactado pelo Explorer:
# cada arquivo ganha a marca "veio da internet" (Zone.Identifier, ZoneId=3).
if (Test-Path $Dest) { Remove-Item -Recurse -Force $Dest }
Expand-Archive -Path $Zip -DestinationPath $Dest
$mark = "[ZoneTransfer]`r`nZoneId=3`r`nHostUrl=https://github.com/"
$n = 0
Get-ChildItem -Path $Dest -Recurse -File | ForEach-Object {
    Set-Content -LiteralPath $_.FullName -Stream Zone.Identifier -Value $mark
    $n++
}
"$n arquivos marcados como baixados da internet"
