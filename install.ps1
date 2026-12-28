<#
.SYNOPSIS
    Install the Stride exploratory-testing bundle for OpenCode.

.DESCRIPTION
    Copies the skills, commands and agents into the OpenCode discovery paths, and
    AGENTS.md to the root. The tests in lib\ and the examples in fixtures\ stay in
    the repository. By default installs project-local into .\.opencode\ ; use
    -Global to install into $env:XDG_CONFIG_HOME\opencode\ when that variable
    holds an absolute path, else into .config\opencode\ in the home folder.

    There is NO plugin to install — exploratory testing has no lifecycle hooks,
    so there is no "plugin" entry to add to opencode.json.

.PARAMETER Global
    Install into the global folder instead of .\.opencode\ .

.PARAMETER Help
    Print usage information and exit.

.EXAMPLE
    .\install.ps1

    Installs project-local into .\.opencode\ .

.EXAMPLE
    .\install.ps1 -Global

    Installs into $env:XDG_CONFIG_HOME\opencode\, or .config\opencode\ in the home folder.
#>

[CmdletBinding()]
param(
    [switch]$Global,
    [switch]$Help
)

$ErrorActionPreference = 'Stop'

$Repo = 'https://github.com/cheezy/stride-opencode-exploratory-testing.git'

if ($Help) {
    Write-Host 'Usage: install.ps1 [-Global]'
    Write-Host ''
    Write-Host '  (default)   Install project-local into .\.opencode\'
    Write-Host '  -Global     Install into $env:XDG_CONFIG_HOME\opencode\ when that variable holds'
    Write-Host '              an absolute path, else into .config\opencode\ in the home folder'
    return
}

$OnWindows = [System.IO.Path]::DirectorySeparatorChar -eq [char]'\'
$UserHome = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
$Ignored = $false
if ($Global) {
    # The folder OpenCode reads its global settings from. The XDG rule: an unset,
    # empty or relative XDG_CONFIG_HOME means .config in the home folder. OpenCode
    # itself uses a relative one as it is, so a note says so at the end.
    # IsPathRooted also takes \folder and C:folder, which are relative on Windows.
    # Mirrors install.sh.
    $Absolute = if ($OnWindows) { '^([A-Za-z]:[\\/]|\\\\)' } else { '^/' }
    if ($env:XDG_CONFIG_HOME -match $Absolute) {
        $ConfigHome = $env:XDG_CONFIG_HOME
    } elseif ($UserHome) {
        $Ignored = [bool]$env:XDG_CONFIG_HOME
        $ConfigHome = Join-Path $UserHome '.config'
    } else {
        throw 'install.ps1: cannot locate the home directory'
    }
    # Elsewhere a backslash is a character of a name, and PowerShell would turn it into a slash.
    if (-not $OnWindows -and $ConfigHome.Contains('\')) {
        throw "$ConfigHome holds a character that the agents' rules cannot carry; install elsewhere."
    }
    # The system follows a link before it takes a .., and OpenCode does not.
    if ($ConfigHome -match $(if ($OnWindows) { '(^|[\\/])\.\.([\\/]|$)' } else { '(^|/)\.\.(/|$)' })) {
        throw "$ConfigHome holds a .., which can lead OpenCode to another folder; name the folder without it."
    }
    $OcDir   = Join-Path $ConfigHome 'opencode'
    $RootDir = $OcDir
    Write-Host "Installing Stride Exploratory Testing for OpenCode into $OcDir (global)..."
} else {
    $OcDir   = Join-Path (Get-Location).ProviderPath '.opencode'
    $RootDir = (Get-Location).ProviderPath
    Write-Host 'Installing Stride Exploratory Testing for OpenCode into .opencode\ (project-local)...'
}

# A symbolic link or a junction, but not a file that OneDrive keeps in the cloud,
# which is a reparse point too.
function Test-Link($Item) {
    return $null -ne $Item -and @('SymbolicLink', 'Junction') -contains $Item.LinkType
}

$DestAgents = Join-Path $RootDir 'AGENTS.md'

# These may be links, but what is there has to be a folder, or a file in the case
# of AGENTS.md. Looked at before anything is made, so that none of these stops an
# install half way. Get-Item finds a link that leads nowhere. Test-Path may call
# such a link a file, so AGENTS.md is opened instead. Mirrors install.sh.
foreach ($path in @($OcDir, (Join-Path $OcDir 'skills'), (Join-Path $OcDir 'commands'), (Join-Path $OcDir 'agents'), $DestAgents)) {
    if (-not (Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue)) { continue }
    if ($path -eq $DestAgents) {
        try { [System.IO.File]::Open($path, 'Open', 'ReadWrite').Dispose() }
        catch { throw "$path is not a file that can be read and written; move it away and re-run the installer." }
    } elseif (-not (Test-Path -LiteralPath $path -PathType Container)) {
        throw "$path is not a folder; move it away and re-run the installer."
    }
}

# Every path is a literal one: a [ in it is no wildcard. Copies what is in a
# folder of the bundle, not the folder, into one that may already exist.
function Copy-Folder([string]$Name, [string]$Dest) {
    New-Item -ItemType Directory -Force -Path $Dest | Out-Null
    foreach ($item in @(Get-ChildItem -Force -LiteralPath (Join-Path $Src $Name))) {
        Copy-Item -LiteralPath $item.FullName -Destination $Dest -Recurse -Force
    }
}

# The folder behind every link and . in a path, which is where OpenCode may say a
# file is. Windows PowerShell 5.1 cannot tell, and there the path stays as it is.
function Get-RealPath([string]$Path) {
    $Path = [System.IO.Path]::GetFullPath($Path)
    $root = [System.IO.Path]::GetPathRoot($Path)
    $real = $root
    foreach ($name in $Path.Substring($root.Length).Split([char[]]'\/', [System.StringSplitOptions]::RemoveEmptyEntries)) {
        $real = Join-Path $real $name
        $item = Get-Item -LiteralPath $real -Force -ErrorAction SilentlyContinue
        if ((Test-Link $item) -and ($item | Get-Member -Name ResolveLinkTarget)) {
            $real = Get-RealPath $item.ResolveLinkTarget($true).FullName
        }
    }
    return $real
}

# Source: this script's directory if it holds the bundle, else a clone.
$Src = $PSScriptRoot
$Cleanup = $null
if (-not $Src -or -not (Test-Path -LiteralPath (Join-Path $Src 'agents/explorer.md')) -or
    -not (Test-Path -LiteralPath (Join-Path $Src 'skills/chartering'))) {
    $Cleanup = Join-Path ([System.IO.Path]::GetTempPath()) ([System.IO.Path]::GetRandomFileName())
    New-Item -ItemType Directory -Force -Path $Cleanup | Out-Null
    Write-Host "Downloading from $Repo..."
    $Src = Join-Path $Cleanup 'stride-opencode-exploratory-testing'
    git clone --quiet --depth 1 $Repo $Src
}

try {
    # After a global install the agents may read their skills' files because their
    # rules name the folder. The files name ~/.config/opencode, so the folder that
    # is really used has to be written into them, and the one behind it too when a
    # link leads there. A project install needs none of this. Mirrors install.sh.
    New-Item -ItemType Directory -Force -Path $OcDir | Out-Null
    $SkillDirs = @()
    if ($Global) {
        $Skills = Join-Path $OcDir 'skills'
        $Real = Get-RealPath $Skills
        $Named = '~/.config/opencode/skills'
        if (-not $UserHome -or $OcDir -cne (Join-Path (Join-Path $UserHome '.config') 'opencode')) { $Named = $Skills; $SkillDirs = @($Named) }
        if ($Real -cne $Skills) { $SkillDirs = @($Named, $Real) }
        # OpenCode writes a path with forward slashes in a rule, on Windows too.
        if ($OnWindows) { $SkillDirs = @($SkillDirs | ForEach-Object { $_ -replace '\\', '/' }) }
        foreach ($dir in $SkillDirs) {
            if ($dir -match '[\x00-\x1f\x7f"\\*?]') {
                throw "$dir holds a character that the agents' rules cannot carry; install elsewhere."
            }
        }
    }

    # Every name the copy below creates must be absent, or the same kind of item
    # as its source, and never a link: Copy-Item writes through a link at a
    # destination name, and a file where a folder goes (or the reverse) stops the
    # copy part way. Only the top-level skills\, commands\ and agents\ folders are
    # followed when linked, as a linked settings folder is. Mirrors install.sh.
    $Folders = @('skills', 'commands', 'agents')
    foreach ($d in $Folders) {
        foreach ($rel in @(Get-ChildItem -LiteralPath (Join-Path $Src $d) -Recurse -Force -Name)) {
            $dest = Join-Path (Join-Path $OcDir $d) $rel
            $item = Get-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue
            if (-not $item) { continue }
            $srcIsDir = Test-Path -LiteralPath (Join-Path (Join-Path $Src $d) $rel) -PathType Container
            if ((Test-Link $item) -or ($item.PSIsContainer -ne $srcIsDir)) {
                throw "$dest is a link, or not the kind of item the installer puts there; remove it and re-run the installer."
            }
        }
    }

    foreach ($d in $Folders) { Copy-Folder $d (Join-Path $OcDir $d) }
    if ($SkillDirs) {
        $From = '    "~/.config/opencode/skills/'
        foreach ($f in @(Get-ChildItem -LiteralPath (Join-Path $Src 'agents') -Filter '*.md')) {
            $lines = foreach ($line in [System.IO.File]::ReadAllText($f.FullName).Split("`n")) {
                if ($line.StartsWith($From, [System.StringComparison]::Ordinal)) {
                    foreach ($dir in $SkillDirs) { '    "' + $dir + '/' + $line.Substring($From.Length) }
                } else { $line }
            }
            [System.IO.File]::WriteAllText((Join-Path (Join-Path $OcDir 'agents') $f.Name), ($lines -join "`n"), (New-Object System.Text.UTF8Encoding $false))
        }
    }

    # With XDG_CONFIG_HOME set, OpenCode does not read .config\opencode in the home
    # folder, where older installers always wrote. Leave such an install alone and
    # name it once, but not what is in a folder that a link makes the same as the
    # new install's, which only a file in it can tell.
    $IsSameFolder = {
        param([string]$New, [string]$Old)
        $probe = '.stride-exploratory-testing-' + [System.Guid]::NewGuid().ToString('N')
        [System.IO.File]::WriteAllText((Join-Path $New $probe), '')
        try { Test-Path -LiteralPath (Join-Path $Old $probe) }
        finally { Remove-Item -LiteralPath (Join-Path $New $probe) -Force }
    }
    $OldGlobal = @()
    $SharedIn = @($OcDir)
    $DefaultGlobal = if ($Global -and $UserHome) { Join-Path (Join-Path $UserHome '.config') 'opencode' } else { $null }
    if ($DefaultGlobal -and (Test-Path -LiteralPath $DefaultGlobal) -and -not (& $IsSameFolder $OcDir $DefaultGlobal)) {
        $SharedIn += $DefaultGlobal
        foreach ($d in @('commands', 'agents', 'skills')) {
            $oldFolder = Join-Path $DefaultGlobal $d
            if (-not (Test-Path -LiteralPath $oldFolder) -or (& $IsSameFolder (Join-Path $OcDir $d) $oldFolder)) { continue }
            foreach ($f in @(Get-ChildItem -LiteralPath (Join-Path $Src $d))) {
                $old = Join-Path $oldFolder $f.Name
                if (Test-Path -LiteralPath $old) { $OldGlobal += $old }
            }
        }
    }

    # What installs before 0.8.0 also put into the shared folders. Leave those
    # files where they are, here and in the older global install, since another
    # extension may own one of the same name, and name them once at the end.
    # Mirrors install.sh.
    $Legacy = @()
    foreach ($dir in $SharedIn) {
        foreach ($rel in @(
                'lib/test-all.sh', 'lib/test-all.ps1', 'lib/test-frontmatter.sh', 'lib/test-frontmatter.ps1',
                'lib/test-structure.sh', 'lib/test-structure.ps1', 'lib/test-agents.sh', 'lib/.gitkeep',
                'fixtures/example-charters.md', 'fixtures/example-debrief.md', 'fixtures/example-explorer-output.json',
                'fixtures/example-session-sheet.md', 'fixtures/.gitkeep', 'skills/.gitkeep', 'commands/.gitkeep', 'agents/.gitkeep')) {
            $old = Join-Path $dir $rel
            if (Test-Path -LiteralPath $old) { $Legacy += $old }
        }
    }

    # AGENTS.md orients the main agent. Preserve any existing user-authored file
    # by confining our content to an idempotent, clearly delimited managed block:
    # a fresh file gets the block; an existing file keeps ALL of its content and
    # only the block is inserted or refreshed in place (never clobbered, never
    # duplicated). Mirrors the install.sh logic exactly.
    $BeginMarker = '<!-- BEGIN stride-exploratory-testing -->'
    $EndMarker   = '<!-- END stride-exploratory-testing -->'
    $NoteMarker  = '<!-- Managed by the stride-opencode-exploratory-testing installer; content between these markers is regenerated on each install. Add your own notes outside this block. -->'
    $Bundle      = (Get-Content -Raw -LiteralPath (Join-Path $Src 'AGENTS.md')).TrimEnd("`r", "`n")
    $Block       = $BeginMarker + "`n" + $NoteMarker + "`n" + $Bundle + "`n" + $EndMarker

    if (-not (Test-Path -LiteralPath $DestAgents)) {
        Set-Content -LiteralPath $DestAgents -Value ($Block + "`n") -NoNewline
    } else {
        # Read as plain text; never evaluate or source the destination contents.
        # An empty file gives $null, which the cast makes an empty text.
        $Existing = [string](Get-Content -Raw -LiteralPath $DestAgents)
        # Locate a WELL-FORMED managed block: the first LINE that is exactly the
        # BEGIN marker and the first LINE that is exactly the END marker, where
        # END follows BEGIN. Whole-line matching mirrors install.sh's
        # `grep -nxF` semantics: marker text embedded mid-line in user prose is
        # NOT a block boundary and must never trigger an in-place refresh
        # (which could truncate user content). Anything ambiguous falls through
        # to the append path. (One known edge: a CRLF-ended marker line matches
        # here but not in install.sh, which appends instead — both outcomes
        # still preserve user content.)
        $lines = $Existing -split "`r?`n"
        $beginLine = -1
        $endLine   = -1
        for ($i = 0; $i -lt $lines.Count; $i++) {
            if (($beginLine -lt 0) -and ($lines[$i] -ceq $BeginMarker)) { $beginLine = $i }
            if (($endLine -lt 0) -and ($lines[$i] -ceq $EndMarker)) { $endLine = $i }
        }
        if (($beginLine -ge 0) -and ($endLine -gt $beginLine)) {
            # Refresh the existing managed block in place (marker lines inclusive).
            $before = @()
            if ($beginLine -gt 0) { $before = $lines[0..($beginLine - 1)] }
            $after = @()
            if ($endLine -lt ($lines.Count - 1)) { $after = $lines[($endLine + 1)..($lines.Count - 1)] }
            $newLines = @($before) + ($Block -split "`n") + @($after)
            Set-Content -LiteralPath $DestAgents -Value (($newLines -join "`n")) -NoNewline
        } else {
            # Existing user file with no well-formed managed block (including an
            # orphaned BEGIN with no END after it): append, preserving content.
            $sep = if (-not $Existing -or $Existing.EndsWith("`n")) { "`n" } else { "`n`n" }
            Add-Content -LiteralPath $DestAgents -Value ($sep + $Block + "`n") -NoNewline
        }
    }
} finally {
    if ($Cleanup) { Remove-Item -Recurse -Force -LiteralPath $Cleanup }
}

Write-Host ''
Write-Host "Stride Exploratory Testing for OpenCode installed into $OcDir"
Write-Host 'There is NO plugin to register in opencode.json — exploratory testing has no hooks.'
if ($Ignored) {
    Write-Host 'Note: XDG_CONFIG_HOME does not hold an absolute path, so this install is in ~/.config/opencode. OpenCode uses the value as it is and will not list this install; set the variable to an absolute path and install again, or unset it.'
}
if ($OldGlobal.Count -gt 0) {
    Write-Host ("Note: files with the names of this extension's are in ~/.config/opencode, probably from an older install. OpenCode does not read that folder while XDG_CONFIG_HOME is set (left in place; remove those that nothing else needs): " + ($OldGlobal -join ', '))
}
if ($Legacy.Count -gt 0) {
    Write-Host ("Note: files with names that only older installs of this extension used are in the shared folders. This extension no longer uses them (left in place; remove those that nothing else needs): " + ($Legacy -join ', '))
}
Write-Host ''
Write-Host 'Next steps:'
Write-Host '  1. Restart OpenCode so it discovers the new commands (/charter, /explore, ...).'
Write-Host '  2. Point a command at a running app you are authorized to test — e.g.'
Write-Host '     /charter <feature>, then /explore <feature>. The explorer never touches'
Write-Host '     production or an unauthorized system.'
