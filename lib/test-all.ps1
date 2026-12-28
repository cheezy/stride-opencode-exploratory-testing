# Top-level smoke-test runner for the stride-opencode-exploratory-testing bundle.
# PowerShell mirror of test-all.sh.
#
# Runs the structure check, the frontmatter check, the check of the agents' limits
# and the check of the installers, and exits non-zero if ANY of them fails — so it
# can gate a release. The last two have no PowerShell mirror: they run when bash is
# on PATH, the agents' one when python3 is there too, and are named as skipped when
# not. Offline, and writes in a temporary folder only. Resolves its sibling scripts
# relative to its own location, so it works from any CWD.
#
# Usage:  pwsh -File lib/test-all.ps1
# Exit code: 0 only when every check in every sub-script passes; 1 otherwise.

Set-StrictMode -Version Latest

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# Re-spawn the SAME interpreter that is running this runner, resolved by PID,
# rather than hardcoding `pwsh`. On a Windows host that only has Windows
# PowerShell 5.1 (powershell.exe, no pwsh on PATH) hardcoding `pwsh` would
# fail; both powershell.exe and pwsh.exe honor -NoProfile -File.
$Interpreter = (Get-Process -Id $PID).Path

$fail = 0

Write-Host '=== structure ==='
& $Interpreter -NoProfile -File (Join-Path $ScriptDir 'test-structure.ps1')
if ($LASTEXITCODE -ne 0) { $fail = 1 }

Write-Host ''
Write-Host '=== frontmatter ==='
& $Interpreter -NoProfile -File (Join-Path $ScriptDir 'test-frontmatter.ps1')
if ($LASTEXITCODE -ne 0) { $fail = 1 }

Write-Host ''
Write-Host '=== agent limits ==='
if ((Get-Command bash -ErrorAction SilentlyContinue) -and (Get-Command python3 -ErrorAction SilentlyContinue)) {
    & bash (Join-Path $ScriptDir 'test-agents.sh')
    if ($LASTEXITCODE -ne 0) { $fail = 1 }
} else {
    Write-Host 'skipped: test-agents.sh needs bash and python3 on PATH'
}

Write-Host ''
Write-Host '=== installers ==='
if (Get-Command bash -ErrorAction SilentlyContinue) {
    & bash (Join-Path $ScriptDir 'test-install.sh')
    if ($LASTEXITCODE -ne 0) { $fail = 1 }
} else {
    Write-Host 'skipped: test-install.sh needs bash on PATH'
}

Write-Host ''
Write-Host '========================='
if ($fail -ne 0) {
    Write-Host 'SMOKE TEST FAILED'
    exit 1
}
Write-Host 'ALL SMOKE TESTS PASSED'
exit 0
