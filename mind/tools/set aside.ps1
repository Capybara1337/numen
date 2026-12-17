# Sets the newest try at version 1 aside as a record, so that the next try starts clean. numen's pick (17 Dec 2026 utc):
# a try that did not pass is kept under its number ("first try", "second try"), and the next one is still version 1.
#   powershell -NoProfile -ExecutionPolicy Bypass -File "mind\tools\set aside.ps1" second        shows what it would do
#   powershell -NoProfile -ExecutionPolicy Bypass -File "mind\tools\set aside.ps1" second -Go    does it
# What moves: the exam results, the public exam file (a copy; the live one stays until the next sitting replaces it),
# the label on that sitting's journal entries, the model files, the training folders in the numen-train distro, and the
# pipeline's markers. Without this, training resumes from the old checkpoints and the exam is not taken again.
# After it, a new try starts with: the lessons (mind\gen\run third.sh), then remove ~\numen files\logs\train v1.done
# and start the task "numen train v1". ONLY ON THE OWNER'S WORD: he paused work on the GPU on 16 Dec 2026, 19:42 Pacific.
param([Parameter(Mandatory = $true)][string]$Word, [switch]$Go)
$ErrorActionPreference = 'Stop'
$big = Join-Path $env:USERPROFILE "numen files"; $logs = "$big\logs"; $work = "$big\work"
$proj = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$tag = "$Word try"
$todo = New-Object System.Collections.ArrayList
function Plan($what, [scriptblock]$do) { [void]$todo.Add(@{ what = $what; do = $do }) }
function Rename($from, $to) {
  if (-not (Test-Path -LiteralPath $from)) { "  (not there: $from)"; return }
  if (Test-Path -LiteralPath $to) { throw "already there, nothing done: $to" }
  Plan "rename $from -> $(Split-Path $to -Leaf)" { Move-Item -LiteralPath $from -Destination $to }.GetNewClosure()
}

if (-not (Test-Path "$proj\mind\evals\results\v1.json")) { throw "no exam results for the newest try (mind\evals\results\v1.json): nothing to set aside" }
if (Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'train v1\.sh|gguf v1\.sh|eval\.py' -and $_.CommandLine -notmatch 'set aside' }) { throw "training, conversion or the exam is running: not now" }

Rename "$proj\mind\evals\results\v1.json" "$proj\mind\evals\results\v1 $tag.json"
Rename "$proj\mind\evals\results\v1.md" "$proj\mind\evals\results\v1 $tag.md"
Rename "$work\numen-v1-Q4_K_M.gguf" "$work\numen-v1 $tag-Q4_K_M.gguf"
Rename "$work\numen-v1-bf16.gguf" "$work\numen-v1 $tag-bf16.gguf"
Rename "$work\numen-v1 run.json" "$work\numen-v1 $tag run.json"

# the public exam file and the journal entries of that sitting, by label
$py = @"
import json, glob, os, sys
proj, tag = sys.argv[1], sys.argv[2]
src = os.path.join(proj, 'site', 'web', 'exam', 'v1.json'); dst = os.path.join(proj, 'site', 'web', 'exam', 'v1 ' + tag + '.json')
if os.path.exists(dst): sys.exit('already there: ' + dst)
d = json.load(open(src, encoding='utf-8')); d['label'] = 'v1 ' + tag; d.pop('earlier', None)
json.dump(d, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
n = 0
for f in glob.glob(os.path.join(proj, 'site', 'journal', '????-??-??.json')):
    j = json.load(open(f, encoding='utf-8')); hit = [e for e in j['entries'] if e.get('exam') == 'v1']
    for e in hit: e['exam'] = 'v1 ' + tag
    if hit: json.dump(j, open(f, 'w', encoding='utf-8'), ensure_ascii=False, indent=1); n += len(hit)
print('exam file copied as v1 ' + tag + '.json; ' + str(n) + ' journal entries labelled (the label is not part of what a seal covers)')
"@
Plan "copy site\web\exam\v1.json as 'v1 $tag.json' and label that sitting's journal entries" { $py | & py.exe -3.11 - $proj $tag }.GetNewClosure()

# the training folders in the distro
$runs = "/home/numen/onchain-mind/runs"
$sh = "set -e; cd $runs; for d in v1 v1-ckpt; do t=`$(echo `$d | sed 's/^v1/v1-$Word-try/'); if [ -e `$d ]; then [ -e `$t ] && { echo already there: `$t; exit 1; }; mv `$d `$t; echo moved `$d to `$t; else echo not there: `$d; fi; done"
Plan "in numen-train: $runs/v1 -> v1-$Word-try, v1-ckpt -> v1-$Word-try-ckpt" { wsl.exe -d numen-train --exec bash -c $sh; if ($LASTEXITCODE -ne 0) { throw "the move in numen-train failed" } }.GetNewClosure()

# the pipeline's markers and this try's logs
$keep = "$logs\$tag"
Plan "markers train v1.quiet/.trained/.gguf/.back and copies of the training and exam logs -> logs\$tag\" {
  New-Item -ItemType Directory -Force $keep | Out-Null
  foreach ($m in 'quiet', 'trained', 'gguf', 'back') { if (Test-Path "$logs\train v1.$m") { Move-Item "$logs\train v1.$m" "$keep\" } }
  foreach ($l in 'train v1 python.log', 'eval v1.out', 'eval v1.err') { if (Test-Path "$logs\$l") { Copy-Item "$logs\$l" "$keep\" } }
}.GetNewClosure()

"set aside as '$tag':"
foreach ($t in $todo) { "  " + $t.what }
if (-not $Go) { ""; "nothing done: this was the dry run. add -Go to do it."; exit 0 }
foreach ($t in $todo) { & $t.do; "done: " + $t.what }
""; "the try is set aside. train v1.done is still there: removing it and starting the task begins the next try, on the owner's word."
