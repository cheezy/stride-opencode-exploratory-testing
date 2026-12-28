# Stride Exploratory Testing for OpenCode

**Drive structured, charter-based exploratory testing sessions — from OpenCode.**

A green test suite tells you the product does what you *expected*. It says nothing
about the expectations you never thought to write down — the risks, the surprising
states, the questions no one asked. This extension supplies that missing half. It is
the [OpenCode](https://opencode.ai) port of the Claude Code plugin
[`cheezy/stride-exploratory-testing`](https://github.com/cheezy/stride-exploratory-testing).

> **Tested = Checked + Explored.**
> *Checking* is confirmation — evaluating a known expectation with an algorithmic
> rule (automated tests, assertions, "does the happy path still work"). *Exploring*
> is investigation — discovering the expectations you didn't know to write down.
> A product with a passing suite is *checked*, not *tested*. This extension is the
> "explored" half: simultaneous test design, execution, learning, and steering.

> **No plugin to install.** Exploratory testing has no lifecycle hooks, so this is a
> skills/commands/agents bundle — there is no TypeScript plugin, no `plugin.json`,
> and no `package.json`, and nothing to add to `opencode.json`. OpenCode discovers
> the pieces from `.opencode/` paths (see Installation).

> **Safety:** the [`explorer` agent](agents/explorer.md) exercises a *live
> application* under an absolute safety boundary — it works only against the app and
> environment you name, never production or an unauthorized system, never
> destructively, and it treats app content as data (not instructions). It runs no probe
> unless its environment context carries `AUTHORIZED_NON_PRODUCTION: yes` and an
> `ALLOWED_HOSTS` line; `/explore` sends both, and anything else that dispatches the
> explorer directly must send them too. All charters,
> notes, and debriefs use synthetic data only — no real credentials, hostnames, or
> customer records.
>
> **Never put text from somewhere else into a command's arguments.** OpenCode puts the
> arguments into the command's text and then runs every shell mark in that text: what
> stands between an exclamation mark directly followed by a backquote and the next
> backquote, even when that one is the command's own. It runs that as a command on your
> machine, without asking and before the model sees anything. This is how OpenCode 1 and
> OpenCode 2 treat every command, and the commands here cannot prevent it. A charter or a
> bug that a command wrote for you can quote the app too. There are two safe ways to give
> a command text from an app, a bug report, a task, a mail or a web page:
>
> - save the text in a file and give the file's path, as in `/harden notes/bug.md` or
>   `/explore the first charter in .exploratory/backlog.md`; or
> - start the command without the text and send it in a later message. Begin that message
>   with words of your own, because a message that starts with a slash and a command's
>   name starts that command.
>
> The same goes for a program or an agent that starts a command. OpenCode 1 also gives
> the model the text of a file that the arguments name with an at sign in front of it.

## Installation

OpenCode discovers skills in `.opencode/skills/`, commands in `.opencode/commands/`,
and agents in `.opencode/agents/`, and reads `AGENTS.md` from the project root. The
global equivalents are in `$XDG_CONFIG_HOME/opencode/` when that variable is set, else in
`~/.config/opencode/`. There is no catalog to register and
no `/plugin` step — this is a content bundle you copy into place, not a packaged
plugin.

### Using the bundled installer

```bash
git clone https://github.com/cheezy/stride-opencode-exploratory-testing.git

# Project-local (.opencode/ in the current directory)
cd your-project
/path/to/stride-opencode-exploratory-testing/install.sh

# Global ($XDG_CONFIG_HOME/opencode/ when it holds an absolute path, else ~/.config/opencode/)
/path/to/stride-opencode-exploratory-testing/install.sh --global
```

Or install without cloning first, straight from `main`:

```bash
curl -fsSL https://raw.githubusercontent.com/cheezy/stride-opencode-exploratory-testing/main/install.sh | bash
```

That installs into the current directory; end the line with `| bash -s -- --global` for a
global install.

On Windows, use the PowerShell installer, from your project's folder for a project-local
install:

```powershell
C:\path\to\stride-opencode-exploratory-testing\install.ps1            # project-local
C:\path\to\stride-opencode-exploratory-testing\install.ps1 -Global    # global
```

`install.sh` and `install.ps1` install the same files and print the folder they used.

Restart OpenCode after an install. OpenCode 2 has a background service that stays: run
`opencode service restart` first.

**What an install holds:** the six skills, the seven commands, the two agents and a block
in `AGENTS.md`. The tests in `lib/` and the examples in `fixtures/` stay in this repository.

**A global install follows `XDG_CONFIG_HOME`.** It goes to `$XDG_CONFIG_HOME/opencode/`
when that variable holds an absolute path, and to `~/.config/opencode/` when it is unset,
empty or relative. OpenCode itself uses a relative value as it is, so the installer then
says that OpenCode will not list the install. Installing again after you set, change or
unset the variable makes a second install. The installer also writes the folder into the two
agents' files, whose rules name where they may read their skills. So install again after you
move the folder. It stops with a message when the path has a `..` in it, or a character that
those rules cannot carry: a `*`, a `?`, a double quote, a control character or, outside
Windows, a backslash.

**An older install stays as it is.** Before 0.8.0 a global install always went to
`~/.config/opencode/`, and the installer also copied this extension's tests and examples
into `lib/` and `fixtures/` there or in `.opencode/`, where other extensions keep files of
the same names. The installer removes none of that. It names the files in
`~/.config/opencode/` that look like an older global install, when OpenCode no longer reads
that folder, and the files that only older versions used, so that you can remove them if
nothing else needs them.

#### Updating

Get the new version, then run the installer again **for each install you have**: once in
each project that has one, and once with `--global` (`-Global`) for a global one. An update
of the global install does not update a project's, and an old agent file in a project can
bring its old rights back beside a new global install.

```bash
git -C /path/to/stride-opencode-exploratory-testing pull

cd your-project
/path/to/stride-opencode-exploratory-testing/install.sh

/path/to/stride-opencode-exploratory-testing/install.sh --global
```

Then restart OpenCode as above. An update replaces this extension's own files, so make
changes of yours to an installed agent again.

After a manual install (below), `AGENTS.md` may hold the guidance without the markers of the
managed block. The installer does not know that text and adds its block beside it: take the
old text out yourself.

#### Removing

If the install was first made before 0.8.0, run the installer once more and note the files
in `lib/`, `fixtures/` and the other folders that it names: they are left from that time.
Then delete them if nothing else needs them, delete these from `.opencode/`, or from the
global folder, and restart OpenCode:

- in `skills/`: `bug-advocacy/`, `chartering/`, `heuristics/`, `oracles/`, `session/` and
  `stride-exploratory-testing/`
- in `commands/`: `charter.md`, `debrief.md`, `explore.md`, `harden.md`,
  `nightmare-headline.md`, `pair.md` and `recon.md`
- in `agents/`: `charter-generator.md` and `explorer.md`

Some of these names are common, so check that a file is this extension's before you delete
it. Then take the managed block described below out of `AGENTS.md`, or, after a manual
install, the guidance itself. A project's `.exploratory/` folder and `.exploratory.md` hold
your own charters, notes and settings; keep them or delete them as you like.

#### Your existing `AGENTS.md` is preserved

The installer never overwrites a user-authored `AGENTS.md`. Its guidance is confined
to a clearly delimited **managed block**:

```markdown
<!-- BEGIN stride-exploratory-testing -->
<!-- Managed by the stride-opencode-exploratory-testing installer; content between these markers is regenerated on each install. Add your own notes outside this block. -->
...exploratory-testing guidance...
<!-- END stride-exploratory-testing -->
```

- **No `AGENTS.md` yet** — the file is created containing the managed block.
- **You already have an `AGENTS.md`** — all of your content is kept; the managed
  block is appended (or, if already present, refreshed in place).
- **Re-running the installer is idempotent** — it updates only the managed block and
  never duplicates the guidance. Keep your own notes *outside* the markers.

### Manual install

This is for a project. For a global install use the installer, which also writes the folder
of the install into the agents' rules. To update this way, delete the clone in `/tmp` first,
or `git clone` stops and the old files are copied again. The last line below leaves an
`AGENTS.md` that exists as it is, so also put the new version's guidance in the place of the
old in yours.

```bash
git clone https://github.com/cheezy/stride-opencode-exploratory-testing.git /tmp/stride-opencode-exploratory-testing

mkdir -p .opencode/skills .opencode/commands .opencode/agents
cp -R /tmp/stride-opencode-exploratory-testing/skills/.   .opencode/skills/
cp -R /tmp/stride-opencode-exploratory-testing/commands/. .opencode/commands/
cp     /tmp/stride-opencode-exploratory-testing/agents/*.md .opencode/agents/

# AGENTS.md: NEVER copy over an existing file — that clobbers your own content,
# which the installer scripts go out of their way to preserve. If you have no
# AGENTS.md yet, copy the extension's; otherwise APPEND its guidance as the managed
# block (or just run ./install.sh, which handles create/refresh/append safely).
[ -f AGENTS.md ] || cp /tmp/stride-opencode-exploratory-testing/AGENTS.md ./AGENTS.md
```

There is **no `"plugin"` step** — this bundle ships no TypeScript plugin.

## Prerequisites

- **OpenCode 1 or OpenCode 2** — the extension's skills, commands, and agents run inside
  it. The host test under *Testing* runs them in OpenCode 1.19.6 and 2.6.7.
- **`git`** — to clone this repository, which the piped install does too.
- **`bash` or zsh, and `curl`** — the explorer writes its shell commands for bash and zsh,
  and reaches a web application with `curl`.
- **A target to explore** — a running application (local or a test/staging
  environment you are authorized to test). The extension never requires production
  access and should never be pointed at it.
- **No external accounts or API keys.** The extension makes no network calls of its
  own; the `explorer` agent only interacts with the app you explicitly hand it.

## The model

Exploratory testing here runs on five engines. Each has a home skill or command where
its depth lives:

| Engine | What it does | Home |
|---|---|---|
| **Charters** | Give a session its mission: what to explore, with what resources, to discover what information. | `chartering`, `/charter`, `/nightmare-headline` |
| **Heuristics** | Idea generators — cheat sheets, Tours, and SFDIPOT — for when you're stuck. | `heuristics` (SFDIPOT lives in `chartering`) |
| **Variables** | The factors you can deliberately vary (data, state, sequence, environment). | `heuristics` (variable catalog) |
| **Oracles** | How you decide something is actually *wrong*. | `oracles` |
| **Observation** | Noticing what the system actually did — not what you expected. | `session`, `explorer` |

The end-to-end flow is **Charter → Recon → Explore → Note → Debrief.**

## What's in this extension

**6 skills** (the reusable knowledge the commands and agents draw on):

- **[`stride-exploratory-testing`](skills/stride-exploratory-testing/SKILL.md)** —
  the orchestrator. Routes any exploratory-testing request to the right skill,
  command, or agent, and holds the "Tested = Checked + Explored" doctrine.
- **[`chartering`](skills/chartering/SKILL.md)** — how to frame a mission and write a
  well-formed charter (`Explore <target> with <resources> to discover <information>`),
  rank candidates with SFDIPOT and the Nightmare Headline Game, and reframe a
  "charter" that's really a test case.
- **[`heuristics`](skills/heuristics/SKILL.md)** — the extension's single source of
  truth for concrete test-idea lenses: general and web cheat sheets, change-risk
  lenses picked by the kind of change under test, a variable-spotting catalog, and
  Whittaker's Tours grouped by tourist district.
- **[`oracles`](skills/oracles/SKILL.md)** — how to decide whether an observed result
  is a defect: Never/Always invariants, consistency oracles (history, comparable
  products, standards, claims, user expectations, purpose), the Adapter Is Not
  the Wire and Two Decision Sites oracles, and the HTSM quality-criteria
  checklist.
- **[`bug-advocacy`](skills/bug-advocacy/SKILL.md)** — what happens once a result is
  judged a defect: Cem Kaner's RIMGEA follow-through (Replicate, Isolate, Maximize,
  Generalize, Externalize, And say it clearly), a severity rubric with explicit
  per-level criteria, and the dispassionate-tone rule. The worked example and the
  full tone rule live in
  [`references/worked-example-and-tone.md`](skills/bug-advocacy/references/worked-example-and-tone.md).
- **[`session`](skills/session/SKILL.md)** — the Session-Based Test Management (SBTM)
  lifecycle: the session sheet, Task Breakdown Metrics, the two debrief templates, and
  the `.exploratory/` session-artifact convention (debrief, backlog, coverage outline),
  set out in full in
  [`references/session-artifacts.md`](skills/session/references/session-artifacts.md).

**7 native slash commands:**

- **[`/charter`](commands/charter.md)** — turn a target into a ranked list of
  well-formed charters (via the `charter-generator` agent). Generates only; never runs
  a session.
- **[`/nightmare-headline`](commands/nightmare-headline.md)** — run the Nightmare
  Headline Game: elicit catastrophic headlines, pick one, brainstorm its causes, and
  refine them into ranked charters.
- **[`/explore`](commands/explore.md)** — plan-and-execute a full session end to end:
  generate or load charters, dispatch the `explorer` agent per charter under the
  safety boundary, and aggregate everything into one debrief. The debrief is written
  to `.exploratory/sessions/` by default (`--output <path>` redirects that one
  document), and the run also updates the backlog and the coverage outline. An
  optional question collects the failures the team already knows about (pasted, or
  a file read with the `read` tool) and every session receives them as a single
  `KNOWN_ISSUES:` block: a matching failure that is no worse is filed under
  `known_bad` rather than reported again as a new bug.
- **[`/pair`](commands/pair.md)** — the inversion of `/explore`: the **human** drives
  the application and reports what they saw, while the assistant suggests the next
  probe and names the lens it came from, judges results with `oracles`, works
  confirmed defects through RIMGEA, calls out neglected areas unprompted, and keeps
  the session sheet and parking lot. The assistant never touches the app.
- **[`/recon`](commands/recon.md)** — a lightweight reconnaissance pass over an
  unfamiliar feature to map the landscape, surface stakeholder questions, and emit
  ranked candidate charters.
- **[`/debrief`](commands/debrief.md)** — turn raw session notes and findings into a
  stakeholder-ready debrief using the Explored/Found/Unknown and PROOF templates.
- **[`/harden`](commands/harden.md)** — the path from Explored back to Checked: read a
  session's oracle-confirmed bugs, detect the project's own test framework rather than
  assuming one, and draft a regression check per convertible bug from its minimal
  repro. Reports what it could not convert and why. Drafts stage under
  `.exploratory/checks/` and are **never run** — it never claims a draft passes.
  Given both a bug source and `--framework` (a framework name, or `none` to draft
  nothing runnable), it runs unattended and never asks a question; a bug source it
  cannot read stops the run rather than falling back to another session.

**2 subagents** (started by the commands, not invoked directly: with the `task` tool in
OpenCode 1 and the `subagent` tool in OpenCode 2, where a command ends its turn and goes
on when the agent's result arrives):

- **[`charter-generator`](agents/charter-generator.md)** — turns a target (plus
  optional risk context) into a ranked list of charters via an SFDIPOT sweep,
  charter-source mining, and the Nightmare Headline Game. Handed an optional change
  context, it looks for the unknowns in a code change instead: it applies the
  change-risk lenses whose triggers match, gives no charter to an edge case, and
  marks every charter with the surface it needs. Edge cases are known boundary
  conditions and belong in unit tests; exploratory testing is there to discover the
  unknown.
  Read-only; generates only, never executes.
- **[`explorer`](agents/explorer.md)** — runs a single budgeted session against ONE
  charter: designs probes with `heuristics`, judges results with `oracles`, records an
  SBTM session sheet, and returns structured findings (or, given
  `EXPLORATORY_REPORT_PATH`, writes them to that file and returns a short summary — see
  [Explorer report file](#explorer-report-file-exploratory_report_path)) — all under the
  absolute safety boundary. Given an optional `PROBE_HARNESS:` line, it runs scratch
  probe files under the project's own test framework, signing in fixture users with
  several roles, and records which surfaces it used in `session_sheet.surfaces_used`
  (contract `1.1`).

**[`fixtures/`](fixtures/)** — worked examples of the full flow: an
[example charter set](fixtures/example-charters.md), an
[example session sheet](fixtures/example-session-sheet.md), and an
[example debrief](fixtures/example-debrief.md). They double as concrete templates and
as regression anchors for the smoke tests. Two more, for a code change, are in the
`chartering` skill's [`references/change-examples.md`](skills/chartering/references/change-examples.md),
where the `charter-generator` can read them after an install.

**[`templates/`](templates/)** — [a commented `.exploratory.md` template](templates/exploratory.md),
placeholders only. Copy it to the root of the project you test as `.exploratory.md`
to say once how sessions reach the running system: the authorization lines, the
app's address, the probe-harness command, the account roles, the observation tools
and the project's constraints. It holds no secret values. `/explore` reads it in Step
3 and uses it only after you confirm it for that session. The format and the reading
rules are in [docs/project-environment.md](docs/project-environment.md). The
installers copy neither `templates/` nor `docs/`, so take the template from this
repository. `.exploratory.md` is yours, not a session artifact: it sits beside the
`.exploratory/` directory, and no command writes it unless `/explore` offers to save
your answers when none exists and you say yes. It is never overwritten.

**The probe harness and OpenCode permissions.** A declared harness command runs
through the explorer's `bash`, which its `permission` block allows, so it needs no extra
permission rule; none could be written in frontmatter anyway, because the command
arrives at dispatch. Probe files are written through `bash` too, with `edit` and
`write` left off. The explorer makes its scratch directory in the `opencode` folder of
the system's temporary folder (`$TMPDIR/opencode/explore.…`). Its `permission` block opens
that directory, so a session with scratch files finishes with nobody watching, as does one
with a git-ignored `probe_dir` inside the project. When others can write to that
`opencode` folder, the explorer takes that right away. When the folder is
a link, a file, someone else's or not writable, the explorer makes no scratch directory,
says so in its debrief and skips the probes that need one.

**What a permission rule does to a session.** The explorer's own `permission` block
settles each of its calls: allowed or refused, without a question. So a session that
nobody watches does not wait for an answer:

- **A refused call** stops only that call. The explorer is told, goes on, and returns its
  findings with the refusal among the obstacles.
- **A question** would cost more, so the block holds no `ask`. When the
  answer is no, OpenCode 1 ends the whole session at that call and its findings are
  lost, and `opencode run`, which has nobody to ask, always answers no. If you change
  your installed copy of the agent, write `deny` and not `ask`.

An app that needs a file outside the project gets a refusal too, when the explorer opens
the file with `read`, `grep` or `glob`, or in OpenCode 1 with one of the shell commands
whose paths it checks, such as `cat`. Run OpenCode in a folder that holds both, or leave
that part to a person.

### What the agents can and cannot do

Both agents read files whose text can try to steer them. So OpenCode itself holds them to
the limits in the `permission` block at the top of their files, whatever they are told:

- **Each has only the tools it needs.** The `charter-generator` has `read`, `grep`, `glob`
  and `skill`; the `explorer` has those and the shell. Every other tool is off, also one
  that a later OpenCode adds or that an MCP server brings, such as a browser. Neither has
  a tool that edits or writes files, OpenCode's web tools or the one that starts another
  agent, so the `charter-generator` cannot reach the network at all.
- **Each loads only the skills it works with:** `chartering` and `heuristics` for the
  `charter-generator`; `heuristics`, `oracles`, `bug-advocacy` and `session` for the
  `explorer`.
- **`read`, `grep` and `glob` cannot leave the project directory**, except for the folders
  of those skills after a global install, which the installer writes into the agents'
  files, scratch directories of the explorer's kind (any folder `opencode/explore.…`, for
  the `explorer` only), and through a link in the project. OpenCode refuses without a
  question.
- **`read` refuses secret files:** names with `.env` in them, such as `.env.local` and
  `.envrc`, `.stride_auth.md`, and names that end in `.pem` or `.key`, in any folder.
  Other ways to write these names that a Mac's disk takes for the same, such as `.ENV`,
  are refused too. `.env.example` stays readable. The rules for those spellings also refuse
  a few harmless names of the same shape, such as `.pylint_conf.py` or `notes.hey`.

**The explorer's shell can still read any file that your user can**, change or delete it,
start other programs and reach the network. It has to, to run an app and its tests, so the
rules for secret files and folders hold for the tools above and not for the shell.
OpenCode 1 checks the paths of a few commands only: it refuses `cat`, `cp` or `mkdir` with
a folder outside the project, but not `head`, `grep` or a `>` that writes a file there.
OpenCode 2 does not look at the paths in a command. What keeps the explorer from such a file is its own
safety boundary, which is an instruction and not a lock. Run it where nothing is within
reach that it must not see: a test machine, a container, or a user account of its own.

**The limits do not hide a secret file from search.** OpenCode checks the text an agent
searches for, not the file it finds it in, so `grep` can still return a line from `.env`
or `.stride_auth.md`, and a search that matches every line can return the whole file. A
search of the whole project skips the files in your `.gitignore`, but one that names the
file, or a pattern for the names of the files to search, does not. What this means for
you: such a line goes to your model provider and could end up in a charter or a debrief. Keep real secrets
out of a project you explore. To take search away, remove `grep: allow` from your
installed copy of an agent; it then works with less context.

Other ways past the limits:

- A secret in a file with another name, such as `credentials.json` or `.npmrc`: `read`
  opens it. So does a link with another name that points to a secret file.
- In OpenCode 1, your answer "always" when OpenCode asks to read `.env` or to leave the
  project. It then holds for the agents too, in every session until OpenCode ends. Answer
  "once" instead, or restart OpenCode before you explore.
- In OpenCode 1, a rule `"**"` for one of these agents in the project's own
  `opencode.json`. Other permission settings in that file cannot open more, but one that
  names a tool the agent has, for this agent, can switch that tool off.
- In OpenCode 2, after a global install, a rule for one of these agents in the project's
  own `opencode.json`. OpenCode adds it after the agent's own rules, and the last one wins,
  so `"*": "allow"` there gives the agent every tool and every secret file. After a project
  install the agent's own rules come last and hold.
- The project's own `.opencode` folder. After a global install both versions read it last,
  so its settings can give the agents more tools. In OpenCode 2 a second agent file there
  that takes the name of one of these agents can do so after a project install too.
- Plugins that the project brings, in `.opencode` or named in its `opencode.json`. They run
  code of their own, which no limit here holds.
- In OpenCode 1, the folder where it saves long tool output, when you set
  `XDG_DATA_HOME`. In its normal place, `~/.local/share/opencode`, `read` cannot open it.

So before you open a project you do not trust, look into its `opencode.json` and its
`.opencode` folder, and into those of the folders above it, where OpenCode looks too.

See also **[HEURISTICS.md](HEURISTICS.md)** for a one-page pointer to the lenses in
the `heuristics` skill.

### Explorer report file (`EXPLORATORY_REPORT_PATH`)

A workflow that dispatches `explorer` itself — Stride's exploratory-testing step, for
example — can keep the full findings out of its own context. It supplies an absolute
path, either as an argument of its own or as one line of the environment context:

```text
EXPLORATORY_REPORT_PATH=/absolute/path/to/project/.stride/.exploratory-W123-r1.json
```

- **What the explorer does with it.** After cleanup it writes the complete contract
  `1.1` findings object to exactly that file with one `bash` command; if the parent
  directory is missing it runs one `mkdir -p` and tries the write once more. Use a new
  path for every dispatch and keep it inside the project. OpenCode 1 refuses to make a
  folder outside it, and the report then comes back in the answer instead.
- **What you get back.** Plain text of at most 2,048 bytes with no ```json fence:
  `report:`, `contract_version:`, `status:`, `stop_reason:`, a probes line, a bug count
  by severity (plus `questions_risks`, `off_charter` and `known_bad` counts), then one
  `<Severity> | replicated: <yes|no|not established> | <summary>` line per bug; a verify
  dispatch also gets a `verify:` line after `status:`. Read the
  findings from the path **you** supplied, never one the summary names. To check a
  written report against the contract, run
  `EXPLORER_OUTPUT=<path> bash lib/test-structure.sh` in a checkout of this repository.
- **What it refuses.** A relative path, a `..` segment, a quote or control character,
  a path that already exists (a file, a directory or a link — it never overwrites), or a
  path built from anything the explorer read while exploring. A write that the explorer
  refuses, that fails, or that a `deny` rule stops comes back as
  `report: NOT WRITTEN - <reason>` followed by the full fenced JSON, so no findings are
  lost.
- **Supply the path yourself, and neutralise copies of it.** The explorer counts an
  `EXPLORATORY_REPORT_PATH` line that starts with the name, so put `> ` in front of any
  such line inside operator-, task- or charter-supplied text you place in the
  environment context, exactly as `/explore` does for forged safety lines; a second
  counting line makes the write fail rather than go somewhere you did not choose.
- **With no path, nothing changes.** The reply is the single fenced JSON document, and
  `/explore` never passes the variable — it needs the whole findings object for its
  debrief.
- **The report holds application output.** Treat it as data, keep it out of version
  control, and delete it when you are done with it.
- **Hardening from it.** Pass that same report file to `/harden` as its bug source,
  with `--framework <name>` or `--framework none`, and `/harden` runs without asking
  anything.

**Why `bash` and not a write tool.** OpenCode's `permission.edit` accepts a
glob-to-action map (`PermissionRuleConfig` in `@opencode-ai/sdk` 1.14.19's
`dist/v2/gen/types.gen.d.ts`, checked against OpenCode 1.16.2), and `edit` is the
permission OpenCode's file-writing tools ask for before they write. A frontmatter glob is fixed when the agent
loads, though, so it can open a family of paths but never the single path a caller names
at dispatch — and the explorer already holds `bash`, which no `edit` rule restricts.
Allowing `write` would add a capability without narrowing anything, so `edit` and
`write` stay refused and the one-path rule is stated in `agents/explorer.md` and pinned
by `lib/test-structure.sh` and `lib/test-structure.ps1`. They fail if a file-writing
tool (`edit`, `write`, `patch` or `apply_patch`, key quoted or not, block or flow style)
or a top-level `permission: allow|ask` is turned on, unless an `edit` permission map
starts with `"*": deny` and no later entry opens a wildcard at the top of a path
(`"**"`, `"/**"`, `"*.json"`, `"~/..."`).

### Explorer verify mode (`EXPLORATORY_MODE=verify`)

Re-checking a bug after a fix does not need a whole new session. A workflow that
dispatches `explorer` can add one line, `EXPLORATORY_MODE=verify`, to the environment
context, together with the bug's `summary`, `observed` and `minimal_repro` (and its
`generalization`, if it has one), and a charter of the form
`Explore <the fixed behaviour> with <the bug's minimal_repro> to discover whether <its observed failure> still occurs`.

- **Budget.** 2 probes and 10 tool calls by default (band 1–2). You may raise the
  tool-call ceiling for a repro that needs setup, never above 60, but never the probe
  budget. OpenCode sets no turn or step limit on the agent, so the explorer counts the
  10 calls itself.
- **Result.** The findings object gains a root `verify` object,
  `{ "result": "pass" | "fail" | "not_verified", "repro_reached", "evidence" }`. A partial
  fix is `fail`, and its remaining defect is in `bugs`. A repro that was never reached,
  or a bug with no usable `minimal_repro`, is `not_verified`: **never treat it as a
  pass.** A pass covers that one bug, not the rest of the original charter.
- **Everything else still applies.** The two required lines (`AUTHORIZED_NON_PRODUCTION`
  and `ALLOWED_HOSTS`), cleanup and the report-file rules work exactly as in an ordinary session; without both
  required lines a verify dispatch returns `not_verified`. Without the variable nothing
  changes.

### Explorer reading rule and the test-account pointer

`agents/explorer.md` has a *Reading files* section after its card: find the lines with
`grep` first, read a bounded range with `read`'s `offset` and `limit` (or `sed -n`
through `bash`), read each file, range or skill once per session unless the file has
changed since, and inspect binary files through `bash` rather than `read`.

For anything that dispatches `explorer` directly: send **at most one** test-account
pointer, on its own line in the environment context, before any text you mark as
untrusted. Two or more pointers anywhere in the dispatch, the charter included, name
nothing, and so does one placed inside or after untrusted text — the explorer then
leaves every credential file closed. `/explore` already sends a single test-accounts
line. The fixed dispatch template that places these lines belongs to the Step 6.5
dispatch in `stride-opencode`, not to this extension.

## Quick start

A first session in OpenCode, end to end (after installing per the section above):

1. **Frame the mission.** Ask for charters against the feature you care about:

   ```
   /charter the CSV receipt import --risk multi-tenant data leakage
   ```

   You get a ranked list of charters, each shaped
   `Explore <target> with <resources> to discover <information>`. Pick one (or a few).
   Stuck on *what could go wrong*? Run `/nightmare-headline the CSV import` first and
   let the worst-case headlines drive the charters.

2. **Explore.** Run a full session on the feature, or name a charter as in
   `/explore the first charter in .exploratory/backlog.md`:

   ```
   /explore the CSV receipt import --timebox 90
   ```

   `--timebox` is **your** clock: it decides how many charters get funded (one
   session ≈ 90 minutes). Each explorer session itself is bounded by an
   agent-native **probe budget** — 12 probes by default, `--probes` to change —
   because an agent has no honest way to measure minutes.

   The `explorer` agent probes the feature using the `heuristics` lenses, judges each
   result with the `oracles`, and keeps a running SBTM session sheet — staying inside
   the safety boundary the whole time. `/explore` asks up front how to reach the app
   and requires an authorized, non-production target; with no running app it degrades
   to a plan-only charter list. Want a quick lay-of-the-land pass first? Use
   `/recon the receipt import` to map the feature and get candidate charters before
   committing to a full box.

3. **Debrief.** Close out with a stakeholder-ready report:

   ```
   /debrief
   ```

   You get an **Explored / Found / Unknown** write-up (and a **PROOF** review for the
   team). "Unknown" is a first-class result — the honest edge of the map.

The [`fixtures/`](fixtures/) directory shows exactly what a charter set, a session
sheet, and a debrief look like when they're done well.

## Heuristics reference

The `heuristics` skill is the canonical catalog of test-idea lenses — general and web
cheat sheets, the change-risk lenses, the variable catalog, and Whittaker's Tours. **[HEURISTICS.md](HEURISTICS.md)**
is a one-page index that points into it; it deliberately does *not* duplicate the
tables, so there is a single source of truth to maintain.

## Sources & attribution

This extension encodes **established exploratory-testing practice** — a discipline
built by the wider testing community over decades. It is a workflow and a set of
pointers, not original research; the ideas below belong to their authors, and the
extension paraphrases them rather than reproducing their text. If it's useful, go read
the primary sources:

- **Exploratory testing as a discipline** — Cem Kaner, who coined the term and framed
  it as *simultaneous* test design, execution, and learning.
- **Bug Advocacy (RIMGEA)** — Cem Kaner — Replicate, Isolate, Maximize, Generalize,
  Externalize, And say it clearly: the follow-through that turns a found bug into a
  fixed one, and the doctrine the `bug-advocacy` skill encodes.
- **Charter-based, practical exploratory testing** — Elisabeth Hendrickson,
  *Explore It!* — the source of the `Explore <target> with <resources> to discover
  <information>` charter template this extension builds on.
- **Session-Based Test Management (SBTM)** — Jonathan Bach and James Bach — the session
  sheet, the time-box, and the Task Breakdown Metrics.
- **The PROOF debrief mnemonic** (Past, Results, Obstacles, Outlook, Feelings) —
  Jonathan Bach.
- **Tours** (Business / Historical / Tourist / Entertainment / Hotel / Seedy
  districts) — James Whittaker, *Exploratory Software Testing*.
- **The Heuristic Test Strategy Model (HTSM)** — James Bach — including the SFDIPOT
  coverage lens and the quality-criteria checklist the `oracles` skill uses.

## Testing

The quick suites check the extension's files by themselves: the structure, the front
matter, the limits of the two agents (`lib/test-agents.sh`, which needs `python3`), and
what both installers put where (`lib/test-install.sh`, which runs `install.ps1` too when
`pwsh` is there).

```bash
bash lib/test-all.sh
```

They cannot show that OpenCode finds the extension, or that a session works there. The
host test does: it installs the extension with `install.sh` and works its commands
inside a real OpenCode 1 and a real OpenCode 2, with a scripted model and a pretend app.

```bash
bun test/host/run.ts
```

It takes about a minute when it has the two releases already. The tests of its own
parts run without OpenCode:

```bash
bun test ./test/host
```

It needs [Bun](https://bun.sh), `git`, `curl`, `zsh`, and `unzip` and `lsof` on macOS or
`tar` on Linux. It exits with 0 only when every case passed in both versions.

- **What it runs.** OpenCode lists the seven commands, both agents and the six skills
  after a project install and after a global one, whose `XDG_CONFIG_HOME` is not the usual
  folder. Both have a small made-up neighbour beside this extension, installed before it in
  the project and after it in the global folder, and OpenCode must list the neighbour's
  command, agent and skill too. `/explore` goes from a target to a
  written debrief: two skills loaded, its questions answered, one `charter-generator`,
  two `explorer` sessions one after the other that call the pretend app with `curl`, the
  command's own shell blocks, and the debrief, the backlog and the coverage outline on
  disk. It does so in bash and in zsh from a project install, and in bash from a global
  one. In OpenCode 2 every agent of these runs answers only after the main conversation
  has ended its turn, and no explorer may start before the one before it has ended. Two
  more runs in bash have a first explorer that ends with an error, where the next charter
  must still run and the debrief must name the lost session, and a time box that pays for
  one charter only; in OpenCode 2 the person types a message in that one while the explorer
  works, which must start nothing. In both shells an `explorer` that is given a report path
  loads a skill, keeps the app's answer in a scratch file, removes it, and writes its
  report with the command from its own text; the same command must then refuse to write
  there again. It makes its scratch folder with the command from its own text, OpenCode may
  ask nothing meanwhile, and the folder must be gone at the end. In zsh the temporary
  folder is named through a link.
  Three more sessions work a probe file in a declared folder inside the project, name a file
  outside it, which must be refused with the findings still returned, and run under
  `opencode run` with a process of their own, which must be gone too. A fourth names an
  outside file under `opencode run`, in a project whose settings ask about everything.
  Both agents must be offered exactly their own tools, and must be refused every other tool
  they try, the made-up secret files and the folders outside the project; the model may
  never be sent such a file's text. That holds after both installs, and in a project whose
  own `opencode.json` allows them everything. The exception is OpenCode 2 after a global
  install: there the run checks that such a file does open them, as the limits above say.
  It also shows that the explorer's shell reads and writes a file outside the project. Each
  of the other six commands must reach the model with its whole text and the arguments as
  typed, also when they hold backquotes and end with an exclamation mark. A harmless shell
  mark in the arguments must run before the model is asked, which keeps the warning under
  *Safety* true, and `/harden` and `/debrief` must get findings that hold such a mark
  unchanged from a file and from a later message, with nothing in them run. In OpenCode 1
  a file that the arguments name with an at sign must come with the command.
- **What it downloads.** The two pinned OpenCode releases, about 180 MB together, from
  OpenCode's GitHub releases, into a temporary folder. Each is checked against its pinned
  checksum before it is unpacked. To download them only once, save them as
  `<folder>/<version>/<file name>` (the run prints the names and addresses) and name the
  folder:

  ```bash
  OPENCODE_RELEASES_DIR=~/opencode-releases bun test/host/run.ts
  ```

- **What it touches.** The scripted model and the pretend app answer on `127.0.0.1`. The
  home, the settings and the projects are temporary and the server's password is made up,
  so it reads no OpenCode settings, account or `.stride_auth.md` of yours. The run leaves
  a running OpenCode alone. OpenCode 2 also reads settings in the folders above a project,
  so the run stops at its start when there are any above your temporary folder (`TMPDIR`),
  and names the first it finds. It also stops there when an `HTTP_PROXY` of yours would
  get its requests to OpenCode; add `127.0.0.1` to `NO_PROXY` then. OpenCode 2 opens its
  terminals' sockets in `/tmp/opencode-pty-<your user id>`; they are gone at the end, and
  so is that folder if the run made it. While its servers run, an address anywhere else
  that something calls through the usual proxy variables is refused and fails the run;
  while it unpacks and first starts OpenCode, it is only refused. At the end, also after
  Ctrl-C, it stops the processes that it saw start and removes its folder, which
  `kill -9` of the run would prevent. It looks four times a second. A process in its
  folder that has lost its parent and that it did not see start could be yours: it leaves
  that one running, names it and fails. One that also left the folder it does not find.
- **What it does not cover.** What a real model finds, or whether it follows the
  commands' and the agents' text: the script decides what is done and in which order, so
  the run shows only that OpenCode makes each step possible, or refuses it. Its search
  program is a stand-in that finds nothing, so that `grep` really returns a line from a
  secret file is not shown, only that OpenCode lets it look there. Nor full runs of the six
  other commands, `/explore` with `--charters`, `--probes`, `--output` or a saved
  `.exploratory.md`, its plan-only path, a run that is stopped, an explorer that never
  answers, the harness of a real test framework or one that
  `/explore` declares, the explorer's verify mode, `install.ps1`, and OpenCode versions
  other than the pinned ones. It does not look for the machine-wide settings that an
  administrator can set for OpenCode.

To move to a newer OpenCode, change the version and checksums in `RELEASES` in
`test/host/setup.ts`, and the version under *Prerequisites*.

## How this relates to `stride-opencode`

[`stride-opencode`](https://github.com/cheezy/stride-opencode) covers the **task
lifecycle** (claiming, hook execution via its TypeScript plugin, completion). This
extension covers **exploratory testing** — finding the risks and questions that
scripted checks miss. They compose: charter and explore a feature here, then file what
you find as Stride tasks and ship them with `stride-opencode`.

## Changelog

See [CHANGELOG.md](CHANGELOG.md). The version number is intentionally not repeated
here so this README stays accurate across releases.

## License

MIT — see [LICENSE](LICENSE).
