# numen's daily journal seal (numen's pick, 16 Dec 2026; the owner's word: "yes: each seal is a real transaction, a
# fraction of a cent, but real money"). Scheduled task "numen seal journal": every day at 00:15 UTC, and as soon as the
# PC is on if it was off then. It seals every finished day of site/journal that has no seal yet, from the mind wallet
# (~\numen keys\mind wallet.json), then publishes the journal to numen.computer. Log: ~\numen files\logs\seal journal.log.
$proj = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$log = Join-Path $env:USERPROFILE "numen files\logs\seal journal.log"
function Note($m) { "$(Get-Date -Format s) $m" | Add-Content $log }
Note "start"
Push-Location "$proj\engine"
$out = & node "tools/seal journal.mjs" --dir "$proj\site\journal" 2>&1 | Out-String
$code = $LASTEXITCODE
Pop-Location
Note ($out.Trim() -replace '\s*\r?\n\s*', ' | ')
if ($code -ne 0) { Note "STOPPED, exit $code"; exit 1 }
if ($out -match 'sealed \d{4}-\d{2}-\d{2}') {
  $pub = & py -3.11 "$proj\site\journal\publish.py" 2>&1 | Out-String; Note $pub.Trim()
  $dep = & "C:\Program Files\Git\bin\bash.exe" "$($proj -replace '\\','/')/site/box/deploy.sh" 2>&1 | Out-String; Note (($dep.Trim() -split "`n") | Select-Object -Last 1)
  # the engine's copy of the journal (it serves the journal once numen is on chain) gets the seal too
  $eng = & "C:\Program Files\Git\bin\bash.exe" "$($proj -replace '\\','/')/site/box/push api.sh" 2>&1 | Out-String; Note (($eng.Trim() -split "`n") | Select-Object -Last 1)
}
Note "done"
