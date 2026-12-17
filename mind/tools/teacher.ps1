# Starts the teacher model in llama-server on 127.0.0.1:8790 (Windows, CUDA).
# Usage: powershell -File teacher.ps1 <model file name in ~\numen files\models> [parallel slots] [context per slot] [extra args...]
# The KV cache is kept at 8 bits so the model and 8 slots fit beside what Windows already holds in VRAM.
param([string]$Model, [int]$Slots = 8, [int]$PerSlot = 4096, [Parameter(ValueFromRemainingArguments = $true)][string[]]$Extra)
$big = Join-Path $env:USERPROFILE "numen files"   # on C: since 15 Dec 2026; D: drops out under load
$bin = "$big\llama.cpp\bin\llama-server.exe"
$path = Join-Path "$big\models" $Model
$ctx = $Slots * $PerSlot
& $bin -m $path -ngl 999 -fa on -ctk q8_0 -ctv q8_0 -c $ctx -np $Slots --jinja --host 127.0.0.1 --port 8790 --no-webui --metrics @Extra
