#!/usr/bin/env bash
# install.sh — Install the Stride exploratory-testing bundle for OpenCode
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/cheezy/stride-opencode-exploratory-testing/main/install.sh | bash
#
# Or clone and run locally:
#   ./install.sh           # project-local: .opencode/ in the current directory
#   ./install.sh --global  # global:        $XDG_CONFIG_HOME/opencode/ when that
#                          # variable holds an absolute path, else ~/.config/opencode/
#
# There is NO plugin to install — exploratory testing has no lifecycle hooks.
# This copies the skills, commands and agents into the OpenCode discovery paths,
# and AGENTS.md to the project root. The tests in lib/ and the examples in
# fixtures/ stay in the repository: nothing installed uses them, and other
# extensions keep files of the same names in the folders of those names.

set -euo pipefail

REPO="https://github.com/cheezy/stride-opencode-exploratory-testing.git"
MODE="project"

for arg in "$@"; do
  case "$arg" in
    --global) MODE="global" ;;
    --help|-h)
      echo "Usage: install.sh [--global]"
      echo ""
      echo "  (default)   Install project-local to .opencode/ in the current directory"
      echo "  --global    Install to \$XDG_CONFIG_HOME/opencode/ when that variable holds an"
      echo "              absolute path, else to ~/.config/opencode/ (available in all projects)"
      exit 0
      ;;
  esac
done

# The folder OpenCode reads its global settings from. The XDG rule: an unset,
# empty or relative XDG_CONFIG_HOME means ~/.config. OpenCode itself uses a
# relative one as it is, so a note says so at the end. Mirrored in install.ps1.
IGNORED=""
if [ "$MODE" = "global" ]; then
  CONFIG_HOME="${XDG_CONFIG_HOME:-}"
  # Git Bash on Windows may be given C:\folder.
  case "$CONFIG_HOME" in
    [A-Za-z]:[/\\]*|\\\\*) if command -v cygpath >/dev/null 2>&1; then CONFIG_HOME="$(cygpath -u "$CONFIG_HOME")"; fi ;;
  esac
  case "$CONFIG_HOME" in
    /*) ;;
    *) IGNORED="$CONFIG_HOME"; CONFIG_HOME="${HOME:?install.sh: cannot locate the home directory}/.config" ;;
  esac
  # The system follows a link before it takes a .., and OpenCode does not.
  case "$CONFIG_HOME/" in
    */../*) echo "error: $CONFIG_HOME holds a .., which can lead OpenCode to another folder; name the folder without it." >&2; exit 1 ;;
  esac
  OC_DIR="${CONFIG_HOME%/}/opencode"
  ROOT_DIR="$OC_DIR"
  echo "Installing Stride Exploratory Testing for OpenCode into $OC_DIR/ (global)..."
else
  OC_DIR=".opencode"
  ROOT_DIR="."
  echo "Installing Stride Exploratory Testing for OpenCode into .opencode/ (project-local)..."
fi
DEST_AGENTS="$ROOT_DIR/AGENTS.md"

# These may be links, but what is there has to be a folder, or a file in the case
# of AGENTS.md. Looked at before anything is made, so that none of these stops an
# install half way.
for p in "$OC_DIR" "$OC_DIR/skills" "$OC_DIR/commands" "$OC_DIR/agents" "$DEST_AGENTS"; do
  if [ ! -e "$p" ] && [ ! -L "$p" ]; then continue; fi
  if [ "$p" = "$DEST_AGENTS" ]; then
    if [ ! -f "$p" ] || [ ! -r "$p" ] || [ ! -w "$p" ]; then echo "error: $p is not a file that can be read and written; move it away and re-run the installer." >&2; exit 1; fi
  elif [ ! -d "$p" ]; then echo "error: $p is not a folder; move it away and re-run the installer." >&2; exit 1
  fi
done

# Source: this script's directory if it holds the bundle, else a clone. Through
# `curl | bash` there is no script file, so there is no such directory. The
# current directory never counts as one: a project may have an AGENTS.md and a
# skills/ of its own.
SRC=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi
CLEANUP=""
trap '[ -n "${CLEANUP:-}" ] && rm -rf "$CLEANUP"' EXIT
if [ -z "$SRC" ] || [ ! -f "$SRC/agents/explorer.md" ] || [ ! -d "$SRC/skills/chartering" ]; then
  CLEANUP="$(mktemp -d)"
  echo "Downloading from $REPO..."
  git clone --quiet --depth 1 "$REPO" "$CLEANUP/stride-opencode-exploratory-testing"
  SRC="$CLEANUP/stride-opencode-exploratory-testing"
fi

# After a global install the agents may read their skills' files because their
# rules name the folder. The files name ~/.config/opencode, so the folder that is
# really used has to be written into them, and the one behind it too when a link
# leads there. A project install needs none of this: its skills are in the project.
# On Windows OpenCode writes a path as C:/folder, and Git Bash as /c/folder.
as_opencode() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s\n' "$1"; fi; }
mkdir -p "$OC_DIR"
SKILL_DIRS=""
if [ "$MODE" = "global" ]; then
  NAMED="~/.config/opencode/skills"
  if [ "$OC_DIR" != "${HOME:-}/.config/opencode" ]; then NAMED="$(as_opencode "$OC_DIR/skills")"; SKILL_DIRS="$NAMED"; fi
  REAL="$(cd "$OC_DIR" && pwd -P)/skills"
  if [ -d "$OC_DIR/skills" ]; then REAL="$(cd "$OC_DIR/skills" && pwd -P)"; fi
  if [ "$REAL" != "$OC_DIR/skills" ]; then SKILL_DIRS="$NAMED
$(as_opencode "$REAL")"; fi
  # A line end is looked for in each path by itself: SKILL_DIRS has one between two.
  for p in "${SKILL_DIRS:+$OC_DIR}" "${SKILL_DIRS:+$REAL}"; do
    case "$p" in
      *[[:cntrl:]\"\\*?]*)
        echo "error: $p holds a character that the agents' rules cannot carry; install elsewhere." >&2
        exit 1 ;;
    esac
  done
fi

# Every name the copy below creates must be absent, or the same kind of item as
# its source, and never a link: GNU cp writes through a link at a destination
# name and BSD cp stops on one, and a file where a folder goes (or the reverse)
# stops the copy part way. Only the top-level skills/, commands/ and agents/
# folders are followed when linked, as a linked settings folder is.
kind() { if [ -L "$1" ]; then echo link; elif [ -d "$1" ]; then echo dir; elif [ -e "$1" ]; then echo file; else echo none; fi; }
while IFS= read -r rel; do
  k="$(kind "$OC_DIR/$rel")"
  if [ "$k" = link ] || { [ "$k" != none ] && [ "$k" != "$(kind "$SRC/$rel")" ]; }; then
    echo "error: $OC_DIR/$rel is a link, or not the kind of item the installer puts there; remove it and re-run the installer." >&2
    exit 1
  fi
done < <(cd "$SRC" && find skills commands agents -mindepth 1)

# OpenCode discovers skills/, commands/, agents/ (plural) from the config dir.
mkdir -p "$OC_DIR/skills" "$OC_DIR/commands" "$OC_DIR/agents"
cp -a "$SRC/skills/."   "$OC_DIR/skills/"
cp -a "$SRC/commands/." "$OC_DIR/commands/"
for f in "$SRC/agents/"*.md; do
  # ENVIRON, not awk -v, which expands backslashes; and not sed, for & and | in a path.
  SKILL_DIRS="$SKILL_DIRS" awk '
    BEGIN { n = split(ENVIRON["SKILL_DIRS"], dirs, "\n"); from = "    \"~/.config/opencode/skills/" }
    n > 0 && index($0, from) == 1 {
      for (i = 1; i <= n; i++) print "    \"" dirs[i] "/" substr($0, length(from) + 1)
      next
    }
    { print }
  ' "$f" > "$OC_DIR/agents/$(basename "$f")"
done

# With XDG_CONFIG_HOME set, OpenCode does not read ~/.config/opencode, where
# older installers always wrote. Leave such an install alone and name it once, but
# not what is in a folder that a link makes the same as the new install's.
OLD_GLOBAL=""
OLD_DIR=""
if [ "$MODE" = "global" ] && [ -n "${HOME:-}" ] && ! [ "$HOME/.config/opencode" -ef "$OC_DIR" ]; then
  OLD_DIR="$HOME/.config/opencode"
  for f in "$SRC/commands/"*.md "$SRC/agents/"*.md "$SRC/skills/"*; do
    d="$(basename "$(dirname "$f")")"
    if [ -e "$OLD_DIR/$d/$(basename "$f")" ] && ! [ "$OLD_DIR/$d" -ef "$OC_DIR/$d" ]; then
      OLD_GLOBAL="${OLD_GLOBAL:+$OLD_GLOBAL, }$OLD_DIR/$d/$(basename "$f")"
    fi
  done
fi

# What installs before 0.8.0 also put into the shared folders. Leave those files
# where they are, here and in the older global install, since another extension may
# own one of the same name, and name them once at the end.
LEGACY=""
for dir in "$OC_DIR" ${OLD_DIR:+"$OLD_DIR"}; do
  for rel in lib/test-all.sh lib/test-all.ps1 lib/test-frontmatter.sh lib/test-frontmatter.ps1 \
    lib/test-structure.sh lib/test-structure.ps1 lib/test-agents.sh lib/.gitkeep \
    fixtures/example-charters.md fixtures/example-debrief.md fixtures/example-explorer-output.json \
    fixtures/example-session-sheet.md fixtures/.gitkeep skills/.gitkeep commands/.gitkeep agents/.gitkeep; do
    if [ -e "$dir/$rel" ]; then LEGACY="${LEGACY:+$LEGACY, }$dir/$rel"; fi
  done
done

# AGENTS.md orients the main agent; it belongs at the project (or config) root.
# Preserve any existing user-authored AGENTS.md by confining our content to an
# idempotent, clearly delimited managed block. A fresh file is created with the
# block; an existing file keeps ALL of its content and only the block is
# inserted or refreshed in place -- so re-running the installer never clobbers
# the user's own notes and never duplicates the guidance.
BEGIN_MARKER="<!-- BEGIN stride-exploratory-testing -->"
END_MARKER="<!-- END stride-exploratory-testing -->"
NOTE_MARKER="<!-- Managed by the stride-opencode-exploratory-testing installer; content between these markers is regenerated on each install. Add your own notes outside this block. -->"

# Build the managed block (markers fence the bundle content). Use a temp file so
# the destination is never read as a script -- we only ever pattern-match it.
MANAGED_BLOCK="$(mktemp)"
{
  printf '%s\n' "$BEGIN_MARKER"
  printf '%s\n' "$NOTE_MARKER"
  cat "$SRC/AGENTS.md"
  printf '%s\n' "$END_MARKER"
} > "$MANAGED_BLOCK"

# Locate a WELL-FORMED managed block: the first BEGIN marker line and the first
# END marker line, where END follows BEGIN. Only a well-formed pair triggers an
# in-place refresh -- an orphaned or malformed marker (e.g. BEGIN with no END)
# must NEVER truncate user content, so it falls through to the append path.
# Matching is WHOLE-LINE exact (`grep -nxF`): marker text embedded mid-line in
# user prose is not a block boundary. install.ps1 uses the same whole-line
# first-BEGIN / first-END / END-after-BEGIN semantics. (One known edge: a
# CRLF-ended marker line refreshes on install.ps1 but appends here — both
# outcomes still preserve user content.)
BEGIN_LINE=""
END_LINE=""
if [ -f "$DEST_AGENTS" ]; then
  # `|| true` keeps a no-match grep (exit 1) from tripping `set -euo pipefail`.
  BEGIN_LINE="$(grep -nxF "$BEGIN_MARKER" "$DEST_AGENTS" | head -1 | cut -d: -f1 || true)"
  END_LINE="$(grep -nxF "$END_MARKER" "$DEST_AGENTS" | head -1 | cut -d: -f1 || true)"
fi

if [ ! -f "$DEST_AGENTS" ]; then
  cp "$MANAGED_BLOCK" "$DEST_AGENTS"
  AGENTS_STATUS="created"
elif [ -n "$BEGIN_LINE" ] && [ -n "$END_LINE" ] && [ "$END_LINE" -gt "$BEGIN_LINE" ]; then
  # Refresh the well-formed block in place: keep everything before BEGIN and
  # everything after END, swapping the block between them.
  UPDATED="$(mktemp)"
  {
    # Guard the head call: `head -n 0` is illegal on BSD/macOS head, and
    # BEGIN_LINE is 1 whenever the block sits at the top of the file — the
    # exact state a fresh install produces, so re-installs hit this path.
    if [ "$BEGIN_LINE" -gt 1 ]; then
      head -n "$((BEGIN_LINE - 1))" "$DEST_AGENTS"
    fi
    cat "$MANAGED_BLOCK"
    tail -n "+$((END_LINE + 1))" "$DEST_AGENTS"
  } > "$UPDATED"
  # Into the file, not over it: AGENTS.md may be a link to a file you keep elsewhere.
  cat "$UPDATED" > "$DEST_AGENTS"
  rm -f "$UPDATED"
  AGENTS_STATUS="managed block updated; your content preserved"
else
  # No managed block, or an orphaned/malformed marker: append, never truncate.
  [ -s "$DEST_AGENTS" ] && [ -n "$(tail -c1 "$DEST_AGENTS")" ] && printf '\n' >> "$DEST_AGENTS"
  printf '\n' >> "$DEST_AGENTS"
  cat "$MANAGED_BLOCK" >> "$DEST_AGENTS"
  AGENTS_STATUS="managed block appended; your content preserved"
fi
rm -f "$MANAGED_BLOCK"

echo ""
echo "Stride Exploratory Testing for OpenCode installed."
echo ""
echo "Installed into $OC_DIR:"
echo "  Skills:   $(cd "$SRC/skills" && ls | tr '\n' ' ')"
echo "  Commands: $(cd "$SRC/commands" && ls | sed 's_^_/_; s_\.md$__' | tr '\n' ' ')"
echo "  Agents:   $(cd "$SRC/agents" && ls | sed 's_\.md$__' | tr '\n' ' ')"
echo "  AGENTS.md -> $ROOT_DIR/AGENTS.md ($AGENTS_STATUS)"
echo ""
echo "There is NO plugin to register in opencode.json — exploratory testing has no hooks."
if [ -n "$IGNORED" ]; then
  echo "Note: XDG_CONFIG_HOME does not hold an absolute path, so this install is in ~/.config/opencode. OpenCode uses the value as it is and will not list this install; set the variable to an absolute path and install again, or unset it."
fi
if [ -n "$OLD_GLOBAL" ]; then
  echo "Note: files with the names of this extension's are in ~/.config/opencode, probably from an older install. OpenCode does not read that folder while XDG_CONFIG_HOME is set (left in place; remove those that nothing else needs): $OLD_GLOBAL"
fi
if [ -n "$LEGACY" ]; then
  echo "Note: files with names that only older installs of this extension used are in the shared folders. This extension no longer uses them (left in place; remove those that nothing else needs): $LEGACY"
fi
echo ""
echo "Next steps:"
echo "  1. Restart OpenCode so it discovers the new commands (/charter, /explore, ...)."
echo "  2. Point a command at a running app you are authorized to test — e.g."
echo "     /charter <feature>, then /explore <feature>. The explorer never touches"
echo "     production or an unauthorized system."
