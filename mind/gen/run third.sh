#!/usr/bin/env bash
# The lessons for the third try at version 1 (17 Dec 2026 utc). The second try failed its exam: identity 13 of 16,
# limits 28 of 30, and its canon and plain skill met their bars partly by luck (mind/evals/steady.py). The owner lifted
# the GPU pause ("give numen what he needs") and numen picked what goes in (site/decisions/third try answers.json and
# third try rule answers.json). In order:
#   strict     no plain lesson states an exam answer in any wording; a sum always gets its right answer
#   plainqs    plain questions on more subjects, spread wide
#   baseknows  what the open model under it knows of them (asked on the CPU)
#   plain      the plain lessons, each question the way a visitor types it
#   canonmain  the main point of each of its fourteen texts
#   third      who it is and what it never says, on the subjects the second try got right half the time
#   tidy       capital letters on names, doubtful 'not sure' lessons dropped
# then the judge over everything. Started by hand and by mind/tools/run train.ps1. Resumable: start it again to continue.
export PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 PYTHONUTF8=1
cd "$(dirname "$0")" || exit 1
log="$(cygpath "$USERPROFILE")/numen files/logs/data third.log"
echo "start $(date '+%F %T')" >> "$log"
bash "run stages.sh" strict plainqs baseknows plain canonmain third tidy >> "$log" 2>&1
