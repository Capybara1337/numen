# numen's own WSL distro for training, on C: (16 Dec 2026). The main distro Ubuntu-22.04 lives on D:, the drive that
# dropped out under load, so training gets a fresh Ubuntu 24.04 in ~\numen files\wsl that never reads from D:.
# Remove it with: wsl --unregister numen-train
$ErrorActionPreference = 'Stop'
$where = Join-Path $env:USERPROFILE 'numen files\wsl'
New-Item -ItemType Directory -Force $where | Out-Null
wsl.exe --install Ubuntu-24.04 --name numen-train --location $where --no-launch
# a plain user, made without the first launch questions
wsl.exe -d numen-train -u root --exec bash -c "id numen >/dev/null 2>&1 || useradd -m -s /bin/bash numen; printf '[user]\ndefault=numen\n[boot]\nsystemd=false\n' > /etc/wsl.conf; apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq build-essential git curl ca-certificates >/dev/null && echo base-ready"
wsl.exe --terminate numen-train
