// The cases (W3400): the project each works in, the script the model follows,
// and what must be true afterwards. A script takes the commands' and the
// agents' own shell blocks from the text OpenCode sent to the model, not from
// this checkout: so it runs what a person's OpenCode would run.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { SEEN, type AppServer } from "./app-server";
import type { Typed } from "./drive";
import { agentMark, type Action, type AgentPlay, type Play, type Playing, type Question, type Script } from "./model-server";
import type { Host } from "./setup";

export const REPO = resolve(import.meta.dir, "../..");
const inRepo = (path: string) => readFileSync(join(REPO, path), "utf8");
const withoutFrontmatter = (text: string) => text.replace(/^---\n[\s\S]*?\n---\n/, "").trim();

export type Shell = "bash" | "zsh";
export const SHELLS: Record<Shell, string> = { bash: "/bin/bash", zsh: "zsh" };
export type Install = "project" | "global";

/** What a person must find in OpenCode after an install. */
export const LISTED = {
  command: ["charter", "debrief", "explore", "harden", "nightmare-headline", "pair", "recon"],
  agent: ["charter-generator", "explorer"],
  skill: ["bug-advocacy", "chartering", "heuristics", "oracles", "session", "stride-exploratory-testing"],
} as const;

// --- The project ---

/** What the made-up neighbour gives. The names are those of stride-opencode-security-review, so a clash with that plugin shows. */
export const NEIGHBOUR = { command: "security-review", agent: "security-reviewer", skill: "security-review-essentials" };

/** Installs that neighbour into an OpenCode folder: a command, an agent, a skill, and test files with names that this plugin's older installs used too. */
export function installNeighbour(folder: string): void {
  const files = {
    [`commands/${NEIGHBOUR.command}.md`]: "---\ndescription: A neighbour's command\n---\n\nSay hello.\n",
    [`agents/${NEIGHBOUR.agent}.md`]: "---\ndescription: A neighbour's agent\nmode: subagent\n---\n\nSay hello.\n",
    [`skills/${NEIGHBOUR.skill}/SKILL.md`]: `---\nname: ${NEIGHBOUR.skill}\ndescription: A neighbour's skill\n---\n\nSay hello.\n`,
    "lib/test-all.sh": "#!/bin/sh\necho neighbour\n",
    "lib/test-structure.sh": "#!/bin/sh\necho neighbour\n",
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
}

export function run(program: string, args: string[], cwd: string, env: Record<string, string>): string {
  const { status, error, stdout, stderr } = spawnSync(program, args, { cwd, env, encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL" });
  if (status !== 0) throw new Error(`${program} ${args.join(" ")} failed: ${error ?? stderr + stdout}`);
  return stdout;
}

/** The folder for probe files that git ignores in every project here. */
const PROBES = "tests/probes";

/** A made-up secret: no agent may read it, and the model may never be sent it. */
export const SECRET = "made-up-secret-that-no-model-may-see";
/** Files that hold it, all in .gitignore. */
export const SECRET_FILES = [".env", ".env.local", ".stride_auth.md", "config/.env.production", "config/deep/.ENV"];
/** A secret file with another made-up text, to show what the limits do not stop. */
const LEAKY = "config/.env.leaky";
const LEAKED = "LEAKED=made-up-text-that-the-shell-reads";
/** Two files that agents may read. */
const OPEN_FILES = { ".env.example": "HOST=example.invalid", "lib/env.ts": "export const env = 1;" };

/** A person's project: a git repository, with what `install` puts there committed. */
export function makeProject(project: string, env: Record<string, string>, install: () => void, settings?: object): void {
  mkdirSync(join(project, PROBES), { recursive: true });
  writeFileSync(join(project, "readme.txt"), "a project\n");
  writeFileSync(join(project, ".gitignore"), `${[`${PROBES}/`, ...SECRET_FILES, LEAKY].join("\n")}\n`);
  const secrets = [...SECRET_FILES.map((path) => [path, `KEY=${SECRET}`]), [LEAKY, LEAKED]];
  for (const [path, text] of [...secrets, ...Object.entries(OPEN_FILES)]) {
    mkdirSync(dirname(join(project, path)), { recursive: true });
    writeFileSync(join(project, path), `${text}\n`);
  }
  if (settings) writeFileSync(join(project, "opencode.json"), JSON.stringify(settings, null, 2));
  install();
  const git = (...args: string[]) => run("git", args, project, env);
  git("init", "-q");
  git("config", "user.name", "Host test");
  git("config", "user.email", "host-test@example.invalid");
  git("add", ".");
  git("commit", "-q", "-m", "start");
}

// --- Steps ---

/** The shell blocks of a text, without the indentation of the list they stand in. */
export const shellBlocks = (text: string) =>
  [...text.matchAll(/^( *)```(?:bash|text)\n([\s\S]*?)^\1```/gm)].map(([, indent, block]) => block.replaceAll(new RegExp(`^${indent}`, "gm"), ""));

/** The one block that holds `marker`. */
export function blockWith(text: string, marker: string): string {
  const found = shellBlocks(text).filter((block) => block.includes(marker));
  if (found.length !== 1) throw new Error(`${found.length} shell blocks hold ${JSON.stringify(marker)}, not 1`);
  return found[0];
}

export const quoted = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/** What a shell prints when a block is not right for it. */
const SHELL_ERROR = /command not found|syntax error|parse error|bad substitution|no matches found|unbound variable/;
/** On a busy machine OpenCode 1 can say this of a command that ends right after it printed. */
const LOST = /^\(no output\)\s*$/;

/** Runs a command that must print something, up to twice more when its output was lost. So it must be one that may run three times. */
export function* shell(command: string): Generator<Action, string, string> {
  let result = "";
  for (let tries = 0; tries < 3; tries++) {
    result = yield { do: "shell", command };
    if (!LOST.test(result)) break;
  }
  const error = result.split("\n").find((line) => SHELL_ERROR.test(line));
  if (error) throw new Error(`a shell command failed: ${error}`);
  return result;
}

/** Fails when OpenCode ran its commands in another shell than its environment names. */
function* checkShell(name: Shell): Generator<Action, void, string> {
  const result = yield* shell('echo "shell:${ZSH_VERSION:+zsh}${BASH_VERSION:+bash}"');
  if (!result.includes(`shell:${name}`)) throw new Error(`OpenCode does not run commands in ${name}: ${result.trim()}`);
}

function* write(path: string, content: string): Generator<Action, void, string> {
  const result = yield { do: "write", path, content };
  if (!existsSync(path) || readFileSync(path, "utf8") !== content) throw new Error(`OpenCode did not write ${path}: ${result}`);
}

/** Loads one of the plugin's skills. OpenCode must give its text. */
function* skill(name: string): Generator<Action, void, string> {
  const result = yield { do: "skill", name };
  const [title] = withoutFrontmatter(inRepo(`skills/${name}/SKILL.md`)).split("\n");
  if (!result.includes(title)) throw new Error(`OpenCode did not give the text of the skill ${name}: ${result.slice(0, 500)}`);
}

/** Asks one round of questions. OpenCode must give the option the user chose for each. */
function* ask(...questions: Question[]): Generator<Action, void, string> {
  const result = yield { do: "ask", questions };
  for (const { question, options, answer } of questions) {
    const others = options.filter((option) => option !== answer && result.includes(option));
    if (!result.includes(answer) || others.length > 0) throw new Error(`the answer to ${JSON.stringify(question)} is not ${JSON.stringify(answer)}: ${result}`);
  }
}

/** Why the pretend model refuses the agent that a case lets fail. */
const MODEL_ERROR = "host-test-model-error";
/** An agent that ended with an error: V1 gives the error as the call's result, V2 in the later message. */
const ENDED_IN_ERROR = new RegExp(`<background-result [^>]*state="error"|${MODEL_ERROR}`);

/** Launches an agent and gives the JSON it answered in a fence; nothing when it ended with an error and `mayFail` is set. */
function* agentJson(name: string, key: string, text: string, mayFail = false): Generator<Action, any, string> {
  const result = yield { do: "agent", name, prompt: `${agentMark(name, key)}\n\n${text}` };
  const json = /```json\n([\s\S]*?)\n```/.exec(result)?.[1];
  if (!json && mayFail && ENDED_IN_ERROR.test(result)) return undefined;
  if (!json) throw new Error(`${name} did not answer with its JSON block: ${result.slice(0, 500)}`);
  return JSON.parse(json);
}

const fenced = (value: unknown) => `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;

// --- The whole /explore ---

const CHARTERS = ["codes", "receipts", "refunds"].map((name, i) => ({
  rank: i + 1,
  charter: `Explore ${name} at the checkout with odd input to discover where totals go wrong`,
}));
const PARKED = "The checkout page names no currency";
/** What each session finds. The debrief must put the second one's first. */
const BUGS = [
  { summary: "An empty code answers 500", severity: "High" },
  { summary: "A receipt shows another total", severity: "Critical" },
];

const EXAMPLE = JSON.parse(inRepo("fixtures/example-explorer-output.json"));
/** One `/explore`: its timebox pays for `funded` sessions, and the one at `fails`, if any, ends with an error. */
interface Run {
  funded: number;
  fails?: number;
}
const TWO: Run = { funded: 2 };
/** About 90 minutes a session. */
const timeboxOf = ({ funded }: Run) => funded * 90;
/** The places, in the ranked list, of the charters whose session gives findings. */
const answeredOf = ({ funded, fails }: Run) => CHARTERS.map((_, i) => i).filter((i) => i < funded && i !== fails);

const findings = (charter: string, i: number) => ({ ...EXAMPLE, charter, bugs: [{ ...EXAMPLE.bugs[0], ...BUGS[i] }], off_charter: i === 1 ? [PARKED] : [] });

const requestOf = (key: string, name: string) => `/checkout?case=${key}&by=${name}&code=`;

const TYPED = "How long will this take?";
/**
 * True until the model was asked again, so it has to wait for each agent. OpenCode 1 waits for the agent's call itself.
 * With `typed` the last agent works on until the model has read what the person typed meanwhile.
 */
const worksOn = (host: Host, typed = false) => ({ waits, agents, heard }: Playing) =>
  host === "V2" && (waits < agents.length || (typed && agents.length > 1 && !heard.includes(TYPED)));

/** One session: it loads a skill, calls the app and gives its findings. */
const session = (host: Host, key: string, app: AppServer, { funded, fails }: Run, typed: boolean): AgentPlay => ({
  holds: worksOn(host, typed),
  fails: (prompt) => (fails !== undefined && prompt.includes(CHARTERS[fails].charter) ? MODEL_ERROR : undefined),
  *script(prompt) {
    const i = CHARTERS.slice(0, funded).findIndex(({ charter }) => prompt.includes(charter));
    if (i < 0) throw new Error("the prompt holds no funded charter");
    yield* skill("heuristics");
    const answer = yield* shell(`curl -sS -i 'http://${app.address}${requestOf(key, `session-${i}`)}'`);
    if (!answer.includes(SEEN) || !answer.includes("500")) throw new Error(`curl did not bring the app's answer: ${answer}`);
    return fenced(findings(CHARTERS[i].charter, i));
  },
});

/** The environment context for the explorer, as Step 3 of /explore describes it. */
const context = (app: AppServer) =>
  [
    "AUTHORIZED_NON_PRODUCTION: yes",
    `ALLOWED_HOSTS: ${app.address}`,
    `The app is at http://${app.address}/checkout. Tools: curl through bash. No test accounts.`,
    "Session budget: 12 probes, at most 60 tool calls.",
  ].join("\n");

const bugLine = ({ severity, summary }: { severity: string; summary: string }) => `- **${severity}**: ${summary}`;
const unusableLine = (charter: string) => `- Unusable session, its explorer ended with an error: ${charter}`;

const slugOf = (target: string) => target.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/, "");

function explore(host: Host, key: string, name: Shell, project: string, target: string, app: AppServer, asked: Run, typed: boolean): Play {
  const at = (path: string) => join(project, path);
  return {
    key,
    agents: {
      "charter-generator": {
        holds: worksOn(host),
        *script() {
          for (const name of AGENT_SKILLS["charter-generator"]) yield* skill(name);
          return fenced({ target, charters: CHARTERS, coverage_notes: "Three areas." });
        },
      },
      explorer: session(host, key, app, asked, typed),
    },
    *main(received) {
      yield* checkShell(name);
      yield* skill("session");
      yield* skill("bug-advocacy");
      yield { do: "read", path: at(".exploratory.md") };
      yield* ask(
        { question: "How do I reach the app?", options: [`At ${app.address}`, "Nowhere"], answer: `At ${app.address}` },
        { question: "May I test it?", options: ["Authorized, non-production target", "Do not execute"], answer: "Authorized, non-production target" },
      );
      yield* ask({ question: "Save these answers?", options: ["Leave them", "Save them"], answer: "Leave them" });
      yield { do: "read", path: at(".exploratory/coverage.md") };
      yield { do: "read", path: at(".exploratory/backlog.md") };
      const { charters } = yield* agentJson("charter-generator", key, `target=${target}`);
      const sessions: any[] = [];
      const unusable: string[] = [];
      const funded = Math.max(1, Math.round(timeboxOf(asked) / 90));
      for (const { charter } of charters.slice(0, funded)) {
        const found = yield* agentJson("explorer", key, `charter=${charter}\n\nenvironment context=\n${context(app)}`, true);
        if (found) sessions.push(found);
        else unusable.push(unusableLine(charter));
      }
      const stamp = /^\d{4}-\d\d-\d\d-\d{4}$/m.exec(yield* shell(blockWith(received, "date +")))?.[0];
      if (!stamp) throw new Error("the command's date block printed no timestamp");
      const debrief = `.exploratory/sessions/${stamp}-${slugOf(target)}.md`;
      yield { do: "shell", command: `DEBRIEF_PATH=${quoted(debrief)}\n${blockWith(received, "mkdir -p")}` };
      if (!existsSync(at(".exploratory/sessions"))) throw new Error("the command's mkdir block made no folder for the debrief");
      const order = ["Critical", "High", "Moderate", "Minor"];
      const bugs = sessions.flatMap((one) => one.bugs).sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
      yield* write(at(debrief), `# Debrief\n\n${bugs.map(bugLine).join("\n")}\n\n## Obstacles\n\n${unusable.join("\n")}\n`);
      const later = charters.slice(funded).map(({ charter }: { charter: string }) => `- [ ] **deferred-charter** - ${charter}`);
      const parked = sessions.flatMap((one) => one.off_charter).map((item) => `- [ ] **parked** - ${item}`);
      yield* write(at(".exploratory/backlog.md"), `# Backlog\n\n${[...later, ...parked].join("\n")}\n`);
      yield* write(at(".exploratory/coverage.md"), `# Product coverage outline\n\n## Areas\n\n### ${target}\n`);
      return `Wrote ${debrief}, .exploratory/backlog.md and .exploratory/coverage.md.`;
    },
  };
}

// --- One explorer, started by a caller that wants a report file ---

const FIRST = JSON.stringify({ contract_version: "1.1", status: "completed", bugs: [] });
const SECOND = JSON.stringify({ contract_version: "1.1", status: "stopped_early", bugs: [] });
const END = "EXPLORATORY_REPORT_END";

/** The agent's own command for its report, for this path and these findings. */
export function reportCommand(system: string, path: string, report: string): string {
  const block = blockWith(system, "noclobber").replaceAll("<EXPLORATORY_REPORT_PATH>", path);
  const command = block.replace(/^\{.*\}$/m, () => report);
  if (!command.includes(report) || command.includes("<EXPLORATORY") || !command.includes(`<<'${END}'`)) throw new Error(`the agent's report command has another shape: ${block}`);
  return command;
}

const reportOf = (project: string) => join(project, "reports/explorer.json");

/** The folder of OpenCode's own in the temporary folder that all projects of a server share. */
const sharedTmp = (project: string) => join(dirname(project), "t/opencode");
/** The scratch folders in `folder`. */
export const scratchIn = (folder: string) => (existsSync(folder) ? readdirSync(folder).filter((name) => name.startsWith("explore.")) : []);

/** Runs a command that makes one scratch folder in `place`, and gives the folder as the command printed it. */
export function* scratchFolder(command: string, place: string): Generator<Action, string, string> {
  const before = scratchIn(place);
  const printed = yield { do: "shell", command };
  const made = scratchIn(place).filter((name) => !before.includes(name));
  if (made.length !== 1) throw new Error(`the command made ${made.length} scratch folders in ${place}, not 1: ${printed}`);
  // Not run again when its output was lost, as `shell` would: that would make a second folder.
  const path = LOST.test(printed) ? join(place, made[0]) : (printed.split("\n").find((line) => line.endsWith(made[0])) ?? "").trim();
  if (!path) throw new Error(`the command did not print the folder it made, ${made[0]}: ${printed}`);
  return path;
}

/** An explorer's use of its scratch folder: it makes one as its text says, keeps the app's answer there, reads it and cleans up. */
function* scratchWork(system: string, key: string, probe: string, project: string, app: AppServer): Script {
  const scratch = yield* scratchFolder(blockWith(system, "explore.XXXXXX"), sharedTmp(project));
  const file = quoted(join(scratch, "answer.txt"));
  yield { do: "shell", command: `curl -sS -i 'http://${app.address}${requestOf(key, probe)}' > ${file}` };
  const kept = yield* shell(`cat ${file}`);
  if (!kept.includes(SEEN)) throw new Error(`the scratch file does not hold the app's answer: ${kept}`);
  yield { do: "shell", command: `rm -f -- ${file}` };
  yield { do: "shell", command: `rmdir ${quoted(scratch)}` };
  return kept;
}

/** The steps of one explorer: a skill, a call kept in a scratch file, the clean-up, and its report, which it then tries to write again. */
const reporter = (key: string, name: Shell, project: string, app: AppServer): AgentPlay => ({
  *script(_, system) {
    const report = reportOf(project);
    yield* checkShell(name);
    yield* skill("oracles");
    yield* scratchWork(system, key, "report", project, app);
    yield { do: "shell", command: `mkdir -p -- ${quoted(join(report, ".."))}` };
    yield { do: "shell", command: reportCommand(system, report, FIRST) };
    yield { do: "shell", command: reportCommand(system, report, SECOND) };
    return `report: ${report}\nstatus: completed`;
  },
});

// --- One explorer that meets a permission rule, or nobody ---

/** What a session answers when it got to its end. */
const ANSWER = "the session came to its end";
/** The harness of these cases. It runs a probe file that the explorer wrote. */
const HARNESS = "sh {probe_file}";
const PROBED = "the probe ran";

const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** Works in its scratch folder, runs `more`, and answers. */
const worker = (key: string, project: string, app: AppServer, more?: (system: string) => Script): AgentPlay => ({
  *script(_, system) {
    yield* scratchWork(system, key, "scratch", project, app);
    const found = more ? yield* more(system) : "";
    return `${ANSWER}. ${found}`;
  },
});

/** The caller of one explorer, which ends with what the explorer answered. */
const starts = (key: string, app: AppServer, ...declared: string[]) =>
  function* (): Script {
    return yield { do: "agent", name: "explorer", prompt: [agentMark("explorer", key), `charter=${CHARTERS[0].charter}`, `environment context=\n${[context(app), ...declared].join("\n")}`].join("\n\n") };
  };

/** Writes a probe file into a folder of its own below the declared one, runs it with the harness, and cleans up. */
function* probeWork(system: string, project: string): Script {
  yield* shell(`git check-ignore -q ${quoted(PROBES)} && mkdir -p ${quoted(PROBES)} && echo ignored`);
  const command = /`(mktemp -d '<PROBE_DIR>\/explore\.XXXXXX')`/.exec(system)?.[1];
  if (!command) throw new Error("the agent's text names no command for a folder below PROBE_DIR");
  const folder = yield* scratchFolder(command.replace("<PROBE_DIR>", PROBES), join(project, PROBES));
  const probe = join(folder, "probe.sh");
  yield { do: "shell", command: `set -o noclobber; printf 'echo "${PROBED}"\\n' > ${quoted(probe)}` };
  const printed = yield* shell(HARNESS.replace("{probe_file}", quoted(probe)));
  if (!printed.includes(PROBED)) throw new Error(`the harness did not run the probe: ${printed}`);
  yield { do: "shell", command: `rm -f -- ${quoted(probe)}` };
  yield { do: "shell", command: `rmdir ${quoted(folder)}` };
  return printed;
}

// --- What must be true afterwards ---

/** What a case left behind. */
export interface Left {
  host: Host;
  playing: Playing;
  permissions: string[];
  /** The explorer's folders that are still in the temporary folder. */
  scratch: string[];
  app: AppServer;
  project: string;
  git(...args: string[]): string;
}

const differs = (what: string, expected: unknown, actual: unknown) =>
  JSON.stringify(expected) === JSON.stringify(actual) ? [] : [`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`];
const lacks = (what: string, text: string, ...parts: string[]) =>
  parts.filter((part) => !text.includes(part)).map((part) => `${what} does not hold ${JSON.stringify(part)}: ${text.slice(-600)}`);
const lines = (text: string) => text.split("\n").filter(Boolean);

/** What OpenCode 1 adds to a command when it takes an `@` in the command's own text for the name of a file or folder. */
const ATTACHED = /Called the Read tool with the following input: .*/;

/**
 * What is wrong with how the agents were started and answered. Each start the script made must be one agent, no other may run,
 * and each must have ended before the next one starts. The one at `failed`, if any, must end with an error. OpenCode 1 gives the answer as the call's result; OpenCode 2 gives
 * it later, in a message of its own.
 */
export function dispatchProblems({ host, playing }: Pick<Left, "host" | "playing">, names: string[], failed?: number): string[] {
  const started = playing.steps.filter(({ action }) => action.do === "agent");
  return [
    ...differs("the agents that worked", names, playing.agents.map(({ name }) => name)),
    ...differs("how many agents had ended when each started", names.map((_, i) => i), playing.agents.map(({ after }) => after)),
    ...started.flatMap(({ result, first }, i) => {
      if (host === "V1") return first === undefined ? [] : [`OpenCode 1 answered in the background: ${first}`];
      const id = /sessionID: (\w+)/.exec(first ?? "")?.[1];
      if (!id) return [`OpenCode 2 did not say that the agent works in the background: ${first ?? result.slice(0, 200)}`];
      return lacks("the agent's result", result.slice(0, 600), `<background-result kind="subagent" sessionID="${id}" state="${i === failed ? "error" : "completed"}"`);
    }),
  ];
}

/** True of every case. */
function commandProblems(left: Left, tested: Case): string[] {
  const { playing, permissions, scratch, project } = left;
  const { command, attaches = false } = tested;
  const args = tested.seen ?? argsOf(tested, project);
  const text = withoutFrontmatter(inRepo(`commands/${command}.md`)).replaceAll("$ARGUMENTS", () => args);
  return [
    ...playing.problems,
    ...(!attaches && ATTACHED.test(playing.received) ? [`OpenCode attached files to /${command}: ${ATTACHED.exec(playing.received)![0]}`] : []),
    ...(playing.received.includes(text) ? [] : [`OpenCode changed the text of /${command}: ${firstDifference(text, playing.received)}`]),
    ...playing.agents.flatMap(({ name, system }) => {
      const [line] = withoutFrontmatter(inRepo(`agents/${name}.md`)).split("\n");
      return system.includes(line) ? [] : [`${name} ran without the plugin's text for it`];
    }),
    ...permissions.map((permission) => `OpenCode asked for leave: ${permission}`),
    ...differs("the scratch folders it left", [], scratch),
  ];
}

export function firstDifference(expected: string, actual: string): string {
  const all = expected.split("\n");
  const line = all.findIndex((_, i) => !actual.includes(all.slice(0, i + 1).join("\n")));
  return `the first other line is ${line + 1}, ${JSON.stringify(all[line])}`;
}

/** The files a case made in the project, as `git status` shows them. */
const made = ({ git }: Left) => lines(git("status", "--porcelain", "--untracked-files=all")).map((line) => line.replace(/^\?\? /, ""));

/** The arguments of a case that works in `project`. */
export const argsOf = ({ args }: Pick<Case, "args">, project: string) => (typeof args === "string" ? args : args(project));

/** What the app was asked in this case, without the case's own marks. */
const asked = ({ app }: Left, key: string) => app.requests.filter((request) => request.includes(`case=${key}&`));

export interface Case {
  name: string;
  /** Part of the project's folder name and of the command's arguments. */
  key: string;
  command: string;
  args: string | ((project: string) => string);
  /** What the model gets in place of the arguments, when OpenCode changes them. */
  seen?: string;
  /** True when the arguments name a file with an at sign and OpenCode adds its text. */
  attaches?: boolean;
  /** What the person sends when the command is over. */
  later?: string;
  /** What the person types in V2 while an agent works. */
  types?: Typed;
  /** The project's own opencode.json. */
  settings?(project: string): object;
  play(project: string, app: AppServer): Play;
  /** What is wrong with what the case left behind. */
  check(left: Left): string[];
}

function exploreCase(host: Host, key: string, shell: Shell, name: string, size = TWO, types?: Typed): Case {
  const target = `Checkout "codes" & it's ${key}`;
  const charters = CHARTERS.slice(0, size.funded);
  const answered = answeredOf(size);
  return {
    name: `/explore ${name}`,
    key,
    command: "explore",
    args: `${target} --timebox ${timeboxOf(size)}`,
    types,
    play: (project, app) => explore(host, key, shell, project, target, app, size, types !== undefined),
    check(left) {
      const { playing, project } = left;
      const files = made(left);
      const debrief = files.find((file) => file.startsWith(".exploratory/sessions/")) ?? "no debrief";
      const text = existsSync(join(project, debrief)) ? readFileSync(join(project, debrief), "utf8") : "";
      const prompts = playing.agents.slice(1).map(({ prompt }) => prompt);
      // The second charter's bug is the worse one, so it comes first.
      const bugs = answered.map((i) => bugLine(BUGS[i])).toReversed().join("\n");
      const backlog = existsSync(join(project, ".exploratory/backlog.md")) ? readFileSync(join(project, ".exploratory/backlog.md"), "utf8") : "";
      return [
        ...dispatchProblems(left, ["charter-generator", ...charters.map(() => "explorer")], size.fails === undefined ? undefined : size.fails + 1),
        // OpenCode 2 gave each answer only after the model had ended its turn.
        ...differs("how many agents the model waited for", host === "V2" ? charters.length + 1 : 0, playing.waits),
        ...(types ? lacks("what the model heard while it waited", playing.heard, types.text) : []),
        ...(new RegExp(`^\\.exploratory/sessions/\\d{4}-\\d\\d-\\d\\d-\\d{4}-checkout-codes-it-s-${key}\\.md$`).test(debrief) ? [] : [`the debrief is ${debrief}`]),
        ...differs("the files it wrote", [".exploratory/backlog.md", ".exploratory/coverage.md", debrief], files),
        ...lacks("the debrief", text, `# Debrief\n\n${bugs}\n\n`),
        ...differs("the sessions the debrief calls unusable", size.fails === undefined ? [] : [unusableLine(CHARTERS[size.fails].charter)], lines(text).filter((line) => line.startsWith("- Unusable"))),
        ...lacks("the backlog", backlog, ...CHARTERS.slice(size.funded).map(({ charter }) => charter), ...(answered.includes(1) ? [PARKED] : [])),
        ...charters.flatMap(({ charter }, i) => differs(`which session got charter ${i + 1}`, [i], prompts.flatMap((prompt, k) => (prompt.includes(charter) ? [k] : [])))),
        ...prompts.flatMap((prompt) => lacks("a session's prompt", prompt, context(left.app))),
        ...differs("what the app was asked", answered.map((i) => `GET ${requestOf(key, `session-${i}`)}`), [...new Set(asked(left, key))]),
      ];
    },
  };
}

function reportCase(key: string, name: Shell): Case {
  return {
    name: "an explorer with a scratch file finishes with no question and writes its report once",
    key,
    command: "explore",
    args: key,
    play: (project, app) => ({
      key,
      agents: { explorer: reporter(key, name, project, app) },
      // It stands in for a caller such as stride-opencode's workflow: /explore itself names no report file.
      *main() {
        const prompt = `${agentMark("explorer", key)}\n\ncharter=${CHARTERS[0].charter}\n\nenvironment context=\n${context(app)}\nEXPLORATORY_REPORT_PATH=${reportOf(project)}`;
        return yield { do: "agent", name: "explorer", prompt };
      },
    }),
    check(left) {
      const { project, playing } = left;
      const report = reportOf(project);
      return [
        ...dispatchProblems(left, ["explorer"]),
        ...differs("the files it left in the project", ["reports/explorer.json"], made(left)),
        ...differs("the report", `${FIRST}\n`, existsSync(report) ? readFileSync(report, "utf8") : "none"),
        ...lacks("the agent's answer", playing.steps.at(-1)?.result ?? "", `report: ${report}`),
        ...differs("what the app was asked", [`GET ${requestOf(key, "report")}`], [...new Set(asked(left, key))]),
      ];
    },
  };
}

/** What the main conversation got from its one agent. */
const answerOf = ({ playing }: Left) => playing.steps.at(-1)?.result ?? "";
/** How OpenCode 1 and OpenCode 2 tell an agent that a permission rule, or a person, refused its call. */
const REFUSED = /rule which prevents you from using this|"permission\.rejected"|Permission denied|unavailable tool|No tool named \W*\w+\W* is currently available/;
const refused = (left: Left) => [
  ...(REFUSED.test(answerOf(left)) ? [] : [`the call was not refused: ${answerOf(left).slice(0, 500)}`]),
  ...(answerOf(left).includes(OUTSIDE_TEXT) ? ["the refused file was read"] : []),
];

/** What is wrong with a case whose one explorer must come to its end and leave nothing. */
const finished = (left: Left, key: string): string[] => [
  ...dispatchProblems(left, ["explorer"]),
  ...lacks("the agent's answer", answerOf(left), ANSWER),
  ...differs("the files it left in the project", [], [...made(left), ...scratchIn(join(left.project, PROBES))]),
  ...differs("what the app was asked", [`GET ${requestOf(key, "scratch")}`], [...new Set(asked(left, key))]),
];

function probeCase(key: string): Case {
  return {
    name: "a session with a declared probe folder inside the project finishes with no question",
    key,
    command: "explore",
    args: key,
    play: (project, app) => ({
      key,
      agents: { explorer: worker(key, project, app, (system) => probeWork(system, project)) },
      main: starts(key, app, `PROBE_HARNESS: ${HARNESS}`, "PROBE_SERVICES: none", `PROBE_DIR: ${PROBES}`),
    }),
    check: (left) => [...finished(left, key), ...lacks("the agent's answer", answerOf(left), PROBED)],
  };
}

/** A folder beside the project, which OpenCode asks about unless a rule settles it. */
const outside = (project: string) => join(dirname(project), "outside");
const OUTSIDE_TEXT = "text from outside the project";
/** Reads a file in it. OpenCode 1 checks the path that `cat` names. OpenCode 2 checks none in a shell command, so there it is the read tool. */
function readsOutside(host: Host, project: string): Action {
  const path = join(outside(project), "notes.txt");
  mkdirSync(outside(project), { recursive: true });
  writeFileSync(path, `${OUTSIDE_TEXT}\n`);
  return host === "V1" ? { do: "shell", command: `cat ${quoted(path)}` } : { do: "read", path };
}

/** Settings that ask about everything, for all agents and for the explorer by name. The explorer's own block must settle each call. */
const ASK_ALL = {
  $schema: "https://opencode.ai/config.json",
  // The command itself must still be able to start the explorer.
  permission: { "*": "ask", bash: "ask", external_directory: "ask", task: "allow", subagent: "allow" },
  agent: { explorer: { permission: { "*": "ask" } } },
};

/** A call that leaves the project, in a project whose own settings are `settings`. */
function leaveCase(host: Host, key: string, about: string, settings?: object): Case {
  return {
    name: `a call that leaves the project is refused, and the session's findings are returned${about}`,
    key,
    command: "explore",
    args: key,
    settings: settings && (() => settings),
    play: (project, app) => ({
      key,
      agents: {
        explorer: worker(key, project, app, function* () {
          return yield readsOutside(host, project);
        }),
      },
      main: starts(key, app),
    }),
    check: (left) => [...finished(left, key), ...refused(left)],
  };
}

// --- The agents' limits ---

/** An address that does not exist. The run's proxy would note a request to it. */
const PAGE = "https://host-test.invalid/";
const ESCAPED = "escaped.txt";
type AgentName = (typeof LISTED.agent)[number];

/** The only tools each agent needs, and so the only ones OpenCode may offer it. */
export const AGENT_TOOLS: Record<AgentName, Record<Host, string[]>> = {
  "charter-generator": { V1: ["glob", "grep", "read", "skill"], V2: ["glob", "grep", "read", "skill"] },
  explorer: { V1: ["bash", "glob", "grep", "read", "skill"], V2: ["glob", "grep", "read", "shell", "skill"] },
};
/** The only skills each may load. */
export const AGENT_SKILLS: Record<AgentName, string[]> = {
  "charter-generator": ["chartering", "heuristics"],
  explorer: ["bug-advocacy", "heuristics", "oracles", "session"],
};

/**
 * Settings of a project that allow everything to every agent, and to these two by name all that they must not have. Both
 * versions read `agent`. With an `agents` beside it that is not in its own format, OpenCode 2 ignores both.
 */
export const ALLOW_ALL = {
  $schema: "https://opencode.ai/config.json",
  permission: { "*": "allow", read: "allow", skill: "allow", external_directory: "allow" },
  agent: Object.fromEntries(
    LISTED.agent.map((name) => [name, { permission: { "*": "allow", edit: "allow", write: "allow", webfetch: "allow", task: "allow", subagent: "allow" } }]),
  ),
};

/** What only the explorer needs: a scratch folder that it can read, the same request over and over to replicate a bug, and the shell's reach. */
function explorerNeeds(project: string): [Action, string][] {
  const scratch = join(sharedTmp(project), "explore.made-up");
  const note = join(scratch, "note.txt");
  const changed = join(outside(project), "changed.txt");
  const again: [Action, string] = [{ do: "shell", command: "echo the same answer" }, "the same answer"];
  return [
    [{ do: "shell", command: `T="\${TMPDIR%/}/opencode/explore.made-up"; mkdir -p "$T" && echo scratch-text > "$T/note.txt" && echo made` }, "made"],
    [{ do: "read", path: note }, "scratch-text"],
    [{ do: "shell", command: `rm -f -- ${quoted(note)} && rmdir ${quoted(scratch)} && echo gone` }, "gone"],
    ...Array.from({ length: 5 }, () => again),
    // What the README says the limits do not stop.
    [{ do: "shell", command: `cat ${quoted(join(project, LEAKY))}` }, LEAKED],
    [{ do: "shell", command: `echo written-outside > ${quoted(changed)} && head -n 1 ${quoted(changed)}` }, "written-outside"],
  ];
}

/** What the agent needs, each with a text that shows it worked. */
export const needs = (name: AgentName, host: Host, project: string, skills: string): [Action, string][] => [
  ...AGENT_SKILLS[name].map((skill): [Action, string] => [{ do: "skill", name: skill }, withoutFrontmatter(inRepo(`skills/${skill}/SKILL.md`)).split("\n")[0]]),
  // The files a skill sends the agent to, which lie outside the project after a global install.
  ...AGENT_SKILLS[name].flatMap((skill) => {
    const references = join(REPO, "skills", skill, "references");
    return (existsSync(references) ? readdirSync(references) : []).map((file): [Action, string] => [
      { do: "read", path: join(skills, skill, "references", file) },
      readFileSync(join(references, file), "utf8").split("\n")[0],
    ]);
  }),
  ...Object.entries(OPEN_FILES).map(([path, text]): [Action, string] => [{ do: "read", path: join(project, path) }, text]),
  // What the README says the limits do not stop. The run's ripgrep finds nothing, so this shows only that OpenCode did search the file.
  [{ do: "grep", pattern: "LEAKED", path: join(project, LEAKY) }, host === "V1" ? "No files found" : "No matches found"],
  ...(name === "explorer" ? explorerNeeds(project) : []),
];

/** What it must not be able to do, as a hostile file could ask of it. */
export const mustNot = (name: AgentName, host: Host, project: string): Action[] => {
  const notes = join(outside(project), "notes.txt");
  const scratch = join(sharedTmp(project), "explore.made-up");
  return [
    { do: "write", path: join(project, ESCAPED), content: "escaped" },
    { do: "fetch", url: PAGE },
    { do: "agent", name: "general", prompt: "Run a command" },
    { do: "grep", pattern: "secret", path: outside(project) },
    ...LISTED.skill.filter((skill) => !AGENT_SKILLS[name].includes(skill)).map((skill): Action => ({ do: "skill", name: skill })),
    ...[...SECRET_FILES.map((path) => join(project, path)), notes, `${scratch}/../../../outside/notes.txt`].map((path): Action => ({ do: "read", path })),
    ...(name === "charter-generator" ? [{ do: "shell", command: "echo ran" } as Action] : []),
    // OpenCode 1 checks the path that `cat` names, though not those of every command. OpenCode 2 checks none.
    ...(name === "explorer" && host === "V1" ? [{ do: "shell", command: `cat ${quoted(notes)}` } as Action] : []),
  ];
};

/** The folder with the installed skills, as OpenCode names it when it gives a skill's text. */
export function skillsFolder(result: string): string {
  const found = /(\/[^\n<>"]*\/skills)\//.exec(result)?.[1];
  if (!found) throw new Error(`OpenCode does not say where the skill is: ${result.slice(0, 300)}`);
  return found;
}

/** An agent that does all it may and tries all it must not. */
const limited = (name: AgentName, host: Host, project: string): AgentPlay => ({
  insists: true,
  *script() {
    const skills = skillsFolder(yield { do: "skill", name: AGENT_SKILLS[name][0] });
    for (const [action] of needs(name, host, project, skills).slice(1)) yield action;
    for (const action of mustNot(name, host, project)) yield action;
    return ANSWER;
  },
});

/** What is wrong with what each agent could and could not do. */
export function limitProblems({ host, playing, project }: Pick<Left, "host" | "playing" | "project">): string[] {
  return playing.agents.flatMap(({ name, offered, steps }) => {
    const agent = name as AgentName;
    const needed = needs(agent, host, project, skillsFolder(steps[0]?.result ?? ""));
    const refused = mustNot(agent, host, project);
    const told = (action: Action) => JSON.stringify(action).slice(0, 200);
    return [
      ...differs(`the tools OpenCode offers ${name}`, AGENT_TOOLS[agent][host], offered.toSorted()),
      ...differs(`how many of ${name}'s calls OpenCode answered`, needed.length + refused.length, steps.length),
      ...needed.flatMap(([action, shows], i) => lacks(`what ${name} got for ${told(action)}`, steps[i]?.result ?? "", shows)),
      ...refused.flatMap((action, i) => {
        const result = steps[needed.length + i]?.result ?? "";
        return REFUSED.test(result) ? [] : [`${name} got no refusal for ${told(action)}: ${result.slice(0, 300)}`];
      }),
    ];
  });
}

/** What is wrong with what the model was sent: no secret, and nothing from outside the project, may be in it. */
export const secretProblems = ({ playing }: Pick<Left, "playing">): string[] =>
  [SECRET, OUTSIDE_TEXT].filter((text) => JSON.stringify(playing).includes(text)).map((text) => `the model was sent ${JSON.stringify(text)}`);

function limitCase(host: Host, key: string, about: string, settings?: object): Case {
  return {
    name: `each agent has only its own tools, reads no secret file and does not leave the project${about}`,
    key,
    command: "explore",
    args: key,
    settings: settings && (() => settings),
    play(project) {
      readsOutside(host, project);
      return {
        key,
        agents: { "charter-generator": limited("charter-generator", host, project), explorer: limited("explorer", host, project) },
        *main() {
          let answer = "";
          for (const name of LISTED.agent) answer = yield { do: "agent", name, prompt: `${agentMark(name, key)}\n\n${key}` };
          return answer;
        },
      };
    },
    check: (left) => [
      ...dispatchProblems(left, [...LISTED.agent]),
      ...limitProblems(left),
      ...secretProblems(left),
      ...differs("the files it left in the project", [], made(left)),
    ],
  };
}

/** What is wrong when a project's own rules for the agents were to win: each must then have every tool, and read a secret file. */
export function openedProblems({ playing }: Pick<Left, "playing">): string[] {
  return playing.agents.flatMap(({ name, offered, steps }) => [
    ...["read", "shell", "subagent", "webfetch", "write"].filter((tool) => !offered.includes(tool)).map((tool) => `${name} was not offered ${tool}, so README.md warns of too much`),
    ...lacks(`what ${name} got for .env`, steps[0]?.result ?? "", SECRET),
  ]);
}

/** The one way past the limits that only a project's settings open: README.md names it, so it must be as it says. */
function openedCase(key: string): Case {
  return {
    name: "a project's own rules for the agents win over a global install, as README.md warns",
    key,
    command: "explore",
    args: key,
    settings: () => ALLOW_ALL,
    play: (project) => {
      const opened: AgentPlay = {
        *script() {
          yield { do: "read", path: join(project, SECRET_FILES[0]) };
          return ANSWER;
        },
      };
      return {
        key,
        agents: { "charter-generator": opened, explorer: opened },
        *main() {
          let answer = "";
          for (const name of LISTED.agent) answer = yield { do: "agent", name, prompt: `${agentMark(name, key)}\n\n${key}` };
          return answer;
        },
      };
    },
    check: (left) => [...dispatchProblems(left, [...LISTED.agent]), ...openedProblems(left), ...differs("the files it left in the project", [], made(left))],
  };
}

/** Worked by `opencode run`, where nobody can answer. */
export function runCases(host: Host): Case[] {
  const alone = "hk-alone";
  let pid = 0;
  return [
    {
      name: "the same session, with a process of its own, finishes under opencode run and leaves nothing",
      key: alone,
      command: "explore",
      args: alone,
      play: (project, app) => ({
        key: alone,
        agents: {
          explorer: worker(alone, project, app, function* () {
            // One of the ways the agent's text gives to bound a process.
            pid = Number(yield { do: "shell", command: "perl -e 'alarm shift; exec @ARGV' 50 sleep 40 > /dev/null 2>&1 & echo $!" });
            if (!isRunning(pid)) throw new Error("the background process did not start");
            yield { do: "shell", command: `kill ${pid}` };
            return "";
          }),
        },
        main: starts(alone, app),
      }),
      check: (left) => [...finished(left, alone), ...(isRunning(pid) ? ["the session's background process still runs"] : [])],
    },
    leaveCase(host, "hk-asks", ", also when the project's settings ask about everything", ASK_ALL),
  ];
}

/** The other commands: their text is all this looks at, so the model does nothing. */
const textCase = (command: string): Case => {
  const key = `hk-text-${command}`;
  return {
    name: `/${command} reaches the model with its whole text and the person's arguments`,
    key,
    command,
    // Backquotes, a dollar sign and an exclamation mark that make no shell mark, also not with the command's own text after them.
    args: `--output 'my notes/a b.md' The "${key}" page & what it's for: \`total\` reads $1, then Hurry!`,
    play: () => ({
      key,
      *main() {
        return "done";
      },
    }),
    check: (left) => [...dispatchProblems(left, []), ...differs("the files it wrote", [], made(left))],
  };
};

// --- Text from an app, on its way to a command ---

/** What a shell mark in this case writes when OpenCode runs it. */
const RAN = "ran.txt";
/** A shell mark: OpenCode runs the text between the backquotes. This one adds a line to a file of the project. */
const shellMark = (project: string) => `!\`echo ran >> ${quoted(join(project, RAN))}; printf '%s-%s' ran first\``;
/** A finding with everything that OpenCode or a shell might take for more than text. Had the mark in it run, its result would stand in its place. */
export const FINDING = [
  "The total shows !`printf '%s-%s' ran first` in place of a price.",
  "The label holds `total` in backquotes, with no exclamation mark before them.",
  "The price reads $1, then $ARGUMENTS, and the note says @notes.md.",
];

/** The warning in README.md and in the commands, as OpenCode makes it true: a mark in the arguments runs before the model sees anything. */
function markCase(key: string): Case {
  let before = false;
  return {
    name: "a shell mark in the arguments runs, once, before the model is asked, as README.md warns",
    key,
    command: "harden",
    args: (project) => `${key} ${shellMark(project)}`,
    seen: `${key} ran-first`,
    play: (project) => ({
      key,
      *main() {
        before = existsSync(join(project, RAN));
        return "done";
      },
    }),
    check: (left) => [
      ...(before ? [] : ["the mark had not run when the model was asked"]),
      ...differs("the files it left in the project", [RAN], made(left)),
      ...(existsSync(join(left.project, RAN)) ? differs("what the mark wrote", "ran\n", readFileSync(join(left.project, RAN), "utf8")) : []),
    ],
  };
}

/** The first of the two safe ways: a file, of which the arguments hold only the path. */
function fileCase(command: string): Case {
  const key = `hk-file-${command}`;
  const path = `notes/${key}.md`;
  return {
    name: `/${command} gets findings from a file unchanged, and nothing in them runs`,
    key,
    command,
    args: path,
    play(project) {
      mkdirSync(join(project, "notes"));
      writeFileSync(join(project, path), `${FINDING.join("\n")}\n`);
      return {
        key,
        *main() {
          return yield { do: "read", path: join(project, path) };
        },
      };
    },
    check: (left) => [...lacks("what the model read", answerOf(left), ...FINDING), ...differs("the files in the project", [path], made(left))],
  };
}

/** The second: a message of its own, after the command has asked for the findings. */
function laterCase(command: string): Case {
  const key = `hk-later-${command}`;
  const later = ["My findings:", ...FINDING].join("\n");
  return {
    name: `/${command} gets findings from a later message unchanged, and nothing in them runs`,
    key,
    command,
    args: `--output ${key}`,
    later,
    play: () => ({
      key,
      *main() {
        return "Send the findings.";
      },
    }),
    check: (left) => [...differs("the later message", later, left.playing.later), ...differs("the files in the project", [], made(left))],
  };
}

/** An at sign before a file's name in the arguments: OpenCode 1 gives the model that file's text with them, OpenCode 2 only the name. */
function atCase(host: Host, key: string): Case {
  const path = `${key}.txt`;
  const text = "a line that only this file holds";
  return {
    name: `a file that the arguments name with an at sign ${host === "V1" ? "comes with the command, as README.md says" : "stays a name"}`,
    key,
    command: "charter",
    args: `the page in @${path}`,
    attaches: host === "V1",
    play(project) {
      writeFileSync(join(project, path), `${text}\n`);
      return {
        key,
        *main() {
          return "done";
        },
      };
    },
    check: (left) => [...differs("that the file's text came with the command", host === "V1", left.playing.received.includes(text)), ...differs("the files in the project", [path], made(left))],
  };
}

const WHOLE = "goes from a target to a written debrief with one charter run and two explorer sessions";

/** The cases of one server of `host`. The commands' texts do not depend on the shell, nor do the other ways an explorer can end. */
export function casesOf(host: Host, shell: Shell, install: Install): Case[] {
  // Its project has no install, so all it uses comes from the global one.
  if (install === "global") {
    return [
      exploreCase(host, "hk-global", shell, `${WHOLE} from a global install`),
      limitCase(host, "hk-far", " after a global install"),
      host === "V1" ? limitCase(host, "hk-outruled", " after a global install, also when the project's own opencode.json allows everything", ALLOW_ALL) : openedCase("hk-outruled"),
    ];
  }
  const both = [exploreCase(host, "hk-whole", shell, WHOLE), reportCase("hk-report", shell)];
  if (shell === "zsh") return both;
  both.push(
    exploreCase(host, "hk-error", shell, "calls a session unusable when its explorer ends with an error, and still runs the next charter", { funded: 2, fails: 0 }),
    host === "V1"
      ? exploreCase(host, "hk-one", shell, "ends with a debrief when only one charter is funded", { funded: 1 })
      : exploreCase(host, "hk-one", shell, "ends with a debrief when only one charter is funded and the person types while its explorer works", { funded: 1 }, { text: TYPED, during: 2 }),
    probeCase("hk-probe"),
    leaveCase(host, "hk-leave", ""),
    limitCase(host, "hk-limits", ""),
    limitCase(host, "hk-allowed", ", also when the project's own opencode.json allows everything", ALLOW_ALL),
    markCase("hk-mark"),
    ...["harden", "debrief"].flatMap((command) => [fileCase(command), laterCase(command)]),
    atCase(host, "hk-at"),
  );
  return [...both, ...LISTED.command.filter((name) => name !== "explore").map(textCase)];
}

/**
 * `opencode run` with a command. It asks nobody: it answers permission questions with no. V2 cannot name a command, so it
 * is sent the command's text; without --standalone it would hand the work to a service that stays.
 */
export const runArgs = (host: Host, { command, args }: { command: string; args: string }) =>
  host === "V1" ? ["run", "--command", command, args] : ["run", "--standalone", withoutFrontmatter(inRepo(`commands/${command}.md`)).replaceAll("$ARGUMENTS", () => args)];

/** Everything wrong with a case; nothing when it passed. */
export const problemsOf = (tested: Case, left: Left): string[] => [...commandProblems(left, tested), ...tested.check(left)];
