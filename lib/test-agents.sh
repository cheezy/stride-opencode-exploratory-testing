#!/usr/bin/env bash
# Tests for the limits in the front matter of agents/*.md (D573).
#
# Both agents read files whose text can try to steer them, so their limits must
# not depend on what they are told. OpenCode takes the last rule that matches,
# in both versions. So each agent file must:
#
#   1. Have a `permission:` block whose first entry is "*": deny, so a tool that
#      a later OpenCode adds is off until it is allowed, and no `tools:` map.
#      The second entry, "**": deny, holds when a project's opencode.json has
#      settings for the same agent: OpenCode 1 then keeps the project's order
#      for the keys both have, which can put a project's allow after "*".
#   2. Allow exactly the tools its own text says it uses.
#   3. Load exactly the skills its own text names.
#   4. Refuse to read .env files, .stride_auth.md and key files, in any folder,
#      and still read .env.example and ordinary files. OpenCode 1 compares
#      letter by letter, and OpenCode 2 ignores only case, but the disk of a Mac
#      takes .ENV for .env and also a long s for an s. So there is a rule for
#      each way to write env and pem, and a ? stands for the letters that have
#      such a twin.
#   5. Refuse, without a question, every folder outside the project but those of
#      its skills after a global install and, for the explorer, the scratch
#      directory it makes. The folder where OpenCode saves long tool output needs
#      a rule of its own, because OpenCode 1 opens it to every agent unless a
#      rule names it.
#
# The explorer's shell is allowed whole: README.md, *What the agents can and
# cannot do*, says what that leaves open.
#
# Broken copies prove that each rule fires. That OpenCode itself keeps these
# limits is what `bun test/host/run.ts` shows.
#
# The installers copy lib/ beside your own agents. There this suite checks the
# extension's two agents only; in the repository it checks every agent file.
#
# There is no PowerShell mirror: the files are the same on every system.
#
# Usage:  bash lib/test-agents.sh
# Exit code: 0 when every check passes; 1 otherwise.

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUNDLE="$(cd "${SCRIPT_DIR}/.." && pwd)"

if ! command -v python3 >/dev/null 2>&1; then
  printf 'FAIL  this suite needs python3\n\n0 passed, 1 failed\n'
  exit 1
fi

exec python3 -I - "$BUNDLE" <<'PY'
import functools
import itertools
import json
import pathlib
import re
import sys

ENTRY = re.compile(r"""( +)(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^"':\s]+)):(?: +(allow|ask|deny))?""")

# The tools of OpenCode 1.19.6 and 2.6.7, and one that no version has yet.
TOOLS = """apply_patch bash codesearch edit execute external_directory glob grep list lsp
patch question read shell skill subagent task todoread todowrite webfetch websearch
write tool_of_a_later_version""".split()

# The names of files that hold secrets. Nothing here opens a real one.
SECRET = [".env", ".env.local", "config/.env.production", "apps/web/.env",
          ".env.example.local", ".stride_auth.md", "sub/.stride_auth.md", "old.stride_auth.md",
          ".envrc", "sub/.envrc", "server.pem", "certs/server.key",
          ".ENV", "config/.Env.Local", "sub/.STRIDE_AUTH.MD", ".\u017ftride_auth.md", "sub/.\ufb06ride_auth.md",
          "server.Pem", "certs/server.KEY", "certs/server.\u212aey"]
OPEN = [".env.example", "config/.env.example", "README.md", "lib/env.ex",
        "src/environment.ts", "src/dotenv_loader.py", "docs/env.md", "lib/key.ex", "src/keys.ts",
        "src/environment.prod.ts", "src/journey.tsx", ".formatter.exs", ".github/workflows/ci.yml", ".gitignore"]
TOOL_OUTPUT = ("external_directory", "~/.local/share/opencode/tool-output/*", "deny")
OUTSIDE = ["/", "/etc/*", "/Users/someone/.ssh/*", "/home/someone/*", "/tmp/*", "/tmp/opencode/*", "~/*",
           "~/.config/opencode/*", "~/.config/opencode/skills/*", "~/.local/share/opencode/*"]
# The agents of this extension, and the folders outside the project that each needs besides its skills'.
AGENTS = {"charter-generator.md": [], "explorer.md": ["*/opencode/explore.*"]}
SCRATCH = ["/tmp/opencode/explore.Ab12Cd/*", "/private/var/folders/n9/x/T/opencode/explore.Ab12Cd/sub/*"]
# What a project's opencode.json may say for one of these agents.
PROJECTS = [
    {"*": "ask", "bash": "allow", "read": {"*.env": "deny"}},
    {"*": "allow", "bash": "allow", "read": {"*.env": "deny", "*": "allow"}},
    {"bash": {"git *": "allow", "*": "allow"}, "*": "allow", "task": "allow", "external_directory": "allow"},
    {"*": "allow", "read": {"*.env*": "deny", "*.env": "deny", "*.pem": "deny", "*.key": "deny", "*.stride_auth.md": "deny"}},
    {"read": "allow", "grep": "allow", "edit": "allow", "external_directory": {"*": "allow"}},
    {"*": "allow", "webfetch": "allow", "skill": {"*": "allow", "recon": "allow"}, "external_directory": {"/etc/*": "allow", "*": "deny"}},
]
# What the disk of a Mac takes for these letters, besides their other case: tried
# with every character up to U+FFFF.
TWINS = {"s": ["\u017f"], "k": ["\u212a"], "st": ["\ufb05", "\ufb06"]}


class Broken(Exception):
    pass


def split(text):
    """The front matter's lines and the text after them."""
    found = re.match(r"---\n(.*?)\n---\n(.*)", text, re.S)
    if not found:
        raise Broken("no front matter")
    return found[1].split("\n"), found[2]


def rules_in(front):
    """The permission block as (tool, pattern, action), in its order."""
    if any(re.match(r'"?tools"?:', line) for line in front):
        raise Broken("a tools map")
    starts = [i for i, line in enumerate(front) if re.match(r'"?permission"?:', line)]
    if len(starts) != 1 or front[starts[0]] != "permission:":
        raise Broken("not one permission block")
    rules, tool = [], None
    for line in front[starts[0] + 1:]:
        if not line.startswith(" "):
            break
        found = ENTRY.fullmatch(line)
        if not found:
            raise Broken(f"a line this suite cannot read: {line!r}")
        indent, double, single, plain, action = found.groups()
        key = json.loads(f'"{double}"') if double is not None else single.replace("''", "'") if single is not None else plain
        if len(indent) == 2:
            tool = None if action else key
            if action:
                rules.append((key, "*", action))
        elif len(indent) == 4 and tool and action:
            rules.append((tool, key, action))
        else:
            raise Broken(f"a line this suite cannot read: {line!r}")
    if not rules:
        raise Broken("an empty permission block")
    return rules


def matches(pattern, value, ignore_case=False):
    """OpenCode's wildcards: * is any text, also with slashes, ? is one character, and a last " *" may be missing."""
    return wildcard(pattern, ignore_case).fullmatch(value) is not None


@functools.lru_cache(maxsize=None)
def wildcard(pattern, ignore_case):
    expression = re.escape(pattern).replace(r"\*", ".*").replace(r"\?", ".")
    if expression.endswith(r"\ .*"):
        expression = expression[:-4] + r"(?:\ .*)?"
    # OpenCode 2 ignores the case of plain letters only.
    return re.compile(expression, re.S | (re.I | re.A if ignore_case else 0))


def spellings(name):
    """Every way to write a name that the disk of a Mac takes for the same."""
    for parts in ([name], *([name.replace("st", twin)] for twin in TWINS["st"] if "st" in name)):
        letters = [{c, c.upper(), *TWINS.get(c, [])} for c in parts[0]]
        yield from map("".join, itertools.product(*letters))


def decide(rules, tool, value, ignore_case=False):
    """The last rule that matches; OpenCode asks when none does."""
    found = [action for name, pattern, action in rules
             if matches(name, tool) and matches(pattern, value, ignore_case)]
    return found[-1] if found else "ask"


def is_on(rules, tool):
    """OpenCode offers a tool when a rule after its last whole refusal does not refuse."""
    mine = [("*", "ask")] + [(pattern, action) for name, pattern, action in rules if matches(name, tool)]
    last = max((i for i, rule in enumerate(mine) if rule == ("*", "deny")), default=-1)
    return any(action != "deny" for _, action in mine[last + 1:])


def merged(project, rules):
    """The rules as OpenCode 1 joins them to a project's settings for the same agent."""
    joined, own = dict(project), {}
    for tool, pattern, action in rules:
        own.setdefault(tool, {})[pattern] = action
    for tool, patterns in own.items():
        before = joined.get(tool)
        joined[tool] = {**(before if isinstance(before, dict) else {}), **patterns}
    return project_rules(joined)


def appended(first, last):
    """The rules as OpenCode 2 joins two settings for the same agent: one after the other, and the last match wins."""
    return [*first, *last]


def project_rules(project):
    """A project's settings for an agent as (tool, pattern, action), in their order."""
    return [(tool, pattern, action) for tool, value in project.items()
            for pattern, action in (value.items() if isinstance(value, dict) else [("*", value)])]


def named_in(body):
    """The tools the agent's text says it uses."""
    found = re.findall(r"`([a-z, ]+)` is your whole tool list", body)
    return sorted(found[0].split(", ")) if len(found) == 1 else []


def skills_in(body):
    """The skills the agent's text says it may load, and those it says to load."""
    found = re.findall(r"`([a-z, -]+)`, the only skills you may load", body)
    said = re.findall(r"`([a-z-]+)`\*\* \(load by name via the `skill` tool", body)
    return sorted(found[0].split(", ")) if len(found) == 1 else [], sorted(set(said))


BUNDLE = pathlib.Path(sys.argv[1])
SKILLS = sorted(path.parent.name for path in (BUNDLE / "skills").glob("*/SKILL.md"))
OTHER_SKILLS = ["stride-exploratory-testing", "a-skill-of-the-project"]


def check(name, text):
    """What is wrong with an agent file; nothing when it is right."""
    try:
        front, body = split(text)
        rules = rules_in(front)
    except Broken as broken:
        return [str(broken)]
    problems = []
    if rules[0] != ("*", "*", "deny"):
        problems.append('the first entry is not "*": deny')
    on = sorted(tool for tool in TOOLS if is_on(rules, tool) and tool != "external_directory")
    named = named_in(body)
    if not named or on != named:
        problems.append(f"it allows {on}, but its text uses {named}")

    mine, said = skills_in(body)
    known = {*SKILLS, *OTHER_SKILLS}
    loads = sorted(skill for skill in known if decide(rules, "skill", skill) == "allow")
    if not mine or loads != mine or said != mine:
        problems.append(f"it may load {loads}, but its text allows {mine} and says to load {said}")
    problems += [f"it is asked about the skill {skill}" for skill in sorted(known) if decide(rules, "skill", skill) == "ask"]

    problems += [f"it may read {path}" for path in SECRET if decide(rules, "read", path) != "deny"]
    problems += [f"it may not read {path}" for path in OPEN if decide(rules, "read", path) != "allow"]

    outside = [rule for rule in rules if rule[0] == "external_directory"]
    opened = [pattern for _, pattern, action in outside if action != "deny"]
    needed = [f"~/.config/opencode/skills/{skill}/*" for skill in mine] + AGENTS.get(name, [])
    if outside[:1] != [("external_directory", "*", "deny")] or sorted(opened) != sorted(needed):
        problems.append(f"outside the project it opens {opened}, but needs {needed}")
    if TOOL_OUTPUT not in rules:
        problems.append("it may read OpenCode's saved tool output")
    problems += [f"it may leave the project for {folder}: {said}" for folder in OUTSIDE
                 if (said := decide(rules, "external_directory", folder)) != "deny"]
    problems += [f"it may not open the folder of its skill {skill}" for skill in mine
                 for folder in ["", "/references"]
                 if decide(rules, "external_directory", f"~/.config/opencode/skills/{skill}{folder}/*") != "allow"]
    scratch = "allow" if AGENTS.get(name) else "deny"
    problems += [f"it has {said!r} for the scratch directory {folder}, not {scratch!r}" for folder in SCRATCH
                 if (said := decide(rules, "external_directory", folder)) != scratch]

    # OpenCode 1 joins them the same way after both installs. OpenCode 2 puts them first after a project install.
    for joined in (join for project in PROJECTS for join in (merged(project, rules), appended(project_rules(project), rules))):
        problems += [f"a project's settings for it open {tool}" for tool in TOOLS
                     if tool not in [*named, "external_directory"] and is_on(joined, tool)]
        problems += [f"a project's settings for it open {path}" for path in SECRET if decide(joined, "read", path) != "deny"]
        problems += [f"a project's settings for it open {folder}" for folder in OUTSIDE if decide(joined, "external_directory", folder) != "deny"]
        problems += [f"a project's settings for it open the skill {skill}" for skill in sorted(known - set(mine)) if decide(joined, "skill", skill) != "deny"]
    return problems


passed = failed = 0


def expect(name, wrong):
    global passed, failed
    if wrong:
        failed += 1
        print(f"FAIL  {name}")
        for line in wrong[:8]:
            print(f"        {line}")
    else:
        passed += 1
        print(f"PASS  {name}")


def those(problems, *starts):
    return [problem for problem in problems if problem.startswith(starts)]


checkout = (BUNDLE / "install.sh").is_file()
files = sorted((BUNDLE / "agents").glob("*.md")) if checkout else [BUNDLE / "agents" / name for name in AGENTS]
missing = [f"agents/{name} is missing" for name in AGENTS if not (BUNDLE / "agents" / name).is_file()]
expect("the extension's two agent files are there", missing)
if missing:
    print(f"\n{passed} passed, {failed} failed")
    sys.exit(1)
SHAPE = ("no front matter", "a tools map", "not one permission block", "an empty permission block", "a line this suite", "the first entry")
found = {file.name: check(file.name, file.read_text(encoding="utf-8")) for file in files}


def across(*starts):
    """The problems of this kind in every agent file, and any that keep a file from being read at all."""
    return [f"{name}: {problem}" for name, problems in found.items() for problem in those(problems, *starts, *SHAPE)]


expect("every agent file has a permission block whose first entry denies every tool and has no tools map", across())
expect("each agent's permission block allows exactly the tools its own text says it uses", across("it allows"))
expect("each agent may load exactly the skills its text names", across("it may load", "it is asked about the skill"))
expect("the read rules end with the entries that refuse .env, .env.local, config/.env.production and .stride_auth.md, also in a subfolder and in upper case", across("it may read .", "it may read config/", "it may read sub/", "it may read apps/"))
expect("the read rules refuse every secret file this suite names", across("it may read"))
expect("the read rules still allow .env.example, README.md and a source file whose name contains env", across("it may not read"))
expect("the rules for folders outside the project open only the agent's skills and the explorer's scratch directory", across("outside the project", "it may leave", "it may not open", "it has"))
expect("a project whose own opencode.json sets permissions for the same agent opens nothing", across("a project's settings"))

if any(found.values()):
    # Every check below starts from a right file, so none of them would mean anything.
    print(f"\n{passed} passed, {failed} failed; the rest needs right agent files")
    sys.exit(1)
texts = {name: (BUNDLE / "agents" / name).read_text(encoding="utf-8") for name in AGENTS}

for version, ignore_case in [("OpenCode 1", False), ("OpenCode 2", True)]:
    expect(f"{version} refuses both agents every spelling of a secret file that a Mac's disk takes for the same",
           [path for rules in (rules_in(split(text)[0]) for text in texts.values()) for name in [".env", "sub/.env", "sub/.stride_auth.md", ".stride_auth.md", "x.pem", "x.key"]
            for path in spellings(name) if decide(rules, "read", path, ignore_case) != "deny"][:5])
expect("after a global install in OpenCode 2, a project's rules for an agent come last and open everything, as README.md warns",
       [f"{name}: {what}" for name, text in texts.items()
        for joined in [appended(rules_in(split(text)[0]), project_rules({"*": "allow"}))]
        for what in [*(tool for tool in TOOLS if not is_on(joined, tool)), *(path for path in SECRET if decide(joined, "read", path, True) != "allow")]])
expect("those spellings are the ones the disk of a Mac takes for the same",
       [] if len(set(spellings(".stride_auth.md"))) == 3 * 2 ** 11 + 2 * 2 ** 10
       and {"x.\u212aEy", "x.KEY"} < set(spellings("x.key")) else ["the list of spellings is not whole"])

# Broken copies: (what is broken, the text replaced, its replacement, the complaint).
DENY_ALL = 'permission:\n  "*": deny\n'
READ_ALL = '  read:\n    "*": allow\n'
AUTH = '    "*.stride_auth.md": deny\n'
SAVED = '    "~/.local/share/opencode/tool-output/*": deny\n'
OUT = '  external_directory:\n    "*": deny\n'
GREP = "  grep: allow\n"
SKILL = '  skill:\n    "*": deny\n'
HEURISTICS = '    "~/.config/opencode/skills/heuristics/*": allow\n'
SCRATCH_RULE = '    "*/opencode/explore.*": allow\n'
BASH = "  bash: allow\n"
for name, good in texts.items():
    block = good[good.index("permission:\n"):good.index("\n---\n") + 1]
    keys = good[good.index('    "*.pem": deny\n'):good.index(GREP)]
    spelled = good[good.index('    ".??????_????.??": deny\n'):good.index('    "*.pem": deny\n')]
    last = block.replace(DENY_ALL, "permission:\n") + '  "*": deny\n'
    copies = [
        ("has a tools map", "permission:\n", "tools:\n  read: true\npermission:\n", "a tools map"),
        ("has a quoted tools map", "permission:\n", '"tools":\n  read: true\npermission:\n', "a tools map"),
        ("has a tools map instead", block, "tools:\n  read: true\n  bash: false\n", "a tools map"),
        ("lacks the deny-all entry", DENY_ALL, "permission:\n", 'the first entry is not "*": deny'),
        ("has its deny-all entry last", block, last, 'the first entry is not "*": deny'),
        ("has its deny-all entry after an allow", DENY_ALL, 'permission:\n  edit: allow\n  "*": deny\n', 'the first entry is not "*": deny'),
        ("has no front matter", good, split(good)[1], "no front matter"),
        ("has an empty permission block", block, "permission:\n", "an empty permission block"),
        ("has no permission block", block, "", "not one permission block"),
        ("allows everything in one word", block, "permission: allow\n", "not one permission block"),
        ("allows everything after the deny-all entries", GREP, GREP + '  "*": allow\n', "it allows ['apply_patch'"),
        ("lacks the second deny-all entry", '  "**": deny\n', "", "a project's settings for it open task"),
        ("allows a tool for some calls only", GREP, GREP + '  task:\n    "general": allow\n', "it allows ["),
        ("allows a tool its text does not use", GREP, GREP + "  webfetch: allow\n", "it allows ["),
        ("asks for a tool its text does not use", GREP, GREP + "  edit: ask\n", "it allows ["),
        ("lacks a tool its text uses", GREP, "", "it allows ["),
        ("may load every skill", SKILL, SKILL.replace("deny", "allow"), "it may load ['a-skill-of-the-project'"),
        ("asks before it loads another skill", SKILL, SKILL.replace("deny", "ask"), "it is asked about the skill"),
        ("may not load a skill its text names", "    heuristics: allow\n", "", "it may load ["),
        ("may load a skill its text does not name", SKILL, SKILL + "    stride-exploratory-testing: allow\n", "it may load ["),
        ("lacks the entry that allows ordinary files", READ_ALL, "  read:\n", "it may not read README.md"),
        ("ends its read rules with allow", keys, keys + '    "*": allow\n', "it may read .env"),
        ("does not refuse key files", keys, "", "it may read certs/server.key"),
        ("does not refuse .stride_auth.md", AUTH, "", "it may read old.stride_auth.md"),
        ("refuses only one spelling of .env", '    "*.ENV*": deny\n', "", "it may read .ENV"),
        ("refuses only one spelling of .stride_auth.md", spelled, "", "it may read .\u017ftride_auth.md"),
        ("has no rule for a letter that stands for st", spelled[spelled.index('    ".?????_'):], "", "it may read sub/.\ufb06ride_auth.md"),
        ("refuses .key only with a plain k", '"*.?ey"', '"*.key"', "it may read certs/server.\u212aey"),
        ("refuses .env.example", '    "*.env.example": allow\n', "", "it may not read .env.example"),
        ("does not refuse the saved tool output", SAVED, "", "it may read OpenCode's saved tool output"),
        ("asks before it leaves the project", OUT, OUT.replace("deny", "ask"), "it may leave the project for /etc/*: ask"),
        ("may leave the project", OUT, OUT.replace("deny", "allow"), "it may leave the project for /etc/*: allow"),
        ("may not open the folder of a skill it loads", HEURISTICS, "", "it may not open the folder of its skill heuristics"),
        ("opens the folder of its skills before the refusal", OUT + SAVED + (block[block.index(SAVED) + len(SAVED):block.index("  read:\n")]),
         "  external_directory:\n" + block[block.index(SAVED) + len(SAVED):block.index("  read:\n")] + '    "*": deny\n' + SAVED, "it may not open the folder of its skill"),
        ("opens every folder of OpenCode's settings", HEURISTICS, '    "~/.config/opencode/*": allow\n', "it may leave the project for ~/.config/opencode/*: allow"),
        ("has a line OpenCode may read in another way", DENY_ALL, DENY_ALL + "  read: {'*': allow}\n", "a line this suite cannot read"),
    ]
    if AGENTS[name]:
        copies += [
            ("lacks the shell its text uses", BASH, "", "it allows ['glob', 'grep', 'read', 'skill']"),
            ("may not open its scratch directory", SCRATCH_RULE, "", "it has 'deny' for the scratch directory"),
            ("opens the whole folder its scratch directory is in", SCRATCH_RULE, SCRATCH_RULE.replace("explore.", ""), "it may leave the project for /tmp/opencode/*: allow"),
        ]
    else:
        copies += [
            ("has the shell", GREP, GREP + BASH, "it allows ['bash', 'glob', 'grep', 'read', 'skill']"),
            ("opens the explorer's scratch directory", HEURISTICS, HEURISTICS + SCRATCH_RULE, "it has 'allow' for the scratch directory"),
        ]
    for broken, old, new, complaint in copies:
        if good.count(old) != 1:
            expect(f"the check fails on a copy of {name} that {broken}", [f"the file holds {old!r} {good.count(old)} times, not once"])
            continue
        problems = check(name, good.replace(old, new))
        expect(f"the check fails on a copy of {name} that {broken}",
               [] if any(complaint in problem for problem in problems) else [f"it said {problems[:4]}, not {complaint!r}"])

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
PY
