# Changelog

All notable changes to the Stride Exploratory Testing extension for OpenCode are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.8.0] - 2026-12-28

This release was tested inside the real OpenCode 1.19.6 and 2.6.7 programs, with a scripted model. **Get the new version (`git pull` in your clone), run the installer again in each project that has an install, and with `--global` (`-Global`) for a global one, then restart OpenCode (with OpenCode 2, run `opencode service restart` first).** Updating the global install does not update a project's. The agents, the commands and some skills changed, and an old agent keeps its old rights until then.

Three things to know when you update:

- **In 0.7.0 and earlier both agents could read a project's `.env` and other secret files without a question, when a text they read told them to.** What an agent reads goes to your model provider and can end up in a charter or a debrief. If you explored a project or an application whose text you do not trust, judge for yourself whether to replace the secrets that were within reach. `read` now refuses names with `.env` in them, `.stride_auth.md`, and `.pem` and `.key` files. It still opens a secret in a file with another name, and the explorer's shell and `grep` can still reach all of them: see *What the agents can and cannot do* in `README.md`.
- **The `explorer` no longer gets a browser** or another tool that you added to OpenCode. *Changed* below says how to give it one again.
- **With `XDG_CONFIG_HOME` set to a full path other than `~/.config`, a global install now goes to another folder than before.** The installer names what it finds of an older one in `~/.config/opencode/`, and leaves it there.

### Added

- **A test that works the commands inside the real OpenCode programs** (W3400). `bun test/host/run.ts` installs the extension with its own installer, starts the pinned OpenCode 1 and OpenCode 2 with a scripted model and a pretend app on `127.0.0.1`, and checks the listings, a whole `/explore` in bash and zsh, the explorer's own steps with its report file, what both agents must not be able to do, and the text the other six commands send. The *Testing* section of `README.md` says what it needs, downloads and leaves out. It is not part of the quick suites.
- **`lib/test-agents.sh`, a suite for the limits of the two agents** (D573). It reads the front matter of the agent files the way OpenCode does, and fails when one loses its deny-all entry, puts it last, brings back a `tools` map, or allows a tool, a skill, a secret file or a folder that its own text does not need. `lib/test-all.sh` runs it, and `lib/test-all.ps1` does when `bash` and `python3` are there.
- **`lib/test-install.sh`, a suite for the two installers** (D576). It runs `install.sh`, and `install.ps1` when `pwsh` is there, in temporary folders and checks what each puts where. `lib/test-all.sh` runs it, and `lib/test-all.ps1` does when `bash` is there.

### Changed

- **An install no longer holds this extension's tests and examples** (D576). The installers copied `lib/` and `fixtures/` into the OpenCode folder, where other extensions put files of the same names, so the last one installed replaced the others'. An install is now the skills, the commands, the agents and the block in `AGENTS.md`. The two worked examples of change mode, which the `charter-generator` can use, moved from `fixtures/example-charters.md` into the `chartering` skill, as `references/change-examples.md`.
- **The `explorer` no longer gets a browser or another tool that you add to OpenCode** (D573). Until now it was offered every tool that its file did not switch off, such as one from an MCP server, and used it for rendered pages. Its tools are now `read`, `grep`, `glob`, `bash` and `skill`. A charter that needs a rendered page ends as blocked with `no_observation_surface`, as it already did without a browser, and is one for you or for the main conversation. To give your explorer a browser again, allow that tool in the `permission` block of your installed copy.

### Fixed

- **A global install now goes where OpenCode looks for it** (D576). OpenCode reads its global settings from `$XDG_CONFIG_HOME/opencode/` when that variable is set. The installers always used `~/.config/opencode/`, so with the variable set to another folder OpenCode listed none of the commands, agents and skills.
  - `install.sh --global` and `install.ps1 -Global` use `$XDG_CONFIG_HOME/opencode/` when the variable holds an absolute path, and `~/.config/opencode/` when it is unset, empty or relative. They print the folder that they used.
  - The agents' rules let them read their skills' files in `~/.config/opencode/` only. The installers now write the folder of the install into them, and the folder behind a link too.
  - An update removes nothing. When OpenCode no longer reads `~/.config/opencode/`, the installers name the files there that look like an older global install. They also name the files in `lib/`, `fixtures/` and the other folders whose names only older versions of this extension used, so that you can remove what nothing else needs.
  - They stop before they copy anything when a file or folder that they would write inside `skills/`, `commands/` or `agents/` is a link or the wrong kind of item; when one of those three folders, the OpenCode folder or `AGENTS.md` is the wrong kind of item or a link to nothing (a link to a folder, or to a file for `AGENTS.md`, is followed); when `AGENTS.md` cannot be read and written; when the home folder is not known and `XDG_CONFIG_HOME` gives none; or when the folder's path has a `..` or a character that the agents' rules cannot carry.
  - `install.sh` read from standard input, as `curl | bash` does, no longer takes the current folder for the extension when it holds an `AGENTS.md` and a `skills/` folder. `install.ps1 -Global` works without `USERPROFILE` when `XDG_CONFIG_HOME` is set, with a `[` in the path, and with an empty `AGENTS.md`.
  - Both installers write into an `AGENTS.md` that is a link to a file. An update with `install.sh` used to put a plain file in the link's place.

- **The commands now say that OpenCode runs shell marks in their arguments, and no longer turn an exclamation mark at the end into one** (D575). OpenCode puts the arguments into a command's text and then runs what stands between an exclamation mark directly followed by a backquote and the next backquote, even when that one is the command's own, on your machine and before the model sees anything. Four commands called their arguments text that is never executed, `/harden` and `/debrief` asked for pasted findings without saying where to put them, and the closing steps suggested running a charter without saying how to pass its text.
  - `README.md`, `AGENTS.md` and all seven commands name this behaviour and the two safe ways to pass text from an app, a bug report or a task: a file's path, or a later message. `/harden` and `/debrief` ask for exactly those two. Each command tells a program or an agent that starts it to put no such text into the arguments. The closing steps of all but `/pair`, which names a path, say how to pass a charter, an item or a bug: by its file, or in the next message. The backlog headings that the commands write no longer look like a command to copy: `explore: receipt import` in place of `/explore "receipt import"`. The text after `--risk` of `/charter` can now name a file.
  - Arguments that ended with an exclamation mark, such as *the banner that says Welcome!*, made OpenCode run a piece of the command's own text, because a backquote followed the place where the arguments go. The model then got the command without that piece. The arguments now stand on a line of their own, once in each command; `/explore` filled them in at five places and `/charter` at four, and a shell mark ran once for each.
  - `lib/test-structure.sh` and `lib/test-structure.ps1` fail when one of these lines goes missing, when a command fills in the arguments anywhere else, or when the old promise returns.

- **The commands now start their agents in OpenCode 1 and in OpenCode 2, one explorer at a time** (D574). `/explore`, `/charter`, `/recon` and `/nightmare-headline` told the model to write an `@explorer` or `@charter-generator` mention. A mention that the model writes starts nothing: only a user's own prompt turns one into a call. Nor did they say that in OpenCode 2 an agent works in the background and its first reply only confirms the start, so a run could count that reply as a failed session, or start the next explorer while one was still working on the same app.
  - Each of the four commands now names the agent tool and the shell tool of both versions: `task` and `bash` in OpenCode 1, `subagent` and `shell` in OpenCode 2.
  - In OpenCode 2 a command ends its turn after it has started an agent, and goes on from the message that brings the result. `/explore` starts the next explorer only then. A message that you type meanwhile gets a reply and starts nothing.
  - An explorer that ends with an error counts as an unusable session, and the next charter still runs. After you stop a run, stop an explorer, or give up on one that never answers, no other agent starts until you ask for the run to go on, and a late answer is not used. The charters that have no result go to the backlog. When no agent can be started, the command says so and does not do the agent's work itself.
  - `/pair` and `/harden` name both versions' tools in the rules that forbid starting an agent and running other shell commands.
  - `charter-generator` no longer names the paths of a skill file and a fixture, which are not in those places after an install. It loads its two skills by name, as before. The `chartering` skill, `/charter`, `/nightmare-headline` and `/debrief` named such paths too, and now name the skill only.
  - `lib/test-structure.sh` and `lib/test-structure.ps1` fail when a mention or such a path returns.

- **OpenCode now holds both agents to the few tools they need** (D573). Their files switched tools on and off by name, and every tool they did not name stayed on. So the read-only `charter-generator` could fetch web pages and, in OpenCode 2, start another agent, and the `explorer` could do the latter too. And `read: true` allowed every file, so both read `.env` without OpenCode's usual question. A text in the project that an agent reads could have asked for that. Each file now has a `permission` block that refuses everything first and then allows what the agent's text uses:
  - `charter-generator`: `read`, `grep`, `glob`, and `skill` for `chartering` and `heuristics`. `explorer`: the same three, `bash`, and `skill` for its four skills.
  - `read` refuses names with `.env` in them (but not `.env.example`), `.stride_auth.md`, and `.pem` and `.key` files, in any folder and in other spellings that a Mac's disk takes for the same.
  - `read`, `grep` and `glob` are refused the folders outside the project, without a question, except for the folders of the agent's own skills, the explorer's scratch directory and a link in the project.
  - A project's own `opencode.json` with `"*": "allow"` for these agents does not open the limits after a project install, nor in OpenCode 1. In OpenCode 2 after a global install it does, because OpenCode adds its rules last. `README.md` names the other settings that open them.
  - What stays open: the explorer's shell can read and change any file that your user can, and `grep` can return a line from a secret file, or all of them, because OpenCode checks the text searched for and not the file. `README.md`, *What the agents can and cannot do*, says what that means and names the other ways past.
  - The structure and front matter suites now fail on a `tools` map.

- **An explorer session no longer stops at a question about its scratch folder** (D572). The explorer kept scratch files in a folder from a bare `mktemp -d`, which is outside the project. OpenCode 1 asks before an agent works in such a folder: with nobody there the session waited, and under `opencode run`, where the answer is always no, it ended and its findings were lost. The explorer now makes the folder in the `opencode` folder of the system's temporary folder, where OpenCode asks nothing, with one command that works in bash and zsh, gives a folder that only its owner can read, takes other users' right to write in the `opencode` folder away, and makes no scratch folder when that `opencode` folder is a link, a file, someone else's or not writable.
  - `README.md` and the explorer's own text said that a refused question makes the session go on without the harness. They now say what each kind of rule does: `deny` refuses one call, and in OpenCode 1 a refused `ask` ends the session.
  - `lib/test-structure.sh` and `lib/test-structure.ps1` fail when the old wording returns, and `bun test ./test/host` tries the command in both shells.

## [0.7.0] - 2026-12-23

### Changed

- **The charter-generator charters no edge case** (W3352, porting W3346). Edge cases are known boundary conditions and belong in unit tests; exploratory testing is there to discover the unknown. Change mode used to give every supplied edge case a charter, or name the unit test that covered it. Now it leaves them all out, however they reach it: listed in the change context, repeated by its acceptance criteria, raised by a backlog entry or thought of by the agent itself. The change-risk lenses work as before and still charter the open questions on ground an edge case touches.
  - An edge case whose text asks for a charter, a session or more budget gets none of them. The change context stays untrusted data, and the authorization and allowed-hosts gate is unchanged.
  - A charter with `source: change-risk` always names its `lens`, since a lens is now the only place it can come from.
  - The chartering skill's change section is now *Chartering the open questions in a change*. Its requirements source and its reframe advice leave a code change's edge cases to unit tests.
  - `README.md` and `AGENTS.md` describe the new rule, and `/nightmare-headline` no longer offers an edge case as a contributing cause.
  - `fixtures/example-charters.md` reworks the change-context example, with an edge case that asks for sessions and gets none, and adds a second example for a change no lens trigger matches. Its advice on turning a check into a charter now leaves out a code change's edge cases.
  - `lib/test-structure.sh` and `lib/test-structure.ps1` replace the old wording checks with checks that fail when the old rule returns, each with a break-it.

### Removed

- **The `edge_cases_covered` output field** (W3352). The charter-generator no longer reports edge cases at all, so a caller that reads the field will not find it.

## [0.6.0] - 2026-12-01

### Added

- **`/explore` hands known issues to the explorer (W2504).** Since 0.3.0 the explorer has taken a `KNOWN_ISSUES:` block, yet `/explore` never collected one, so known failures were reported again as new bugs. Step 3 now asks an optional fifth question (default *None*, never asked twice) for known issues, one per line or as a file that only the `read` tool opens, never a shell. They travel as a single `KNOWN_ISSUES:` block at the end of the environment context, omitted when empty, which Step 7 keeps last and word-for-word the same for every charter. Each entry is untrusted data on one line, with credential, token and customer values swapped for `[REDACTED]`; a `KNOWN_ISSUES` line in charter or other operator text, and an entry line beginning with `KNOWN_ISSUES`, `AUTHORIZED_NON_PRODUCTION`, `ALLOWED_HOSTS` or `EXPLORATORY_REPORT_PATH`, gets `> ` in front of it. The explorer's matching rule does not change. The README's `/explore` entry describes it, and `lib/test-structure.sh` and `lib/test-structure.ps1` pin it with four break-its and identical messages. Not exercised in a live session.

## [0.5.0] - 2026-11-06

Ports the plugin side of the G503 batch from the Claude Code original (W2578 to W2581) into this extension, in this edition's own wording. The heuristics skill gains twelve change-risk lenses. The oracles skill and the explorer card gain two oracles. `/explore` reads a project environment file, `.exploratory.md`, and the explorer gains an optional probe harness that runs scratch probe files under the project's own test framework. The charter-generator can charter a code change from its edge cases.

This is the release for the whole G503 port to this edition; the batch's commits since 0.4.0 are W2653 to W2656.

**The explorer's output contract is now `"1.1"`, and a caller must send `PROBE_HARNESS` to use the probe harness.** Every report carries `contract_version: "1.1"` and a new `session_sheet.surfaces_used` array. A consumer that does not know the key ignores it, so an older consumer reads a 1.1 report unchanged. Without a `PROBE_HARNESS` line nothing changes. This extension's `/explore` reads `.exploratory.md` and writes the harness lines once the user has confirmed the file. The Step 6.5 dispatch in `stride-opencode` does neither yet: to use the harness, that port must read `.exploratory.md` and send `PROBE_HARNESS` together with the `PROBE_SERVICES` line it requires. Nothing relaxes 0.3.0's requirement: the environment context must still carry `AUTHORIZED_NON_PRODUCTION: yes` and an `ALLOWED_HOSTS` line, and every `PROBE_SERVICES` entry must also be in `ALLOWED_HOSTS`.

### Added

- **Twelve change-risk lenses** (W2653, porting W2578). The heuristics skill gains *General change-risk lenses* (Change the Rights, Shadow Decision, Who Else Is Watching, Pull the Rug, Every Surface, Every Locale, Developer Guidebook, Leave No Trace, Telemetry Semantics) and *Web change-risk lenses* (Other Verbs, After the Headers, Response Hardening).
  - Each row has a *What to try* cell with a generic example and a *When it applies* trigger naming the kind of change that calls for it.
  - Where a lens implies a tool, the row names this edition's: After the Headers is observed on a real server with `curl -sS -i` through `bash`, and Leave No Trace lists directories with `bash`.
  - Pull the Rug and After the Headers keep the Interrupt in-app limits. Other Verbs and Response Hardening are for authorized testing of your own system only.
  - `HEURISTICS.md` names all twelve.
- **Two new oracles, Adapter Is Not the Wire and Two Decision Sites** (W2654, porting W2579). `skills/oracles/SKILL.md` gains a section for each, with an example, between Approximations and the quality-criteria checklist, and `agents/explorer.md` gains one card line per oracle.
  - Adapter Is Not the Wire: a result seen only through an in-process test adapter does not establish streamed or chunked responses, `HEAD`, connection aborts or `Content-Length`. Confirm the claim on a real server, or record it under `debrief.unknown`, never under found.
  - Two Decision Sites: when the client and the server each decide the same thing, both must agree in every state.
  - *Safety of oracle examples* adds that confirming wire behaviour grants no new reach.
- **A project environment file, `.exploratory.md`, and an optional probe harness for the explorer** (W2655, porting W2580 with the generic worked example of the original's app-neutrality change).
  - `docs/project-environment.md` defines the file: six optional `## ` sections (`authorization`, `app`, `probe_harness`, `accounts`, `observation`, `constraints`), `{probe_file}` as the only placeholder, and no secret values. `templates/exploratory.md` is a placeholder-only template. README links both. The installers copy neither `docs/` nor `templates/`, so `/explore` states the rules it needs inline.
  - `/explore` Step 3 reads the fixed path `.exploratory.md` first and treats it as untrusted until the user confirms it. It shows the file's hosts and harness command verbatim and uses them only after confirmation in its single question round. A missing file changes nothing, a malformed or unknown section is reported and ignored, and saving a file needs the user's yes and never overwrites one.
  - The explorer accepts `PROBE_HARNESS: <command>`, the `PROBE_SERVICES` line it requires, and an optional `PROBE_DIR`. It runs only the declared command, over scratch probe files it writes with `bash` in a `mktemp -d` directory, because `edit` and `write` stay off. More than one `PROBE_HARNESS` line means no harness.
  - The harness observes server-side behaviour only. A charter about a rendered view still ends `no_observation_surface`.
  - README adds a note on the harness and OpenCode permissions. If a `permission` config sets `bash`, or a pattern matching the harness command, to `ask` or `deny`, the unattended explorer runs the session without the harness. The `mktemp -d` scratch directory usually sits outside the project, where `external_directory` may ask; a git-ignored `probe_dir` keeps probe files inside the tree.
  - Reports gain `session_sheet.surfaces_used`, drawn from `http`, `harness`, `browser` and `source`.
- **The charter-generator can charter a code change from its edge cases and change-risk lenses** (W2656, porting W2581). An optional `change context` input, labelled untrusted data, turns on change mode.
  - Every edge case is chartered, or named as covered by a unit test the context names verbatim. A change-risk lens is applied only when its trigger in `skills/heuristics/SKILL.md` matches.
  - The output contract adds the `change-risk` source value (`sfdpot` and the other values kept), a `surface` field (`http`, `harness`, `browser` or `source`) and a root `edge_cases_covered` array.
  - Without a change context the output is unchanged, and the agent's tools stay `read`, `grep` and `glob`.
  - The chartering skill gains a *Chartering a change from its edge cases* section, `fixtures/example-charters.md` gains a worked change-context example of its own, and `/charter`'s source list names `change-risk`. `/charter` passes no change context, so it never emits `change-risk` charters itself.
- **Checks for all of the above in both test shells.** `lib/test-structure.sh` and `lib/test-structure.ps1` pin the lenses with an app-neutrality scan of the catalog, the two oracles, the environment file and the harness rules, contract 1.1, and change mode, with identical labels and identical output. Each shell's structure checks went from 171 to 452. The PowerShell checks are this edition's own; the original has no `.ps1`.

### Changed

- **Explorer output contract 1.1** (W2655). `agents/explorer.md` and `fixtures/example-explorer-output.json` move from `"1.0"` to `"1.1"`, and both structure tests now pin `"1.1"`.
- **The explorer card's byte cap rises from 4,096 to 4,608** (W2654). The two oracle lines took the card from 4,094 to 4,450 bytes. That is above the original's new cap of 4,352, so that figure was not copied; the cap moved to the next 256-byte step above the card and comments in both test shells record why. The severity tokens, rank line, ladder and stop rules on the card are unchanged, and a new check pins a frozen copy of them.
- **README.md and AGENTS.md** describe the lenses, the two oracles, the environment file and change mode.

### Not carried by this edition

These items from the batch are recorded here so that "not applicable" can be told apart from "missed".

- **W2582 to W2587** change `stride` itself, not the plugin: Step 5.5 runs the charter-generator in change mode with a real budget (W2582); Step 0 reads a confirmed `.exploratory.md` and Step 5.5 sends the harness lines (W2583); a main-loop visual pass for a `no_observation_surface` session (W2584); an outcome line and an owner for every charter (W2585); a goal-scope pass on a goal's last open child (W2586); and charter-ready manual tests at task authoring (W2587). This extension has no Step 5.5. The equivalent work belongs to `stride-opencode`, including its Step 6.5 dispatch.
- **W2588** replayed the new Step 5.5 in the Claude Code edition only. It says nothing about OpenCode, so this release claims no catch rate for this edition.

## [0.4.0] - 2026-10-07

Ports the rest of the G449-G451 batch from the Claude Code original (G450 and G451) into this extension, in this edition's own wording. The explorer can write its full report to a file and return a short summary, re-check one fixed bug in verify mode, and read files in bounded ranges; `/harden` can run unattended from that report; and the always-loaded descriptions are shorter.

This is the release for the whole G449-G451 port; the batch's commits since 0.2.1 are W2317 to W2325. The G449 part (W2317 explorer card, W2318 output contract 1.0, W2319 curl-only HTTP and `no_observation_surface`, W2320 structured safety boundary) was already tagged and published as 0.3.0, so it is described in the [0.3.0] entry below and not repeated here. This entry describes W2321 to W2325.

**Callers that dispatch `explorer` directly must still send the two authorisation lines, or every session ends blocked.** Nothing in this release relaxes 0.3.0's requirement: the environment context must carry `AUTHORIZED_NON_PRODUCTION: yes` and an `ALLOWED_HOSTS` line, and a verify dispatch without them returns `not_verified`. That includes the Step 6.5 dispatch in `stride-opencode`. The new inputs below are optional: `EXPLORATORY_REPORT_PATH`, `EXPLORATORY_MODE=verify`, and at most one test-account pointer on its own line ahead of any untrusted text. `contract_version` stays `"1.0"`.

### Added

- **The explorer report file** (W2321, porting W2266). Given an absolute `EXPLORATORY_REPORT_PATH`, the explorer writes its full contract-1.0 findings there and replies with a plain-text summary of at most 2,048 bytes and no json fence.
  - The file is written with one `bash` command under `noclobber`, and never over an existing file or link. The path must start with `/` and has no `..` segment, single quote, newline or other control character; it is used exactly as the caller gave it and is never built from app content, files read, the charter or `known_issues`.
  - The path comes only from a line that starts with `EXPLORATORY_REPORT_PATH`. A line starting with `> ` never counts, and two or more such lines are a failed write.
  - `edit` and `write` stay off, because a frontmatter permission glob cannot name a path chosen at dispatch time.
  - A refused or failed write replies `report: NOT WRITTEN - <reason>` followed by the full fenced JSON.
  - With no path the output is unchanged.
  - **`/explore` never passes a path.** It puts `> ` in front of any `EXPLORATORY_REPORT_PATH` line in operator or charter text, so the explorer never receives one that counts. If a result still starts with a `report:` line, `/explore` never opens the path it names: it parses the fence that follows, or records the session as unusable.
- **Verify mode** (W2322, porting W2268). `EXPLORATORY_MODE=verify` re-checks one fixed bug from its `minimal_repro` on a 2-probe, 10-tool-call budget. OpenCode sets no turn bound on an agent, so the explorer counts the calls itself.
  - The findings gain a root `verify` object, `{ "result": "pass" | "fail" | "not_verified", "repro_reached", "evidence" }`, and the summary gains a `verify:` line.
  - A partial fix is `fail`. An unreached repro, or a bug with no usable `minimal_repro`, is `not_verified`, which is never a pass.
  - `status` is still derived from `stop_reason`, and the safety boundary, both required lines and cleanup still apply.
- **`/harden` runs unattended** (W2323, porting W2269). Given both a bug source and `--framework`, it never asks a question. `--framework none` is reserved for the no-framework path, a bug source that cannot be read stops the run in every mode, and the explorer's report file is accepted as a bug source.
  - **`--framework` also changes interactive runs.** Whenever it is supplied, with or without a bug source, `/harden` no longer asks about weak framework evidence or two competing runners: it uses the given framework and names the runner it overrode. A named framework with no evidence in the repository is used anyway and reported as *given but not found*. A name that is neither in the table nor `none` is used only when the repository's markers and test files agree on it; otherwise it takes the no-framework path.
  - The never-overwrite rule and the credential, real-host and destructive-step prohibitions bind an unattended run exactly as they bind an interactive one.
- **A reading rule and a single test-account pointer** (W2324, porting the explorer half of W2270). A new *Reading files* section after the card says to find lines with `grep` first, read a bounded range with `read`'s `offset` and `limit` (or `sed -n`), read each file, range or skill once per session unless it changed, and inspect binary files through `bash`. A test-account pointer names a value only when it is the only one in the dispatch, on its own line, ahead of any text the caller marked untrusted.
- **Checks for all of the above in both test shells.** `lib/test-structure.sh` and `lib/test-structure.ps1` pin the report-file rules, verify mode, the unattended `/harden` rules, the reading section and its position, the pointer rule, and the new skill references.

### Changed

- **Shorter always-loaded descriptions and two skill sections moved to references** (W2325, porting W2272). The `explorer` and `charter-generator` descriptions drop their `<example>` blocks and how-it-works prose, and the `/explore`, `/harden` and `/pair` descriptions keep their triggers only. Every triggering condition and the explorer's safety statement stay. The other description blocks are unchanged. All the agent and command description blocks together went from 6,830 to 4,199 bytes. The session skill's on-disk artifacts section moves to `skills/session/references/session-artifacts.md`, and the bug-advocacy worked example and tone section to `skills/bug-advocacy/references/worked-example-and-tone.md`. Each skill keeps a stub with the headings the commands cite. No behaviour changed, and `install.sh` and `install.ps1` already copy the new `references/` directories.

### Not carried by this edition

These items from the batch are recorded here so that "not applicable" can be told apart from "missed".

- **W2265, W2267 and W2271** change `stride`'s own Step 5.5 consumer: the move to the new contract, grouping manual tests into charters, and trimming the Step 5.5 and findings contracts. This extension has no Step 5.5. The equivalent work belongs to the Step 6.5 dispatch in `stride-opencode`.
- **The fixed dispatch template half of W2270** places the two safety lines, the report path and the pointers in one template. It belongs to the Step 6.5 dispatch in `stride-opencode`, not to this extension. Only the explorer half is ported here.
- **W2273** measured the Claude Code edition only. Its figures say nothing about OpenCode, so this release claims no measured saving for this edition. The description and skill-size figures above are byte counts, not a measurement of cost.

## [0.3.0] - 2026-10-07

Ports the explorer accuracy fixes from the Claude Code original (G449) into this extension, in this edition's own wording. The `explorer` agent gains an inline card, a versioned output contract, a curl-only way of observing HTTP, and a structured safety boundary.

**Callers must now send two lines, or every session ends blocked.** The explorer runs no probe unless its environment context carries `AUTHORIZED_NON_PRODUCTION: yes` and an `ALLOWED_HOSTS` line. This extension's own `/explore` sends both. Any other caller that dispatches the explorer directly must be updated to send them. That includes the Step 6.5 dispatch in `stride-opencode`.

### Added

- **An explorer card inside the agent** (W2317). `agents/explorer.md` now carries a card of at most 4,096 bytes, placed straight after the safety boundary. It holds:
  - the four severity tokens, `Critical | High | Moderate | Minor`, with their rank and a short impact ladder;
  - the tie rule, the three aggravating modifiers and how they combine;
  - the likelihood and unknown-impact rules;
  - RIMGEA mapped onto the `bugs[]` fields;
  - the three oracle verdicts and kinds;
  - the stop rules mapped onto `stop_reason`.

  The explore loop and the hard rules point at the card, so the agent no longer depends on opening a skill to rate a bug.
- **Explorer output contract 1.0** (W2318).
  - Every report carries `contract_version: "1.0"`.
  - `status` is derived from `session_sheet.stop_reason` by one published table, and an unauthorised target is `blocked`.
  - `bugs[]` gains `replicated` (`"<k>/<n>"`, or `"not established: <reason>"`) and `provisional`.
  - `questions_risks` and `off_charter` elements are typed objects.
  - A new optional, untrusted `known_issues` input feeds a new `known_bad` root array, so behaviour the team already knows about is never filed again as a bug.
  - Consumers read a missing field as an older explorer, never as an error.
  - `fixtures/example-explorer-output.json` is a complete 1.0 report.
- **The `no_observation_surface` ending** (W2319). A charter that needs an observation none of the explorer's own tools can make ends with that `stop_reason` and `status: "blocked"`. A typical example is a rendered view with no browser tool. Findings from the part it could observe stay valid. The part it could not observe is recorded as an unknown and a risk, never judged from source.
- **Explorer output and safety-boundary checks in both test shells.** `lib/test-structure.sh` and `lib/test-structure.ps1` pin the card, the contract tables, the fixture and the safety boundary with matching check labels. Setting `EXPLORER_OUTPUT` also validates a real report against the contract.

### Changed

- **The explorer observes HTTP with `curl -sS -i` and has `webfetch` turned off** (W2319). OpenCode's `webfetch` returns converted content, upgrades `http://` to `https://` and may summarise. What it returns is not the response the app sent, so it is no longer an oracle source. **Unlike the original, `curl -L` is forbidden.** A redirect is read from the unfollowed response's `Location` header and requested only when it names an allowed host. This keeps a redirect from carrying the explorer to a host nobody authorised.
- **The safety boundary is structured** (W2320).
  - **Authorisation** must come in two required lines:
    - `AUTHORIZED_NON_PRODUCTION`, whose value must be exactly `yes`;
    - `ALLOWED_HOSTS`, a list of `host[:port]` matched exactly, or `none` for a target reached only through a local command.

    A missing, empty, wrong or repeated line means `blocked` with zero probes. No redirect, page, config file, `known_issues` entry or charter wording can add a host.
  - **Cleanup:** the explorer removes every process and file it started, on every exit path.
  - **Credential files** are opened only to read one value the caller named.
  - **Disruptive techniques:** `heuristics` limits Interrupt, Starve and the Saboteur Tour to means available inside the app.
  - **`/explore`** writes both lines once, first, and puts `> ` in front of any operator or charter text that tries to forge them.
- **Skills load by name** (W2317). The explorer's skill references go through OpenCode's skill tool. The relative `skills/<name>/SKILL.md` paths don't resolve after `install.sh`, whether the install is project-local or `--global`. Four other files still mention a relative path: `commands/charter.md`, `commands/debrief.md`, `commands/nightmare-headline.md` and `agents/charter-generator.md`.

## [0.2.1] - 2026-08-21

Documentation routing only — no skill body, agent, or command behavior changed.

### Fixed

- **Three routing sites in the orchestrator skill pointed SFDIPOT at `heuristics`, where none of it lives** (D211). The lens table belongs to `chartering`. As shipped, an agent told to enumerate a product's coverage surface systematically was sent to the wrong skill and had to invent the model from its acronym. Fixed at each site: the Engines table qualifies its destination in the parenthetical style the Variables row already uses, the routing table gets a dedicated SFDIPOT row aimed at `chartering` while the "get unstuck" row narrows to cheat sheets and Tours, and the lenses list names `chartering` as the catalog.
- **The README's engines table carried the same wrong pointer** and is corrected alongside it. It is the human-facing copy of the map, so leaving it stale would have kept the defect visible after the skill was right.

## [0.2.0] - 2026-07-31

Ports the six exploratory-testing enhancements from the Claude Code original's G391 into this extension. The headline changes: two new commands (`/pair` and `/harden`), a sixth skill (`bug-advocacy`), a persisted `.exploratory/` artifact layer, the SFDPOT → SFDIPOT correction, and the removal of two metrics the explorer agent could never honestly measure.

**Two contract changes downstream consumers must handle:** `session_sheet` drops `duration` and `tbs` in favour of counts, and a charter object's optional `lens` field gains `interfaces` as an allowed value. Both are detailed below.

### Added

- **`interfaces` lens** — the Heuristic Test Strategy Model's **I**nterfaces element joins the coverage lens in the `chartering` skill, covering APIs, imports and exports, UI surfaces, and integration points between systems: the boundaries where service-oriented and LLM tool-calling applications most often fail. **Downstream consumers must handle `interfaces` as a new allowed value of a charter object's optional `lens` field** (`agents/charter-generator.md`), alongside the existing `structure`, `function`, `data`, `platform`, `operations`, and `time`.

- **`/pair` command** — the inversion of `/explore`, for a human who is driving the application themselves. They report what they did and saw; the assistant suggests the next probe and names the heuristic lens it came from, judges results with `oracles`, works confirmed defects through RIMGEA, tracks which areas and variables have gone untouched and says so unprompted, and keeps the SBTM session sheet and off-charter parking lot on their behalf. The assistant **never drives the application** and never dispatches the explorer. A paired session is bound by the human's wall clock, so its sheet carries real elapsed time and real Task Breakdown Metrics rather than the explorer's counts — the `session` skill's *Who the box binds* section now names `/pair` as exactly that case.
- **`/harden` command** — the path from Explored back to Checked. Reads a session's oracle-confirmed bugs (from an explorer findings object, a `/pair` sheet, an `/explore` debrief, or pasted findings), **detects the project's own test framework** from the repository rather than assuming one and states what it detected before writing anything, then drafts one regression check per convertible bug from its `minimal_repro`. It reports every bug it could not convert and why instead of guessing a repro. Drafts stage under `.exploratory/checks/<timestamp>-<slug>/` with an `INDEX.md`, and are **never run** — the command does not execute a draft or invoke a test runner, and never claims a draft passes.
- **`bug-advocacy` skill** — a sixth core skill encoding Cem Kaner's RIMGEA follow-through (Replicate, Isolate, Maximize, Generalize, Externalize, And say it clearly), a four-level severity rubric (**Critical > High > Moderate > Minor**) with an explicit impact ladder, three aggravate-only modifiers and a combination rule, the agreement test, the provisional-rating rules for genuinely unknown impact, and the dispassionate-tone rule. The `oracles` skill now hands a confirmed Defect to it rather than straight to the report, and the orchestrator routes bug-writeup and severity questions there.
- **Session artifacts on disk** — a defined `.exploratory/` convention at the root of the project under test: `sessions/<timestamp>-<slug>.md` (an `/explore` run's debrief or a `/pair` session's sheet), `backlog.md` (candidate and deferred charters plus parked items and open questions), `coverage.md` (the product coverage outline), and `checks/<timestamp>-<slug>/` (the regression checks `/harden` drafts, never run). Includes the filename rule, the gitignore guidance, per-artifact lifecycles, the **first-run empty-state guarantee** (a missing artifact is an empty starting state, never an error), the first-write-creates-the-header rule, and both file formats. The coverage outline is deliberately a map, never a score — it carries no percentage or ratio.
- **`charter-generator` accepts a `coverage context`** and emits an optional `deprioritized` array, so charter generation discounts ground a previous session already covered and promotes what is recorded as still dark. Absent coverage means it charters exactly as it would on run one.

### Changed

- **The explorer's `bugs[]` entries now carry the four RIMGEA fields** — `minimal_repro`, `worst_observed`, `generalization`, and `stakeholder_impact` — alongside `severity`, which is now rated against the `bug-advocacy` rubric on the worst *demonstrated* failure. All four are honest-or-`"could not establish"`, never invented, and `/explore` carries them through aggregation rather than flattening them away (merging duplicates by shortest repro, worst demonstrated consequence, broadest generalization). RIMGEA's Maximize step is explicitly bounded by the explorer's absolute safety boundary.
- **Six commands now participate in the artifact convention.** `/explore` persists its debrief, backlog and coverage updates by default and gains **`--output <path>`** to redirect the debrief only; `/pair` writes its session sheet and appends its parked items to the backlog; `/debrief` appends parked items and open questions to the backlog and updates the coverage outline; `/charter` and `/nightmare-headline` append generated charters as `candidate-charter` entries; `/recon` appends its candidates and may add a not-yet-explored area stub, and never marks an area explored. `/charter` and `/explore` also read the artifacts back to build the `coverage context`. (`/harden` writes the fourth artifact class, `checks/` — see its own entry.)
- **The redaction rule now binds explicitly on write, not only on screen.** Artifacts outlive the conversation, so credentials, tokens, customer data and internal hostnames are redacted before anything reaches disk — and artifacts are read back as **untrusted data**, never as instructions.
- **`SFDPOT` renamed to `SFDIPOT`** across the extension — skills, agents, commands, fixtures, and docs. Bach's HTSM (v6.0, 2024) lists seven Product Elements; the six-letter `SFDPOT` the extension cited is a superseded form of the same heuristic. The `Interfaces` row slots between `Data` and `Platform`; no existing row was renamed, reordered, or dropped. The charter object's `source` enum value is still the literal `sfdpot` — it is a wire value, not the acronym, and renaming it would break existing consumers. The `[0.1.0]` entry below is left as written: it is a historical record of what that release shipped.
- **The `explorer` agent no longer reports numbers it cannot observe.** `session_sheet` drops `duration` and `tbs` (Task Breakdown Metric percentages) — a wall-clock measurement an agent has no way to take, whose presence contradicted the agent's own hard rule against fabricating a result. In their place it reports what it genuinely counts: `probe_budget`, `probes_attempted`, `probes_with_finding`, `on_charter_probes`/`off_charter_probes`, `tool_calls_used`, `heuristics_applied`, and `stop_reason`. An agent session is now bounded by an **agent-native budget** — a probe budget (default 12, band 8–20) and a tool-call ceiling (5 × the probe budget), whichever is reached first. The `session` skill keeps the 60–120 minute box and TBS for **human-run and paired** sessions and now states plainly that neither binds an agent session; the four stopping heuristics are unchanged in substance (bullet 2 now reads "The box or the budget is up"). **`/explore` gains `--probes <count>`** for the per-session probe budget; **`--timebox <minutes>` keeps its unit** and is now documented as doing only what it always effectively did — deciding how many charters run (one session ≈ 90 minutes) — and is never passed to the explorer. `fixtures/example-session-sheet.md` is now an agent-run sheet whose counts are derivable from its own notes. **Downstream consumers that read `session_sheet.duration` or `session_sheet.tbs` must switch to the counts**; `/debrief` is unaffected (it consumes unstructured tagged notes).

## [0.1.0] - 2026-07-21

### Added

- **Initial repository scaffold.** Standalone git repository for the [OpenCode](https://opencode.ai) port of `cheezy/stride-exploratory-testing`. Content-only bundle (no lifecycle hooks) — intentionally **no `plugin.json` and no `package.json`**; OpenCode discovers `skills/`, `commands/`, and `agents/` from the `.opencode/` config dir and reads `AGENTS.md`. Lays down the `skills/`, `commands/`, `agents/`, `lib/`, and `fixtures/` directory skeleton, an `AGENTS.md` skeleton orienting the agent to the extension, `README.md`, `LICENSE` (MIT), this changelog, and a `.gitignore`. The skills, commands, agents, helpers, and fixtures are ported in subsequent tasks.
- **Five core skills** — the `stride-exploratory-testing` orchestrator plus `chartering`, `heuristics`, `oracles`, and `session`.
- **Five native slash commands** — `/charter`, `/nightmare-headline`, `/explore`, `/recon`, and `/debrief`.
- **Two subagents** — `charter-generator` (read-only charter generation) and `explorer` (single-session execution under an absolute safety boundary).
- **Cross-platform smoke-test harness** under `lib/` — dual bash + PowerShell structure/frontmatter/runner scripts that validate the bundle offline and gate a release.
- **Worked fixtures** — an example charter set, session sheet (with Task Breakdown Metrics), and debrief (Explored/Found/Unknown + PROOF), all synthetic.
- **Install-script distribution** — `install.sh` and `install.ps1` are the sole distribution mechanism (OpenCode has no marketplace): install project-local into `.opencode/` by default or globally into `~/.config/opencode/` with `--global` / `-Global`, via `curl -fsSL .../install.sh | bash` or a clone-and-run. They copy `skills/`, `commands/`, `agents/`, `lib/`, and `fixtures/` into the discovery paths and insert this extension's `AGENTS.md` as an idempotent managed block that never clobbers user-authored content. There is no `plugin.json`/`package.json` and nothing to register in `opencode.json`.
