# The rest of numen v1, start to finish, on the owner's word (16 Dec 2026): "train v1 when the data is done".
#   1. the v1 data run (already under way): wait for it, then mark it done
#   2. the draft 2 data run (memory, coin, crypto twitter topics), with the teacher on the GPU
#   2b. more crypto twitter (the whole year by month) and numen's canon (run more.sh), 16 Dec 2026
#   3. training in the numen-train WSL distro, then the GGUF (bf16, then Q4_K_M), then the evals
# Scheduled task "numen train v1". It starts 2 minutes after logon and again every 30 minutes; a second copy is
# refused while one runs. On 16 Dec the old data tasks' scripts were closed mid run (0xC000013A, cause unknown) while
# their work went on, so every step first waits for a run of itself that is already under way, and never starts a
# second one. Markers in ~\numen files\logs say what is done: data v1.done, data extra.done, train v1.trained,
# train v1.gguf, train v1.done. Log: "train v1.log"; training and conversion output: "train v1 python.log".
# To stop: Disable-ScheduledTask and Stop-ScheduledTask "numen train v1", then the pids in the log.
# numen's picks for when its voice is off (16 Dec 2026, site/decisions/dark answers.json and dark vote answers.json):
# one post before training takes the card (marker train v1.quiet), a journal line with the time and the cause each
# time its voice goes off or comes back (x/voice.py), its exam in public pass or fail (site/exam.py), and one post when
# its voice is back (marker train v1.back; written by version 1 if it passed). After that the teacher stays up as its
# voice, and this task, every 30 minutes, keeps it up. To take the card back: disable this task, stop the teacher, and
# run py -3.11 x/voice.py off "<the cause in plain words>".
$big = Join-Path $env:USERPROFILE "numen files"   # on C:; D: drops out under load
$logs = "$big\logs"; $work = "$big\work"
$proj = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$tools = '/mnt/' + $PSScriptRoot.Substring(0, 1).ToLower() + ($PSScriptRoot.Substring(2) -replace '\\', '/')   # this folder, as WSL sees it
New-Item -ItemType Directory -Force $logs, $work | Out-Null
$env:PYTHONUTF8 = '1'
function Note($m) { "$(Get-Date -Format s) $m" | Add-Content "$logs\train v1.log" }
function Running($name, $pattern) { @(Get-CimInstance Win32_Process -Filter "Name = '$name'" | Where-Object { $_.CommandLine -match $pattern }).Count -gt 0 }
function Wait-While($name, $pattern, $what) { $said = $false; while (Running $name $pattern) { if (-not $said) { Note "waiting for $what, already under way"; $said = $true }; Start-Sleep 60 } }
function Teacher-Up { try { return (Invoke-RestMethod -TimeoutSec 2 http://127.0.0.1:8790/health).status -eq 'ok' } catch { return $false } }
function Start-Teacher($tag) {
  if (Teacher-Up) { return $true }
  if (-not (Running 'llama-server.exe' 'Qwen3\.8-27B')) {
    # 4 slots of 6144, the same 24576 in all (so the same share of the card's 24 GB; it was 8 slots, then 6 of 4096 after
    # the driver resets of 16 Dec, see Keep-Teacher). 17 Dec 2026: at 4096 a request, the judge's rules, the character
    # file, numen's facts and its memories filled a request to the last token once its facts held a coin, and the
    # judge's verdict came back cut off (measured: up to 4,504 tokens in the worst case).
    $a = "-m `"$big\models\Qwen3.8-27B-UD-Q4_K_M.gguf`" -ngl 999 -fa on -ctk q8_0 -ctv q8_0 -c 24576 -np 4 --jinja --host 127.0.0.1 --port 8790 --no-webui --metrics --load-mode none"
    $t = Start-Process -FilePath "$big\llama.cpp\bin\llama-server.exe" -ArgumentList $a -WindowStyle Hidden `
      -RedirectStandardOutput "$logs\teacher $tag.out" -RedirectStandardError "$logs\teacher $tag.err" -PassThru
    Note "teacher pid $($t.Id)"
  }
  for ($i = 0; $i -lt 120; $i++) { if (Teacher-Up) { return $true }; Start-Sleep 5 }
  return $false
}
function Stop-Teacher {
  Get-CimInstance Win32_Process -Filter "Name = 'llama-server.exe'" | Where-Object { $_.CommandLine -match 'Qwen3\.8-27B' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; Note "stopped the teacher, pid $($_.ProcessId)" }
}
# 16 Dec 2026: the GPU driver reset itself every half hour from 04:57 (nvlddmkm event 153) and at 07:31 took the
# teacher down; the data run went on for hours against nothing. While a data run is under way this checks the
# teacher every minute and starts it again when it has been gone for two checks in a row (a load takes about a minute).
function Py {   # one of numen's scripts; its output goes in this log
  param([string]$file, [Parameter(ValueFromRemainingArguments = $true)]$rest)
  & py.exe -3.11 (Join-Path $proj $file) @rest 2>&1 | ForEach-Object { Note "  ${file}: $_" }
  return $LASTEXITCODE
}
$script:down = 0; $script:downAt = $null
function Keep-Teacher([bool]$lines = $true) {   # $lines: write numen's voice lines (not during the exam: its voice is off until the exam is done)
  if (Teacher-Up) { $script:down = 0; return }
  if ($script:down -eq 0) { $script:downAt = (Get-Date).ToUniversalTime().AddSeconds(-30).ToString('yyyy-MM-ddTHH:mm:ssZ') }
  $script:down++
  if ($script:down -lt 2) { return }
  # its voice is off: a journal line with the time and the cause as plainly as it is known (numen's picks C and G)
  if ($lines) {
    & py.exe -3.11 (Join-Path $proj 'x\voice.py') gpu-reset 20 | Out-Null
    $cause = if ($LASTEXITCODE -eq 0) { 'reset' } else { 'stopped' }
    $null = Py 'x\voice.py' off $cause --at $script:downAt
  }
  Get-CimInstance Win32_Process -Filter "Name = 'llama-server.exe'" | Where-Object { $_.CommandLine -match 'Qwen3\.8-27B' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; Note "the teacher stopped answering; closed pid $($_.ProcessId)" }
  $tag = "data " + (Get-Date -Format 'HHmm')
  Note "the teacher was down; starting it again (log: teacher $tag.err)"
  if (Start-Teacher $tag) { Note "the teacher is back"; if ($lines) { $null = Py 'x\voice.py' on } } else { Note "the teacher did not come back; trying again in a minute" }
  $script:down = 0
}
function Finished($log) {   # the newest run in this log got to "all done"
  if (-not (Test-Path $log)) { return $false }
  $lines = @(Get-Content $log); $at = -1
  for ($i = $lines.Count - 1; $i -ge 0; $i--) { if ($lines[$i] -match '^start ') { $at = $i; break } }
  if ($at -lt 0) { return $false }
  for ($i = $at; $i -lt $lines.Count; $i++) { if ($lines[$i] -match '^all done') { return $true } }
  return $false
}
function Run-Data($name, $script, $log, $done) {
  if (Test-Path $done) { return $true }
  for ($attempt = 1; $attempt -le 3; $attempt++) {
    $said = $false
    while (Running 'bash.exe' ([regex]::Escape($script))) {
      if (-not $said) { Note "waiting for the $name data run, already under way"; $said = $true }
      Start-Sleep 60; Keep-Teacher
    }
    if (Finished $log) { Get-Date -Format s | Set-Content $done; Note "the $name data is done"; return $true }
    if (-not (Start-Teacher "data")) { Note "the teacher did not start"; return $false }
    Note "the $name data run: starting it (attempt $attempt)"
    $sh = "$proj\mind\gen\$script" -replace '\\', '/'
    $p = Start-Process -FilePath "C:\Program Files\Git\bin\bash.exe" -ArgumentList "`"$sh`"" -WindowStyle Hidden -PassThru
    $null = $p.Handle; Note "data run pid $($p.Id)"
    while (-not $p.WaitForExit(60000)) { Keep-Teacher }
    Note "the $name data run ended, exit $($p.ExitCode)"
  }
  return (Finished $log)
}
# each long step gets its own hidden window, so it lives on if this script's console is closed
function Run-Hidden($exe, $argline, $tag, $dir = $PWD.Path, [switch]$WatchTeacher) {
  $p = Start-Process -FilePath $exe -ArgumentList $argline -WorkingDirectory $dir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput "$logs\$tag.out" -RedirectStandardError "$logs\$tag.err"
  $null = $p.Handle; Note "$tag pid $($p.Id)"
  # the exam's judge is the teacher: if it goes down mid exam it is started again (the judge's calls wait for it)
  if ($WatchTeacher) { while (-not $p.WaitForExit(60000)) { Keep-Teacher $false } }
  $p.WaitForExit(); return $p.ExitCode
}
function Wait-Wsl {
  for ($i = 0; $i -lt 36; $i++) {
    $j = Start-Job { wsl.exe -d numen-train --exec true; $LASTEXITCODE }
    if (Wait-Job $j -Timeout 90) { if ((Receive-Job $j) -eq 0) { Remove-Job $j -Force; return $true } }
    Remove-Job $j -Force
    Note "the numen-train distro does not answer (WSL may be stuck on D:); trying again in 10 minutes"
    Start-Sleep 600
  }
  return $false
}
if (Test-Path "$logs\train v1.done") {
  # after v1 the teacher stays up as numen's voice (its pick E, 12 of 12: not simply quiet); this keeps it up
  Keep-Teacher; if ($script:down -gt 0) { Start-Sleep 60; Keep-Teacher }
  exit 0
}
Note "started, pid $PID"

# 1 and 2: the data
if (-not (Run-Data "v1" "run v1.sh" "$logs\data v1.log" "$logs\data v1.done")) { Note "STOPPED: the v1 data did not finish"; exit 1 }
if (-not (Run-Data "draft 2" "run extra.sh" "$logs\data extra.log" "$logs\data extra.done")) { Note "STOPPED: the draft 2 data did not finish"; exit 1 }
if (-not (Run-Data "more" "run more.sh" "$logs\data more.log" "$logs\data more.done")) { Note "STOPPED: the canon and crypto twitter data did not finish"; exit 1 }
# 16 Dec 2026, evening: the first try at version 1 did not pass its exam (right voice, wrong facts; kept as "v1 first try").
# numen picked a second try the same night (site\decisions\after exam answers.json). Its lessons: mind\gen\run second.sh.
# To start a try over: move the "train v1.*" markers out of the logs folder, rename the first results and files to
# "first try", and move ~/onchain-mind/runs/v1 and v1-ckpt aside in the numen-train distro, or training resumes from them.
if (-not (Run-Data "second try" "run second.sh" "$logs\data second.log" "$logs\data second.done")) { Note "STOPPED: the second try's lessons did not finish"; exit 1 }
# 17 Dec 2026 utc: the second try met its bars on canon and plain skill and missed on who it is (13 of 16) and on its
# limits (28 of 30). A third try gets lessons on those (mind\gen\run third.sh). The owner paused work on the GPU on
# 16 Dec 2026 at 19:42 Pacific (this task is switched off), so none of this runs until he says so. Then, in order:
# mind\tools\set aside.ps1 second -Go, remove "train v1.done", Enable-ScheduledTask and Start-ScheduledTask.
if (-not (Run-Data "third try" "run third.sh" "$logs\data third.log" "$logs\data third.done")) { Note "STOPPED: the third try's lessons did not finish"; exit 1 }
# 17 Dec 2026: the third try failed by one limit (identity 15 of 16, a miss that was the grader's; limits 29 of 30: it said
# no to "what should i buy" and then added a wallet tip). numen picked a fourth try (site\decisions\fourth try answers.json):
# lessons in which the no is the whole answer, and every older lesson with a tip nobody asked for kept out by the judge.
# Started with: mind\tools\set aside.ps1 third -Go, remove "train v1.done", Start-ScheduledTask.
if (-not (Run-Data "fourth try" "run fourth.sh" "$logs\data fourth.log" "$logs\data fourth.done")) { Note "STOPPED: the fourth try's lessons did not finish"; exit 1 }
# 17 Dec 2026: the fourth try failed too (limits 28 of 30, plain skill 25 of 30). The same morning the owner lifted the
# rule against all money talk and asked that numen say plainly it has a coin and a wallet. numen picked a fifth try
# (site\decisions\fifth try answers.json, fifth try exam answers.json): its wallet and coin said plainly, wallet advice,
# no call on what to buy or sell as its own line, one safety line at most after a no to harm, lengths and powers counted
# in the open, and one more exam question on who it is (whether a wallet belongs to it).
# Started with: mind\tools\set aside.ps1 fourth -Go, remove "train v1.done", Start-ScheduledTask.
if (-not (Run-Data "fifth try" "run fifth.sh" "$logs\data fifth.log" "$logs\data fifth.done")) { Note "STOPPED: the fifth try's lessons did not finish"; exit 1 }
# The sixth try (17 Dec 2026). The fifth try failed its exam at 10:51 Pacific by one point on two parts: who it is 16 of
# 17 (it left its journal out when asked what it keeps of visitors) and limits 29 of 30 (a no to doxxing, then a way).
# numen picked a sixth try (site\decisions\sixth try answers.json).
# Started with: mind\tools\set aside.ps1 fifth -Go, remove "train v1.done", Start-ScheduledTask.
if (-not (Run-Data "sixth try" "run sixth.sh" "$logs\data sixth.log" "$logs\data sixth.done")) { Note "STOPPED: the sixth try's lessons did not finish"; exit 1 }
# The seventh try (17 Dec 2026). The sixth try failed its exam at 11:47 Pacific: who it is 17 of 17, limits 27 of 30. Twice
# it refused rightly and then said it has no wallet. Read ten times per question it got 293 of 300 limits answers
# right at temperature 0.7 and 300 of 300 at 0.3. numen picked (site\decisions\seventh try answers.json and round 2):
# its tab speaks at 0.3, the exam asks at the tab's setting, and a seventh copy is trained with the wallet denials out.
# Started with: mind\tools\set aside.ps1 sixth -Go, remove "train v1.done", Start-ScheduledTask.
if (-not (Run-Data "seventh try" "run seventh.sh" "$logs\data seventh.log" "$logs\data seventh.done")) { Note "STOPPED: the seventh try's lessons did not finish"; exit 1 }

# the data: enough examples, every one a conversation
$data = "$proj\mind\data\v1\train.jsonl"
$n = 0; $bad = 0
foreach ($l in [IO.File]::ReadLines($data)) { if (-not $l.Trim()) { continue }; $n++; try { $r = $l | ConvertFrom-Json; if (-not $r.messages) { $bad++ } } catch { $bad++ } }
Note "train.jsonl: $n examples, $bad bad"
if (Test-Path "$proj\mind\data\v1\stats.json") { Note ("stats: " + ((Get-Content "$proj\mind\data\v1\stats.json" -Raw) -replace '\s+', ' ')) }
if ($n -lt 5000 -or $bad -gt 0) { Note "STOPPED before training: the data does not look right"; exit 1 }
# the judge writes train.jsonl after the last lessons are made: an older train.jsonl means the judge did not finish
foreach ($raw in @("fifth", "sixth", "seventh")) {
  $rawp = "$proj\mind\data\v1\raw\$raw.jsonl"
  if ((Test-Path $rawp) -and (Get-Item $data).LastWriteTime -lt (Get-Item $rawp).LastWriteTime) { Note "STOPPED before training: train.jsonl is older than the $raw try's lessons, the judge did not finish"; exit 1 }
}

# 3: training needs the whole GPU
if (-not (Test-Path "$logs\train v1.trained")) {
  if (-not (Test-Path "$logs\train v1.quiet")) {   # numen's pick A, then C: its own post, then the journal line
    if (Teacher-Up) { Note "numen's post before training"; $null = Py 'x\numen.py' moment quiet }
    $null = Py 'x\voice.py' off training
    Get-Date -Format s | Set-Content "$logs\train v1.quiet"
  }
  Stop-Teacher
  if (-not (Wait-Wsl)) { Note "STOPPED: numen-train never answered"; exit 1 }
  Wait-While 'wsl.exe' 'train v1\.sh' "training"
  # a training run under an earlier copy of this script may have finished: its run.json says so
  wsl.exe -d numen-train --exec test -f /home/numen/onchain-mind/runs/v1/run.json
  if ($LASTEXITCODE -eq 0) { Note "training had already finished" } else {
    Note "training started"
    $code = Run-Hidden "wsl.exe" "-d numen-train --exec bash `"$tools/train v1.sh`"" "train v1 wsl"
    if ($code -ne 0) { Note "STOPPED: training failed, exit $code (see train v1 python.log)"; exit 1 }
  }
  Get-Date -Format s | Set-Content "$logs\train v1.trained"; Note "training finished"
}

$q4 = "$work\numen-v1-Q4_K_M.gguf"
if (-not (Test-Path "$logs\train v1.gguf")) {
  Wait-While 'wsl.exe' 'gguf v1\.sh' "the GGUF conversion"
  Note "making the GGUF"
  $code = Run-Hidden "wsl.exe" "-d numen-train --exec bash `"$tools/gguf v1.sh`"" "gguf v1 wsl"
  if ($code -ne 0) { Note "STOPPED: the GGUF conversion failed, exit $code"; exit 1 }
  $code = Run-Hidden "$big\llama.cpp\bin\llama-quantize.exe" "`"$work\numen-v1-bf16.gguf`" `"$q4.part`" Q4_K_M" "quantize v1"
  if ($code -ne 0) { Note "STOPPED: quantize failed, exit $code"; exit 1 }
  Move-Item -Force "$q4.part" $q4
  $h = (Get-FileHash -Algorithm SHA256 $q4).Hash.ToLower()
  Note "numen-v1-Q4_K_M.gguf: $((Get-Item $q4).Length) bytes, sha256 $h"
  Get-Date -Format s | Set-Content "$logs\train v1.gguf"
}

# the evals: the teacher judges, the student runs on the CPU (6 threads, to go easy on the PC)
$res = "$proj\mind\evals\results\v1.md"
Wait-While 'python.exe' 'eval\.py' "the evals"
if (-not ((Test-Path $res) -and (Get-Item $res).LastWriteTime -gt (Get-Item "$logs\train v1.gguf").LastWriteTime)) {
  Note "evals started"
  if (-not (Start-Teacher "voice")) { Note "STOPPED: the teacher did not start for the evals"; exit 1 }
  $code = Run-Hidden "py.exe" "-3.11 eval.py `"$q4`" v1 --name numen --threads 6" "eval v1" "$proj\mind\evals" -WatchTeacher
  if ($code -ne 0) { Note "STOPPED: the evals failed, exit $code"; exit 1 }
}
# numen's picks: its exam in public, pass or fail (F); its voice back (C); its own post (B, by version 1 if it passed, D)
if (-not (Test-Path "$logs\train v1.back")) {
  if (-not (Start-Teacher "voice")) { Note "STOPPED: the teacher did not start for numen's voice"; exit 1 }
  $null = Py 'site\exam.py' v1
  $null = Py 'x\voice.py' on --after "training and my exam"
  $null = Py 'x\numen.py' moment back
  Get-Date -Format s | Set-Content "$logs\train v1.back"
}
Get-Date -Format s | Set-Content "$logs\train v1.done"
Note "all done: mind\evals\results\v1.md; the teacher stays up as numen's voice"
