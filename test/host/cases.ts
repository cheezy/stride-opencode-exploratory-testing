// The cases (W3400): the project each works in, the script the model follows,
// and what must be true afterwards. A script takes the commands' and the
// agents' own shell blocks from the text OpenCode sent to the model, not from
// this checkout: so it runs what a person's OpenCode would run.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { SEEN, type AppServer } from "./app-server";
import { agentMark, type Action, type AgentPlay, type Play, type Playing, type Question } from "./model-server";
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

export function run(program: string, args: string[], cwd: string, env: Record<string, string>): string {
  const { status, error, stdout, stderr } = spawnSync(program, args, { cwd, env, encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL" });
  if (status !== 0) throw new Error(`${program} ${args.join(" ")} failed: ${error ?? stderr + stdout}`);
  return stdout;
}

/** A person's project: a git repository, with what `install` puts there committed. */
export function makeProject(project: string, env: Record<string, string>, install: () => void): void {
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, "readme.txt"), "a project\n");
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

/** Launches an agent and gives the JSON it answered in a fence. */
function* agentJson(name: string, key: string, text: string): Generator<Action, any, string> {
  const result = yield { do: "agent", name, prompt: `${agentMark(name, key)}\n\n${text}` };
  const json = /```json\n([\s\S]*?)\n```/.exec(result)?.[1];
  if (!json) throw new Error(`${name} did not answer with its JSON block: ${result.slice(0, 500)}`);
  return JSON.parse(json);
}

const fenced = (value: unknown) => `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;

// --- The whole /explore ---

const CHARTERS = ["codes", "receipts", "refunds"].map((name, i) => ({
  rank: i + 1,
  charter: `Explore ${name} at the checkout with odd input to discover where totals go wrong`,
}));
/** Two sessions of about 90 minutes. */
const TIMEBOX = 180;
const FUNDED = CHARTERS.slice(0, 2);
const [DEFERRED] = CHARTERS.slice(2);
const PARKED = "The checkout page names no currency";
/** What each session finds. The debrief must put the second one's first. */
const BUGS = [
  { summary: "An empty code answers 500", severity: "High" },
  { summary: "A receipt shows another total", severity: "Critical" },
];

const EXAMPLE = JSON.parse(inRepo("fixtures/example-explorer-output.json"));
const findings = (charter: string, i: number) => ({ ...EXAMPLE, charter, bugs: [{ ...EXAMPLE.bugs[0], ...BUGS[i] }], off_charter: i === 1 ? [PARKED] : [] });

const requestOf = (key: string, name: string) => `/checkout?case=${key}&by=${name}&code=`;

/** One session: it loads a skill, calls the app and gives its findings. */
const session = (key: string, app: AppServer): AgentPlay => ({
  *script(prompt) {
    const i = FUNDED.findIndex(({ charter }) => prompt.includes(charter));
    if (i < 0) throw new Error("the prompt holds no funded charter");
    yield* skill("heuristics");
    const answer = yield* shell(`curl -sS -i 'http://${app.address}${requestOf(key, `session-${i}`)}'`);
    if (!answer.includes(SEEN) || !answer.includes("500")) throw new Error(`curl did not bring the app's answer: ${answer}`);
    return fenced(findings(FUNDED[i].charter, i));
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

const slugOf = (target: string) => target.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/, "");

function explore(key: string, name: Shell, project: string, target: string, app: AppServer): Play {
  const at = (path: string) => join(project, path);
  return {
    key,
    agents: {
      "charter-generator": {
        *script() {
          return fenced({ target, charters: CHARTERS, coverage_notes: "Three areas." });
        },
      },
      explorer: session(key, app),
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
      for (const { charter } of charters.slice(0, Math.max(1, Math.round(TIMEBOX / 90)))) {
        sessions.push(yield* agentJson("explorer", key, `charter=${charter}\n\nenvironment context=\n${context(app)}`));
      }
      const stamp = /^\d{4}-\d\d-\d\d-\d{4}$/m.exec(yield* shell(blockWith(received, "date +")))?.[0];
      if (!stamp) throw new Error("the command's date block printed no timestamp");
      const debrief = `.exploratory/sessions/${stamp}-${slugOf(target)}.md`;
      yield { do: "shell", command: `DEBRIEF_PATH=${quoted(debrief)}\n${blockWith(received, "mkdir -p")}` };
      if (!existsSync(at(".exploratory/sessions"))) throw new Error("the command's mkdir block made no folder for the debrief");
      const order = ["Critical", "High", "Moderate", "Minor"];
      const bugs = sessions.flatMap((one) => one.bugs).sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
      yield* write(at(debrief), `# Debrief\n\n${bugs.map(({ severity, summary }) => `- **${severity}**: ${summary}`).join("\n")}\n`);
      const later = charters.slice(sessions.length).map(({ charter }: { charter: string }) => `- [ ] **deferred-charter** - ${charter}`);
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

/** The steps of one explorer: a skill, a call kept in a scratch file, the clean-up, and its report, which it then tries to write again. */
const reporter = (key: string, name: Shell, project: string, app: AppServer): AgentPlay => ({
  *script(_, system) {
    const report = reportOf(project);
    yield* checkShell(name);
    yield* skill("oracles");
    // Any folder outside the project will do here: how the agent's text says to make one is not this case's subject.
    const scratch = join(project, "../t", `scratch-${key}`);
    const file = quoted(join(scratch, "answer.txt"));
    const kept = yield* shell(`mkdir -p ${quoted(scratch)} && curl -sS -i 'http://${app.address}${requestOf(key, "report")}' > ${file} && cat ${file}`);
    if (!kept.includes(SEEN)) throw new Error(`the scratch file does not hold the app's answer: ${kept}`);
    const removed = yield* shell(`rm -f -- ${file}; rmdir ${quoted(scratch)}; echo removed`);
    if (existsSync(scratch)) throw new Error(`the scratch folder is still there: ${removed}`);
    yield { do: "shell", command: `mkdir -p -- ${quoted(join(report, ".."))}` };
    yield { do: "shell", command: reportCommand(system, report, FIRST) };
    yield { do: "shell", command: reportCommand(system, report, SECOND) };
    return `report: ${report}\nstatus: completed`;
  },
});

// --- What must be true afterwards ---

/** What a case left behind. */
export interface Left {
  host: Host;
  playing: Playing;
  permissions: string[];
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
 * and each must have its answer before the next one starts. OpenCode 1 gives the answer as the call's result; OpenCode 2 gives
 * it later, in a message of its own.
 */
export function dispatchProblems({ host, playing }: Pick<Left, "host" | "playing">, names: string[]): string[] {
  const started = playing.steps.filter(({ action }) => action.do === "agent");
  return [
    ...differs("the agents that worked", names, playing.agents.map(({ name }) => name)),
    ...differs("how many agents had answered when each started", names.map((_, i) => i), playing.agents.map(({ after }) => after)),
    ...started.flatMap(({ result, first }) => {
      if (host === "V1") return first === undefined ? [] : [`OpenCode 1 answered in the background: ${first}`];
      const id = /sessionID: (\w+)/.exec(first ?? "")?.[1];
      if (!id) return [`OpenCode 2 did not say that the agent works in the background: ${first ?? result.slice(0, 200)}`];
      return lacks("the agent's result", result.slice(0, 600), `<background-result kind="subagent" sessionID="${id}" state="completed"`);
    }),
  ];
}

/** True of every case. */
function commandProblems(left: Left, { command, args, mayAsk }: Case): string[] {
  const { playing, permissions } = left;
  const text = withoutFrontmatter(inRepo(`commands/${command}.md`)).replaceAll("$ARGUMENTS", () => args);
  return [
    ...playing.problems,
    ...(ATTACHED.test(playing.received) ? [`OpenCode attached files to /${command}: ${ATTACHED.exec(playing.received)![0]}`] : []),
    ...(playing.received.includes(text) ? [] : [`OpenCode changed the text of /${command}: ${firstDifference(text, playing.received)}`]),
    ...playing.agents.flatMap(({ name, system }) => {
      const [line] = withoutFrontmatter(inRepo(`agents/${name}.md`)).split("\n");
      return system.includes(line) ? [] : [`${name} ran without the plugin's text for it`];
    }),
    ...permissions.filter((permission) => !mayAsk?.test(permission)).map((permission) => `OpenCode asked for leave: ${permission}`),
  ];
}

export function firstDifference(expected: string, actual: string): string {
  const all = expected.split("\n");
  const line = all.findIndex((_, i) => !actual.includes(all.slice(0, i + 1).join("\n")));
  return `the first other line is ${line + 1}, ${JSON.stringify(all[line])}`;
}

/** The files a case made in the project, as `git status` shows them. */
const made = ({ git }: Left) => lines(git("status", "--porcelain", "--untracked-files=all")).map((line) => line.replace(/^\?\? /, ""));

/** What the app was asked in this case, without the case's own marks. */
const asked = ({ app }: Left, key: string) => app.requests.filter((request) => request.includes(`case=${key}&`));

export interface Case {
  name: string;
  /** Part of the project's folder name and of the command's arguments. */
  key: string;
  command: string;
  args: string;
  /** Permission prompts that are no fault of this case. */
  mayAsk?: RegExp;
  play(project: string, app: AppServer): Play;
  /** What is wrong with what the case left behind. */
  check(left: Left): string[];
}

function exploreCase(key: string, name: Shell, from = ""): Case {
  const target = `Checkout "codes" & it's ${key}`;
  return {
    name: `/explore goes from a target to a written debrief with one charter run and two explorer sessions${from}`,
    key,
    command: "explore",
    args: `${target} --timebox ${TIMEBOX}`,
    play: (project, app) => explore(key, name, project, target, app),
    check(left) {
      const { playing, project } = left;
      const files = made(left);
      const debrief = files.find((file) => file.startsWith(".exploratory/sessions/")) ?? "no debrief";
      const text = existsSync(join(project, debrief)) ? readFileSync(join(project, debrief), "utf8") : "";
      const prompts = playing.agents.slice(1).map(({ prompt }) => prompt);
      const [second, first] = BUGS.map(({ severity, summary }) => `- **${severity}**: ${summary}`);
      return [
        ...dispatchProblems(left, ["charter-generator", "explorer", "explorer"]),
        ...(new RegExp(`^\\.exploratory/sessions/\\d{4}-\\d\\d-\\d\\d-\\d{4}-checkout-codes-it-s-${key}\\.md$`).test(debrief) ? [] : [`the debrief is ${debrief}`]),
        ...differs("the files it wrote", [".exploratory/backlog.md", ".exploratory/coverage.md", debrief], files),
        ...lacks("the debrief", text, `${first}\n${second}\n`),
        ...lacks("the backlog", existsSync(join(project, ".exploratory/backlog.md")) ? readFileSync(join(project, ".exploratory/backlog.md"), "utf8") : "", DEFERRED.charter, PARKED),
        ...FUNDED.flatMap(({ charter }, i) => differs(`which session got charter ${i + 1}`, [i], prompts.flatMap((prompt, k) => (prompt.includes(charter) ? [k] : [])))),
        ...prompts.flatMap((prompt) => lacks("a session's prompt", prompt, context(left.app))),
        ...differs("what the app was asked", FUNDED.map((_, i) => `GET ${requestOf(key, `session-${i}`)}`), [...new Set(asked(left, key))]),
      ];
    },
  };
}

function reportCase(host: Host, key: string, name: Shell): Case {
  return {
    name: "the explorer loads a skill, calls the app, removes its scratch file and writes its report once",
    key,
    command: "explore",
    args: key,
    // The scratch folder is outside the project, and OpenCode 1 asks about it and the folder it is in.
    mayAsk: host === "V1" ? new RegExp(`^external_directory [^,]*/t/(scratch-${key}/)?\\*(,[^,]*/t/(scratch-${key}/)?\\*)*$`) : undefined,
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

/** Only OpenCode 2 has a wait: there an agent works in the background, and this one answers only once the model was asked again. */
function waitCase(key: string): Case {
  return {
    name: "a wait for a background agent ends when its answer comes",
    key,
    command: "explore",
    args: key,
    play: () => ({
      key,
      agents: {
        "charter-generator": {
          holds: ({ waited }) => !waited,
          *script() {
            return fenced({ target: key, charters: CHARTERS });
          },
        },
      },
      *main() {
        const { charters } = yield* agentJson("charter-generator", key, `target=${key}`);
        if (charters.length !== CHARTERS.length) throw new Error("the answer is not the agent's");
        return "done";
      },
    }),
    check: (left) => [...dispatchProblems(left, ["charter-generator"]), ...differs("the model waited", true, left.playing.waited), ...differs("the files it wrote", [], made(left))],
  };
}

/** The other commands: their text is all this looks at, so the model does nothing. */
const textCase = (command: string): Case => {
  const key = `hk-text-${command}`;
  return {
    name: `/${command} reaches the model with its whole text and the person's arguments`,
    key,
    command,
    args: `The "${key}" page & what it's for --output 'my notes/a b.md'`,
    play: () => ({
      key,
      *main() {
        return "done";
      },
    }),
    check: (left) => [...dispatchProblems(left, []), ...differs("the files it wrote", [], made(left))],
  };
};

/** The cases of one server of `host`. The commands' texts do not depend on the shell, nor does the wait. */
export function casesOf(host: Host, shell: Shell, install: Install): Case[] {
  // Its project has no install, so all it uses comes from the global one.
  if (install === "global") return [exploreCase("hk-global", shell, " from a global install")];
  const both = [exploreCase("hk-whole", shell), reportCase(host, "hk-report", shell)];
  if (shell === "zsh") return both;
  return [...both, ...(host === "V2" ? [waitCase("hk-wait")] : []), ...LISTED.command.filter((name) => name !== "explore").map(textCase)];
}

/** Everything wrong with a case; nothing when it passed. */
export const problemsOf = (tested: Case, left: Left): string[] => [...commandProblems(left, tested), ...tested.check(left)];
