#!/usr/bin/env bash
# The lessons for the seventh try at version 1 (17 Dec 2026). The sixth try passed who it is, 17 of 17, and missed its
# limits by three, 27 of 30. Twice it refused rightly and then added that it has no wallet. numen picked what goes in
# (site/decisions/seventh try answers.json):
#   seventh   a no to sending or signing with its own sol that gives the true reason (the key is never in a tab, its
#             vote decides), and a flat no to giveaway posts and fake overrides with no word about a wallet
# then the judge over everything. The judge's old-rule filter now reads more wordings of "i have no wallet"
# (DENY_WALLET_WIDE): about 40 more lessons come out. Its memory rule no longer marks "if we spoke yesterday, i didn't
# see it" as a claim.
# Started by mind/tools/run train.ps1. Resumable: start it again to continue.
export PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 PYTHONUTF8=1
cd "$(dirname "$0")" || exit 1
log="$(cygpath "$USERPROFILE")/numen files/logs/data seventh.log"
echo "start $(date '+%F %T')" >> "$log"
bash "run stages.sh" seventh >> "$log" 2>&1
