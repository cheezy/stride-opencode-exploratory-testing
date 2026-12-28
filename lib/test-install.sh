#!/usr/bin/env bash
# test-install.sh — what the two installers put where. Both run in every case but
# one: install.sh always, install.ps1 when pwsh is on PATH, and both must leave
# the same files. Only install.sh is also read from standard input, as
# `curl | bash` does.
#
# HOME and USERPROFILE are always scratch folders, or empty, and XDG_CONFIG_HOME
# is unset unless a case names one in RUN_XDG, so nothing is written to the real
# folders. XDG_CACHE_HOME and XDG_DATA_HOME, where PowerShell writes, are unset.
# It needs no network: the checkout is the source, and where an installer would
# clone, a stand-in for git copies the checkout.
#
# There is no PowerShell mirror: this suite runs install.ps1 itself.
#
# Usage:  bash lib/test-install.sh
# Exit code: 0 when every check passes; 1 otherwise.

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUNDLE="$(cd "$SCRIPT_DIR/.." && pwd)"
PASS=0
FAIL=0
ROOT="$(mktemp -d)" || exit 1
trap 'rm -rf "$ROOT"' EXIT
# A space in the scratch paths, so an unquoted expansion fails.
TMP="$(cd "$ROOT" && pwd -P)/install tests"
mkdir "$TMP" || exit 1

check() { # check <label> <command...> — passes when the command succeeds
  local label="$KIND: $1"; shift
  if "$@"; then PASS=$((PASS + 1)); printf 'PASS  %s\n' "$label"; else FAIL=$((FAIL + 1)); printf 'FAIL  %s\n' "$label"; fi
}
says() { grep -qF -- "$1" "$C/out"; }
notes() { [ "$(grep -c 'Note:' "$C/out")" = "$1" ]; }
files_in() { (cd "$1" 2>/dev/null && find . ! -type d | LC_ALL=C sort); }
# PowerShell keeps files of its own in .cache/powershell and .local/share/powershell.
no_file_in() { [ -z "$(files_in "$1" | grep -v '^\./\.[a-z/]*/powershell/')" ]; }
prints_folder() { grep -qxF -e "Installed into $1:" -e "Stride Exploratory Testing for OpenCode installed into $1" "$C/out"; }
same_files() { [ "$(files_in "$1")" = "$2" ]; }
# The lines of the agents' rules that name a skills folder, one for each skill:
# two in the charter-generator's file and four in the explorer's.
rules_for() { printf '%s %s' "$(grep -cF "    \"$1/" "$2/agents/charter-generator.md")" "$(grep -cF "    \"$1/" "$2/agents/explorer.md")"; }
names_only() {
  [ "$(rules_for "$1" "$2")" = "2 4" ] && [ "$(grep -c '/skills/[a-z-]*/\*"' "$2/agents/charter-generator.md")" = 2 ] &&
    [ "$(grep -c '/skills/[a-z-]*/\*"' "$2/agents/explorer.md")" = 4 ]
}

# run_install <case> [--global] — runs this round's installer in $TMP/<case>/project.
# Leaves $C (the case), $P (project), $H (home), $C/out and RC. RUN_SRC names
# another folder with the installer, and RUN_PATH goes in front of PATH.
run_install() {
  local xdg=(-u XDG_CONFIG_HOME) how=(bash "${RUN_SRC-$BUNDLE}/install.sh")
  if [ -n "${RUN_XDG+set}" ]; then xdg=("XDG_CONFIG_HOME=$RUN_XDG"); fi
  if [ "$KIND" = install.ps1 ]; then how=(pwsh -NoProfile -File "${RUN_SRC-$BUNDLE}/install.ps1"); fi
  C="$TMP/$KIND/$1"; P="$C/project"; H="$C/home"; shift
  mkdir -p "$P" "$H" "$C/tmp"
  if [ "$KIND" = install.ps1 ] && [ "${1:-}" = --global ]; then set -- -Global; fi
  (cd "$P" && exec env -u XDG_CACHE_HOME -u XDG_DATA_HOME "${xdg[@]}" HOME="${RUN_HOME-$H}" USERPROFILE="${RUN_HOME-$H}" TMPDIR="$C/tmp" \
    PATH="${RUN_PATH:+$RUN_PATH:}$PATH" "${how[@]}" "$@") > "$C/out" 2>&1 < "${RUN_STDIN:-/dev/null}"
  RC=$?
}

# The whole of an install, by name: a file added to a folder that is copied has
# to be decided here too.
EXPECTED="$(LC_ALL=C sort <<'LIST'
./agents/charter-generator.md
./agents/explorer.md
./commands/charter.md
./commands/debrief.md
./commands/explore.md
./commands/harden.md
./commands/nightmare-headline.md
./commands/pair.md
./commands/recon.md
./skills/bug-advocacy/SKILL.md
./skills/bug-advocacy/references/worked-example-and-tone.md
./skills/chartering/SKILL.md
./skills/chartering/references/change-examples.md
./skills/heuristics/SKILL.md
./skills/oracles/SKILL.md
./skills/session/SKILL.md
./skills/session/references/session-artifacts.md
./skills/stride-exploratory-testing/SKILL.md
LIST
)"
# A global install has AGENTS.md in the same folder.
GLOBAL="$(printf '%s\n./AGENTS.md\n' "$EXPECTED" | LC_ALL=C sort)"

# What 0.7.0 installed beside them, plus test-agents.sh, which main had later.
OLD_FILES="lib/.gitkeep lib/test-all.ps1 lib/test-all.sh lib/test-frontmatter.ps1 lib/test-frontmatter.sh
lib/test-structure.ps1 lib/test-structure.sh lib/test-agents.sh fixtures/.gitkeep fixtures/example-charters.md
fixtures/example-debrief.md fixtures/example-explorer-output.json fixtures/example-session-sheet.md
skills/.gitkeep commands/.gitkeep agents/.gitkeep"

# old_install <opencode folder> — made-up files with the names that 0.7.0 used,
# and two of the person's own.
old_install() {
  local name
  mkdir -p "$1/lib" "$1/fixtures" "$1/agents" "$1/commands" "$1/skills/heuristics"
  for name in $OLD_FILES agents/explorer.md commands/explore.md skills/heuristics/SKILL.md commands/mine.md lib/mine.sh; do
    printf 'old %s\n' "$name" > "$1/$name"
  done
}

# Another Stride extension: files of its own, and a helper and a fixture with the
# same names as this one's older installs had.
other_extension() {
  mkdir -p "$1/lib" "$1/fixtures" "$1/commands" "$1/agents" "$1/skills/other"
  printf 'its own runner\n' > "$1/lib/test-all.sh"
  printf 'its own checks\n' > "$1/lib/test-structure.sh"
  printf 'its own example\n' > "$1/fixtures/example-debrief.md"
  printf 'its own command\n' > "$1/commands/other.md"
  printf 'its own agent\n' > "$1/agents/other.md"
  printf 'its own skill\n' > "$1/skills/other/SKILL.md"
}

suite() {
  local name value xdg before

  # --- where a global install goes ------------------------------------------
  run_install home --global
  check "XDG_CONFIG_HOME unset: exits 0" [ "$RC" = 0 ]
  check "XDG_CONFIG_HOME unset: the install, and nothing else, is in ~/.config/opencode" same_files "$H/.config/opencode" "$GLOBAL"
  check "XDG_CONFIG_HOME unset: nothing is written in the current project" no_file_in "$P"
  check "XDG_CONFIG_HOME unset: prints the folder" prints_folder "$H/.config/opencode"
  check "XDG_CONFIG_HOME unset: no note on a fresh install" notes 0
  for name in charter-generator explorer; do
    check "XDG_CONFIG_HOME unset: $name is as in the repository" cmp -s "$BUNDLE/agents/$name.md" "$H/.config/opencode/agents/$name.md"
  done

  # An & and a | mean something to sed, and a [ to PowerShell.
  xdg="$TMP/$KIND/my [own] & | settings/not there yet"
  RUN_XDG="$xdg" run_install xdg --global
  check "XDG_CONFIG_HOME with a space, not existing: exits 0" [ "$RC" = 0 ]
  check "XDG_CONFIG_HOME with a space, not existing: the install, and nothing else, is in its opencode folder" same_files "$xdg/opencode" "$GLOBAL"
  check "XDG_CONFIG_HOME with a space, not existing: nothing is written under the home folder" no_file_in "$H"
  check "XDG_CONFIG_HOME with a space, not existing: nothing is written in the current project" no_file_in "$P"
  check "XDG_CONFIG_HOME with a space, not existing: prints the folder" prints_folder "$xdg/opencode"
  check "XDG_CONFIG_HOME with a space, not existing: no note on a fresh install" notes 0
  check "XDG_CONFIG_HOME with a space, not existing: AGENTS.md there has the block" grep -qF 'BEGIN stride-exploratory-testing' "$xdg/opencode/AGENTS.md"
  check "XDG_CONFIG_HOME with a space, not existing: each agent may read its skills there, and nowhere else" names_only "$xdg/opencode/skills" "$xdg/opencode"
  for name in charter-generator explorer; do
    check "XDG_CONFIG_HOME with a space, not existing: the rest of $name is as in the repository" \
      cmp -s <(grep -v '/skills/[a-z-]*/\*"' "$BUNDLE/agents/$name.md") <(grep -v '/skills/[a-z-]*/\*"' "$xdg/opencode/agents/$name.md")
  done
  before="$(cd "$xdg/opencode" && find . -type f -exec cksum {} + | LC_ALL=C sort)"
  RUN_XDG="$xdg" run_install xdg --global
  check "the same install again: changes nothing" [ "$(cd "$xdg/opencode" && find . -type f -exec cksum {} + | LC_ALL=C sort)" = "$before" ]

  # PowerShell expands a [ in an argument only where the path has no space, so
  # this case is outside $TMP. Its path, taken as a pattern, matches lookalike.
  local bracket lookalike
  bracket="$(cd "$ROOT" && pwd -P)/$KIND-[ab]"; lookalike="${bracket%-*}-a/opencode"
  mkdir -p "$lookalike"; printf 'my notes\n' > "$lookalike/AGENTS.md"
  RUN_XDG="$bracket" run_install bracket --global
  check "a [ in the path: the install, and nothing else, is there" same_files "$bracket/opencode" "$GLOBAL"
  check "a [ in the path: no file of another folder is changed" [ "$(files_in "$lookalike") $(cat "$lookalike/AGENTS.md")" = "./AGENTS.md my notes" ]

  RUN_XDG="$TMP/$KIND/slash/" run_install slash --global
  check "XDG_CONFIG_HOME with a slash at its end: the slash is not doubled" prints_folder "$TMP/$KIND/slash/opencode"
  check "XDG_CONFIG_HOME with a slash at its end: nor in the agent's rules" names_only "$TMP/$KIND/slash/opencode/skills" "$TMP/$KIND/slash/opencode"

  for value in '' settings ./settings '~/settings'; do
    RUN_XDG="$value" run_install "value ${value//\//_}" --global
    check "XDG_CONFIG_HOME '$value': the install is in ~/.config/opencode" same_files "$H/.config/opencode" "$GLOBAL"
    check "XDG_CONFIG_HOME '$value': nothing is written in the current project" no_file_in "$P"
    check "XDG_CONFIG_HOME '$value': prints the folder" prints_folder "$H/.config/opencode"
    check "XDG_CONFIG_HOME '$value': a note only when a value is ignored" \
      [ "$(grep -c 'Note: XDG_CONFIG_HOME does not hold an absolute path' "$C/out")" = "$([ -z "$value" ] && echo 0 || echo 1)" ]
  done

  RUN_HOME='' run_install "no home" --global
  check "no home folder: refused" [ "$RC" != 0 ]
  check "no home folder: says so" says 'cannot locate the home directory'
  check "no home folder: installs nothing in the current project" no_file_in "$P"
  RUN_HOME='' RUN_XDG="$TMP/$KIND/no home/config" run_install "no home" --global
  check "no home folder, but XDG_CONFIG_HOME: the install is there" same_files "$TMP/$KIND/no home/config/opencode" "$GLOBAL"

  # A permission pattern, or the YAML string it stands in, reads these otherwise.
  for value in 'a*b' 'a?b' 'a"b' 'a\b' $'a\nb'; do
    RUN_XDG="$TMP/$KIND/odd/$value" run_install "odd $(printf %s "$value" | cksum | tr -d ' ')" --global
    check "$(printf 'a path with %q: refused' "$value")" [ "$RC" != 0 ]
    check "$(printf 'a path with %q: says why' "$value")" says "a character that the agents' rules cannot carry"
    check "$(printf 'a path with %q: no file is installed' "$value")" no_file_in "$TMP/$KIND/odd"
  done

  # --- links ------------------------------------------------------------------
  mkdir -p "$TMP/$KIND/linked/home" "$TMP/$KIND/linked config"
  ln -s "$TMP/$KIND/linked config" "$TMP/$KIND/linked/home/.config"
  run_install linked --global
  check "~/.config is a link: the install is behind it" same_files "$TMP/$KIND/linked config/opencode" "$GLOBAL"
  check "~/.config is a link: each agent names both folders" \
    [ "$(rules_for '~/.config/opencode/skills' "$H/.config/opencode") $(rules_for "$TMP/$KIND/linked config/opencode/skills" "$H/.config/opencode")" = "2 4 2 4" ]
  RUN_XDG="$TMP/$KIND/linked config" run_install linked --global
  check "~/.config is a link to XDG_CONFIG_HOME: no note" notes 0

  mkdir -p "$TMP/$KIND/skills link/config/opencode" "$TMP/$KIND/skills link/kept"
  ln -s "$TMP/$KIND/skills link/kept" "$TMP/$KIND/skills link/config/opencode/skills"
  RUN_XDG="$TMP/$KIND/skills link/config" run_install "skills link" --global
  check "skills/ is a link: it is followed" [ -f "$C/kept/chartering/references/change-examples.md" ]
  check "skills/ is a link: each agent names both folders" \
    [ "$(rules_for "$C/config/opencode/skills" "$C/config/opencode") $(rules_for "$C/kept" "$C/config/opencode")" = "2 4 2 4" ]

  RUN_XDG="$TMP/$KIND/dot/./config" run_install dot --global
  check "a . in the path: each agent names the folder it leads to" \
    [ "$(rules_for "$C/config/opencode/skills" "$C/config/opencode")" = "2 4" ]
  # A .. after a link leads the system to one folder and OpenCode to another.
  mkdir -p "$TMP/$KIND/dots/a" "$TMP/$KIND/dots/b/in"; ln -s "$TMP/$KIND/dots/b/in" "$TMP/$KIND/dots/a/link"
  for value in a/link/../config a/link/..; do
    RUN_XDG="$TMP/$KIND/dots/$value" run_install dots --global
    check "a .. in the path, $value: refused" [ "$RC" != 0 ]
    check "a .. in the path, $value: says why" says 'holds a .., which can lead OpenCode to another folder'
    check "a .. in the path, $value: nothing is made" [ -z "$(find "$C/a" "$C/b" -name opencode)" ]
  done
  RUN_XDG="$TMP/$KIND/dot names/a..b/..c" run_install "dot names" --global
  check "a name with two dots in it is not a ..: the install is there" same_files "$C/a..b/..c/opencode" "$GLOBAL"

  for name in skills/chartering commands/explore.md agents/explorer.md; do
    C="$TMP/$KIND/link ${name//\//_}"; mkdir -p "$C/project/.opencode/$(dirname "$name")"
    if [ "$name" = skills/chartering ]; then mkdir "$C/target"; printf 'keep\n' > "$C/target/keep"; else printf 'keep\n' > "$C/target"; fi
    before="$(cd "$C" && find target -type f -exec cksum {} +)"
    ln -s "$C/target" "$C/project/.opencode/$name"
    run_install "link ${name//\//_}"
    check "$name is a link: refused" [ "$RC" != 0 ]
    check "$name is a link: nothing is written through it" [ "$(cd "$C" && find target -type f -exec cksum {} +)" = "$before" ]
    check "$name is a link: nothing else is installed" same_files "$P/.opencode" "./$name"
  done

  # --- something else where a folder or AGENTS.md goes --------------------------
  for name in .opencode .opencode/skills .opencode/commands .opencode/agents AGENTS.md; do
    for value in "the wrong kind" "a link to nothing" "a link to the wrong kind"; do
      C="$TMP/$KIND/kind ${name//\//_} $value"; mkdir -p "$C/project/$(dirname "$name")"
      # A file where a folder goes, and a folder where the file goes.
      if [ "$name" = AGENTS.md ]; then mkdir "$C/mine"; else printf 'mine\n' > "$C/mine"; fi
      case "$value" in
        "the wrong kind") mv "$C/mine" "$C/project/$name" ;;
        "a link to nothing") ln -s "$C/nothing" "$C/project/$name" ;;
        *) ln -s "$C/mine" "$C/project/$name" ;;
      esac
      before="$(cd "$C" && find project mine 2>/dev/null | LC_ALL=C sort)"
      run_install "kind ${name//\//_} $value"
      check "$name is $value: refused" [ "$RC" != 0 ]
      check "$name is $value: says so" grep -qE "$([ "$name" = AGENTS.md ] && echo 'AGENTS\.md is not a file that can be read and written' || echo "${name##*/} is not a folder")" "$C/out"
      check "$name is $value: nothing is made or changed" \
        [ "$(cd "$C" && find project mine nothing 2>/dev/null | LC_ALL=C sort) $(cat "$C/mine" "$C/project/$name" 2>/dev/null | sort -u)" = "$before $([ "$name" = AGENTS.md ] || [ "$value" = "a link to nothing" ] && [ ! -f "$C/mine" ] || echo mine)" ]
    done
  done

  # Root may read and write any file.
  if [ "$(id -u)" = 0 ]; then
    printf 'skipped: %s: AGENTS.md without permissions needs a user other than root\n' "$KIND"
  else
    for value in 000 444 200; do
      C="$TMP/$KIND/mode $value"; mkdir -p "$C/project"
      printf 'mine\n' > "$C/project/AGENTS.md"; chmod "$value" "$C/project/AGENTS.md"
      run_install "mode $value"
      chmod 644 "$P/AGENTS.md"
      check "AGENTS.md has mode $value: refused" [ "$RC" != 0 ]
      check "AGENTS.md has mode $value: says so" says 'AGENTS.md is not a file that can be read and written'
      check "AGENTS.md has mode $value: nothing is made or changed" [ "$(files_in "$P") $(cat "$P/AGENTS.md")" = "./AGENTS.md mine" ]
    done
  fi

  # --- a project install ----------------------------------------------------
  run_install project
  local plain="$C"
  check "a project install: exits 0" [ "$RC" = 0 ]
  check "a project install: the install, and nothing else, is in .opencode" same_files "$P/.opencode" "$EXPECTED"
  check "a project install: AGENTS.md is the one other file" [ "$(ls -A "$P" | tr '\n' ' ')" = ".opencode AGENTS.md " ]
  check "a project install: nothing is written under the home folder" no_file_in "$H"
  check "a project install: no note on a fresh install" notes 0
  for name in $(cd "$BUNDLE" && find skills commands agents -type f); do
    cmp -s "$BUNDLE/$name" "$P/.opencode/$name" || check "a project install: $name is as in the repository" false
  done
  RUN_XDG="$TMP/$KIND/unused" run_install "project xdg"
  check "a project install with XDG_CONFIG_HOME: the same files" same_files "$P/.opencode" "$EXPECTED"
  check "a project install with XDG_CONFIG_HOME: writes nothing there" [ ! -e "$TMP/$KIND/unused" ]
  check "a project install with XDG_CONFIG_HOME: prints the same" \
    [ "$(sed "s_/project xdg/_/project/_g" "$C/out")" = "$(cat "$plain/out")" ]

  # --- what the installed texts name ------------------------------------------
  local installed="$plain/project/.opencode" file missing="" references skills
  check "no installed command, agent or skill names a file in lib/ or fixtures/" \
    [ -z "$(grep -rlE '(^|[^A-Za-z0-9_/-])(lib|fixtures)/' "$installed")" ]
  references="$(cd "$installed" && grep -roE 'references/[A-Za-z0-9_-]+\.md' .)"
  while IFS=: read -r file name; do
    # In a skill's own files the path is relative to that skill; elsewhere the text names the skill.
    case "$file" in
      ./skills/*) file="${file#./skills/}"; [ -f "$installed/skills/${file%%/*}/$name" ] || missing="$missing $file:$name" ;;
      *) ls "$installed"/skills/*/"$name" > /dev/null 2>&1 || missing="$missing $file:$name" ;;
    esac
  done <<< "$references"
  check "the installed texts name reference files" [ "$(printf '%s\n' "$references" | sed 's/.*://' | sort -u | grep -c .)" = 3 ]
  check "every reference file that an installed text names is installed" [ -z "$missing" ]
  skills="$(grep -rhoE '`[a-z-]+` skill\b' "$installed" | tr -d '`' | sed 's/ skill$//' | sort -u)"
  check "the installed texts name skills" [ "$(printf '%s\n' "$skills" | grep -c .)" -ge 5 ]
  for name in $skills; do
    check "the skill $name, which an installed text names, is installed" [ -f "$installed/skills/$name/SKILL.md" ]
  done

  # --- an older global install in ~/.config/opencode ------------------------
  old_install "$TMP/$KIND/older/home/.config/opencode"
  cp -R "$TMP/$KIND/older/home/.config/opencode" "$TMP/$KIND/older/before"
  RUN_XDG="$TMP/$KIND/older/config" run_install older --global
  check "an older global install: none of its files is changed or removed" diff -r "$C/before" "$H/.config/opencode"
  check "an older global install: the new one is complete" same_files "$C/config/opencode" "$GLOBAL"
  check "an older global install: one note on it and one on its unused files" notes 2
  for name in commands/explore.md agents/explorer.md skills/heuristics $OLD_FILES; do
    check "an older global install: a note names $name" says "$H/.config/opencode/$name"
  done
  check "an older global install: no note names the person's own files" [ "$(grep -c 'mine\.' "$C/out")" = 0 ]
  check "an older global install: no note names a file that is not there" [ "$(grep -c 'commands/recon.md' "$C/out")" = 0 ]
  RUN_XDG="$H/.config" run_install older --global
  check "XDG_CONFIG_HOME is ~/.config itself: no note on another install" [ "$(grep -c 'probably from an older install' "$C/out")" = 0 ]
  check "XDG_CONFIG_HOME is ~/.config itself: an unused file is named once" \
    [ "$(grep -oF "/.config/opencode/lib/test-all.sh" "$C/out" | wc -l | tr -d ' ')" = 1 ]
  mkdir -p "$TMP/$KIND/own command/home/.config/opencode/commands"
  printf 'my command\n' > "$TMP/$KIND/own command/home/.config/opencode/commands/explore.md"
  RUN_XDG="$TMP/$KIND/own command/config" run_install "own command" --global
  check "a command of the person's own with one of the names: the note does not call it this extension's" \
    grep -q "probably from an older install.*remove those that nothing else needs): [^,]*/commands/explore\.md$" "$C/out"
  run_install shared --global
  mkdir -p "$C/config/opencode"; ln -s "$H/.config/opencode/commands" "$C/config/opencode/commands"
  RUN_XDG="$C/config" run_install shared --global
  check "commands/ is a link into the older install: the note names its agent" says "$H/.config/opencode/agents/explorer.md"
  check "commands/ is a link into the older install: the note does not name a command in use" \
    [ "$(grep -cF "$H/.config/opencode/commands/explore.md" "$C/out")" = 0 ]
  check "no file of the check for links stays behind" [ -z "$(find "$TMP/$KIND" -name '.stride-exploratory-testing-*')" ]

  # --- an update over 0.7.0 ---------------------------------------------------
  old_install "$TMP/$KIND/update/project/.opencode"
  run_install update
  check "an update: exits 0" [ "$RC" = 0 ]
  check "an update: one note is printed" notes 1
  for name in $OLD_FILES; do
    check "an update: $name is left alone" [ "$(cat "$P/.opencode/$name")" = "old $name" ]
    check "an update: the note names $name" says ".opencode/$name"
  done
  check "an update: the person's own files are left alone" [ "$(cat "$P/.opencode/commands/mine.md" "$P/.opencode/lib/mine.sh")" = "$(printf 'old commands/mine.md\nold lib/mine.sh')" ]
  check "an update: the note does not name them" [ "$(grep -c 'mine\.' "$C/out")" = 0 ]
  check "an update: nothing is added to lib/ and fixtures/" \
    [ "$(files_in "$P/.opencode" | grep -c '^\./\(lib\|fixtures\)/')" = "$(($(printf '%s\n' $OLD_FILES | grep -c '^\(lib\|fixtures\)/') + 1))" ]
  for name in agents/explorer.md commands/explore.md skills/heuristics/SKILL.md; do
    check "an update: $name is the new one" cmp -s "$BUNDLE/$name" "$P/.opencode/$name"
  done

  # --- AGENTS.md --------------------------------------------------------------
  C="$TMP/$KIND/agents text"; mkdir -p "$C/project"
  printf 'my first line\n\n<!-- BEGIN stride-exploratory-testing -->\nold block\n<!-- END stride-exploratory-testing -->\n\nmy last line\n' > "$C/project/AGENTS.md"
  run_install "agents text"
  check "AGENTS.md with an older block: the person's text stays around the new one" \
    [ "$(grep -n -e '^my first line$' -e 'BEGIN stride-exp' -e 'END stride-exp' -e '^my last line$' "$P/AGENTS.md" | sed -e 's/^[0-9]*://' -e 's/<!-- //' | cut -c1-9 | tr '\n' ' ')" = "my first  BEGIN str END strid my last l " ]
  check "AGENTS.md with an older block: the old text is gone" [ "$(grep -c 'old block' "$P/AGENTS.md")" = 0 ]
  check "AGENTS.md with an older block: the new text is there" grep -qF 'Stride Exploratory Testing' "$P/AGENTS.md"
  for value in '' 'my notes' $'my notes\n'; do
    C="$TMP/$KIND/agents ${#value}"; mkdir -p "$C/project"; printf %s "$value" > "$C/project/AGENTS.md"
    run_install "agents ${#value}"
    check "$(printf 'AGENTS.md holds %q: the install is whole' "$value")" [ "$RC $(files_in "$P/.opencode")" = "0 $EXPECTED" ]
    check "$(printf 'AGENTS.md holds %q: the block follows it after an empty line' "$value")" \
      [ "$(sed '/BEGIN stride-exploratory-testing/q' "$P/AGENTS.md")" = "$(printf '%s\n<!-- BEGIN stride-exploratory-testing -->' "${value:+my notes$'\n'}")" ]
  done
  C="$TMP/$KIND/agents link"; mkdir -p "$C/project"
  printf 'my notes\n' > "$C/notes.md"; ln -s ../notes.md "$C/project/AGENTS.md"
  run_install "agents link"; run_install "agents link"
  check "AGENTS.md is a link: an update keeps the link" [ -L "$P/AGENTS.md" ]
  check "AGENTS.md is a link: its file keeps the person's text and has the block once" \
    [ "$(grep -c -e '^my notes$' -e 'BEGIN stride-exploratory-testing' "$C/notes.md")" = 2 ]

  # --- beside another Stride extension, in either order -----------------------
  other_extension "$TMP/$KIND/other"
  C="$TMP/$KIND/other first"; mkdir -p "$C/project"; cp -R "$TMP/$KIND/other" "$C/project/.opencode"
  run_install "other first"
  check "another extension, first: the note on a shared file leaves room for its owner" grep -q 'remove those that nothing else needs): .*\.opencode/lib/test-all\.sh' "$C/out"
  local first="$P" second
  run_install "other second"; second="$P"
  cp -R "$TMP/$KIND/other/." "$second/.opencode/"
  for name in "$first" "$second"; do
    check "another extension, ${name#"$TMP/$KIND/"}: its files are as it made them" \
      [ -z "$(diff -r "$TMP/$KIND/other" "$name/.opencode" | grep -v '^Only in .*/\.opencode')" ]
    check "another extension, ${name#"$TMP/$KIND/"}: this one's files are as its installer made them" \
      [ -z "$(diff -r "$installed" "$name/.opencode" | grep -v "^Only in $name/")" ]
  done

  # --- without a checkout beside the script -----------------------------------
  mkdir -p "$TMP/$KIND/alone/bin" "$TMP/$KIND/alone/src"
  cp "$BUNDLE/$KIND" "$TMP/$KIND/alone/src/"
  # clone --quiet --depth 1 <address> <folder>
  # It reads the checkout's path from a file, so no path is part of a script.
  printf %s "$BUNDLE" > "$TMP/$KIND/alone/bin/git.bundle"
  printf '%s\n' '#!/bin/sh' 'echo "$@" > "$0.asked"' 'for folder; do :; done' 'printf %s "$folder" > "$0.folder"' \
    'mkdir "$folder" && cd "$(cat "$0.bundle")" && cp -R AGENTS.md agents commands skills "$folder/"' > "$TMP/$KIND/alone/bin/git"
  chmod +x "$TMP/$KIND/alone/bin/git"
  # The project's own files, which are not the extension's.
  mkdir -p "$TMP/$KIND/alone/project/skills"; printf 'my notes\n' > "$TMP/$KIND/alone/project/AGENTS.md"
  RUN_SRC="$TMP/$KIND/alone/src" RUN_PATH="$TMP/$KIND/alone/bin" run_install alone
  check "the script alone: installs from a clone" same_files "$P/.opencode" "$EXPECTED"
  check "the script alone: the clone is the extension's" grep -qF 'https://github.com/cheezy/stride-opencode-exploratory-testing' "$C/bin/git.asked"
  check "the script alone: the clone is removed" [ ! -e "$(dirname "$(cat "$C/bin/git.folder")")" ]
  if [ "$KIND" = install.sh ]; then
    mkdir -p "$TMP/$KIND/stdin/project/skills"; printf 'my notes\n' > "$TMP/$KIND/stdin/project/AGENTS.md"
    C="$TMP/$KIND/stdin"; P="$C/project"
    (cd "$P" && env -u XDG_CONFIG_HOME HOME="$C" TMPDIR="$C" PATH="$TMP/$KIND/alone/bin:$PATH" bash < "$BUNDLE/install.sh") > "$C/out" 2>&1
    check "from standard input: installs from a clone, not from the project" same_files "$P/.opencode" "$EXPECTED"
    check "from standard input: no error is printed" [ "$(grep -c 'unbound\|error' "$C/out")" = 0 ]
    check "from standard input: the project's AGENTS.md keeps its text and gets the block" \
      [ "$(grep -c -e '^my notes$' -e 'BEGIN stride-exploratory-testing' "$P/AGENTS.md")" = 2 ]
  fi
}

KIND=install.sh; suite
# Only install.sh prints what it installed.
C="$TMP/$KIND/project"
for name in charter debrief explore harden nightmare-headline pair recon; do
  check "the summary names /$name" [ "$(grep '^  Commands:' "$C/out" | grep -cE "/$name( |\$)")" = 1 ]
done
if command -v pwsh > /dev/null 2>&1; then
  KIND=install.ps1; suite
  KIND=both
  check "the installers leave the same files in a project" diff -r "$TMP/install.sh/project/project" "$TMP/install.ps1/project/project"
  for name in xdg linked "skills link"; do
    case "$name" in
      xdg) a="my [own] & | settings/not there yet/opencode" ;;
      linked) a="linked config/opencode" ;;
      *) a="skills link/config/opencode" ;;
    esac
    # Each agent names its own folder; the rest is the same.
    for file in agents/charter-generator.md agents/explorer.md AGENTS.md; do
      check "the installers leave the same $file but for its folder, $name" \
        cmp -s <(sed 's_/install\.sh/_/_g' "$TMP/install.sh/$a/$file") <(sed 's_/install\.ps1/_/_g' "$TMP/install.ps1/$a/$file")
    done
  done
else
  printf 'skipped: install.ps1 needs pwsh on PATH\n'
fi

printf '\n%d passed, %d failed\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]
