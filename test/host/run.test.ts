// Tests of the host test's own parts (W3400): that the scripted model does what
// a script says, and that a run fails when it should and leaves nothing behind.
// They download nothing and start no OpenCode; small scripts stand in for it.
// The real run is `bun test/host/run.ts`.
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { SEEN, startAppServer } from "./app-server";
import {
  AGENT_SKILLS,
  AGENT_TOOLS,
  ALLOW_ALL,
  argsOf,
  blockWith,
  type Case,
  casesOf,
  dispatchProblems,
  FINDING,
  firstDifference,
  type Left,
  limitProblems,
  installNeighbour,
  LISTED,
  NEIGHBOUR,
  makeProject,
  mustNot,
  needs,
  openedProblems,
  problemsOf,
  quoted,
  reportCommand,
  run,
  runArgs,
  runCases,
  SECRET,
  SECRET_FILES,
  secretProblems,
  shell,
  shellBlocks,
  skillsFolder,
} from "./cases";
import { addressIn, connect } from "./drive";
import { agentMark, startModelServer, toolCall, type Action, type AgentPlay, type ModelServer, type Playing, type Script } from "./model-server";
import { lostItsParent, ProcessTracker } from "./processes";
import { allChecks, allPassed, CHECKS, main, type Options } from "./run";
import {
  childEnv,
  findRelease,
  freePort,
  hostConfig,
  makeFolders,
  pathIn,
  pinnedRelease,
  RELEASES,
  removeIfNew,
  startOutsideRecorder,
  unfit,
  writeConfig,
  type Host,
  type Release,
} from "./setup";

setDefaultTimeout(30_000);
const HOSTS: Host[] = ["V1", "V2"];

/** What the tests write, outside the runner's folder. */
let files: string;
/** The temporary folder the runner works in. It must be empty again after each run. */
let work: string;
let savedTmp: string | undefined;

beforeEach(() => {
  // The real path, as ps shows it for the programs in it.
  files = realpathSync(mkdtempSync(join(tmpdir(), "host-runner-test-")));
  work = join(files, "work");
  mkdirSync(work);
  savedTmp = process.env.TMPDIR;
  process.env.TMPDIR = work;
});

afterEach(() => {
  if (savedTmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = savedTmp;
  for (const pid of pids()) if (alive(pid)) process.kill(pid, "SIGKILL");
  rmSync(files, { recursive: true, force: true });
});

const pidFile = () => join(files, "pids");
const pids = () => (existsSync(pidFile()) ? readFileSync(pidFile(), "utf8").trim().split("\n").map(Number) : []);
/** False also for a process that has ended and waits for its parent to notice. */
const alive = (pid: number) => /^[^Z]/.test(spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim());

const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** An archive that holds `content` as the program `opencode`. */
function archive(host: Host, content: string): Release {
  const dir = mkdtempSync(join(files, "release-"));
  writeFileSync(join(dir, "opencode"), content);
  chmodSync(join(dir, "opencode"), 0o755);
  const file = join(dir, "release.tar.gz");
  spawnSync("tar", ["-czf", file, "-C", dir, "opencode"]);
  return { version: RELEASES[host].version, url: `file://${file}`, sha256: sha256(file) };
}

/** Programs that answer --version like OpenCode and do `body` for anything else. */
const stubs = (body: string) => (host: Host) =>
  archive(host, `#!/bin/sh\nif [ "$1" = --version ]; then echo ${RELEASES[host].version}; exit 0; fi\n${body}\n`);

/** A server that says it listens after `delayMs`, and has nothing: it lists nothing and never ends a command. */
function emptyOpenCode(delayMs: number) {
  const script = join(files, "opencode.ts");
  writeFileSync(
    script,
    `await Bun.sleep(${delayMs});
     const server = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 0, fetch(request) {
       const { pathname } = new URL(request.url);
       if (pathname.endsWith("/command") && request.method === "POST") return new Promise(() => {});
       return Response.json(pathname === "/session" ? { id: "1" } : pathname.startsWith("/api/") ? { data: [] } : []);
     } });
     console.log("opencode server listening on http://127.0.0.1:" + server.port);`,
  );
  return stubs(`exec ${process.execPath} ${script}`);
}

async function runMain(options: Options) {
  const lines: string[] = [];
  const passed = await main({ limits: { start: 10_000, grace: 200 }, print: (line) => lines.push(line), ...options });
  return { passed, output: lines.join("\n") };
}

/** A shell line that starts something that runs for ever in a process group of its own, and notes its pid. */
const leaveBehind = () => `set -m; (sleep 300) & echo $! >> ${pidFile()}`;

// --- The scripted model ---

const KEY = "hk-test";
const TOOLS: Record<Host, string[]> = {
  V1: ["bash", "write", "read", "skill", "task", "question"],
  V2: ["shell", "write", "read", "skill", "subagent", "question"],
};
type Said = { text?: string; tool?: string; args?: any };

/** Sends a request as OpenCode does and gives what the model said. */
async function ask(model: ModelServer, messages: object[], tools: string[]): Promise<Said> {
  const body = JSON.stringify({ messages, tools: tools.map((name) => ({ type: "function", function: { name } })) });
  const answer = await (await fetch(`${model.url}/chat/completions`, { method: "POST", body })).text();
  const { delta } = JSON.parse(answer.split("\n")[0].slice("data: ".length)).choices[0];
  const call = delta.tool_calls?.[0].function;
  return call ? { tool: call.name, args: JSON.parse(call.arguments) } : { text: delta.content };
}

const ANSWER = "the helper's answer";
const answers: AgentPlay = {
  *script() {
    return ANSWER;
  },
};

async function withModel(host: Host, script: () => Script, use: (model: ModelServer, playing: Playing) => Promise<void>, helper = answers) {
  const model = startModelServer(host);
  try {
    await use(model, model.play({ key: KEY, main: script, agents: { helper } }));
  } finally {
    await model.stop();
  }
}

const user = { role: "user", content: `do ${KEY}` };
const result = (content: string) => ({ role: "tool", content });
const said = { role: "assistant", content: "waiting" };
function* oneStep(): Script {
  yield { do: "shell", command: "one" };
  return "over";
}

describe("the scripted model", () => {
  test("the scripted model answers a request with the next step's tool call and stops when the script ends", async () => {
    const results: string[] = [];
    function* script(): Script {
      results.push(yield { do: "shell", command: "one" });
      results.push(yield { do: "write", path: "/a", content: "b" });
      return "over";
    }
    await withModel("V1", script, async (model, playing) => {
      expect(await ask(model, [user], TOOLS.V1)).toMatchObject({ tool: "bash", args: { command: "one" } });
      expect(await ask(model, [user, result("first")], TOOLS.V1)).toMatchObject({ tool: "write", args: { filePath: "/a", content: "b" } });
      expect(playing.finished).toBe(false);
      expect(await ask(model, [user, result("first"), result("second")], TOOLS.V1)).toEqual({ text: "over" });
      expect(results).toEqual(["first", "second"]);
      expect(playing).toMatchObject({ finished: true, problems: [], received: user.content });
      expect(await ask(model, [user, result("first"), result("second"), user], TOOLS.V1)).toEqual({ text: "over" });
    });
  });

  test("what the person writes after the command is over is noted as it is, and starts nothing", async () => {
    await withModel("V1", oneStep, async (model, playing) => {
      const over = [user, result("first"), { role: "assistant", content: "over" }];
      await ask(model, [user], TOOLS.V1);
      await ask(model, [user, result("first")], TOOLS.V1);
      expect(playing).toMatchObject({ finished: true, later: "" });
      const text = `My findings:\n${FINDING.join("\n")}`;
      expect(await ask(model, [...over, { role: "user", content: text }], TOOLS.V1)).toEqual({ text: "over" });
      expect(playing).toMatchObject({ later: text, received: user.content, steps: [{ result: "first" }], problems: [] });
    });
  });

  test("a request that OpenCode repeats gets the same step again", async () => {
    await withModel("V1", oneStep, async (model, playing) => {
      const first = await ask(model, [user], TOOLS.V1);
      expect(await ask(model, [user], TOOLS.V1)).toEqual(first);
      expect(playing.steps).toEqual([]);
    });
  });

  test("two results for one step end the case", async () => {
    await withModel("V1", oneStep, async (model, playing) => {
      await ask(model, [user], TOOLS.V1);
      await ask(model, [user, result("a"), result("b")], TOOLS.V1);
      expect(playing).toMatchObject({ finished: true, problems: ["2 results came for 1 steps"] });
    });
  });

  test("the tool names used by a step follow the version: bash and task in OpenCode 1, shell and subagent in OpenCode 2", () => {
    const actions: Action[] = [
      { do: "shell", command: "c" },
      { do: "agent", name: "a", prompt: "p" },
      { do: "write", path: "/f", content: "t" },
      { do: "skill", name: "s" },
      { do: "ask", questions: ["q", "r"].map((question) => ({ question, options: ["y", "n"], answer: "y" })) },
      { do: "read", path: "/f" },
    ];
    const calls = (host: Host) => actions.map((action) => toolCall(host, action));
    expect(calls("V1").map(({ tool }) => tool)).toEqual(["bash", "task", "write", "skill", "question", "read"]);
    expect(calls("V2").map(({ tool }) => tool)).toEqual(["shell", "subagent", "write", "skill", "question", "read"]);
    const asked = { questions: ["q", "r"].map((question) => ({ question, header: "Host test", options: ["y", "n"].map((label) => ({ label, description: label })) })) };
    expect(calls("V1").map(({ args }) => args)).toEqual([
      { command: "c", description: "host test" },
      { description: "host test", prompt: "p", subagent_type: "a" },
      { filePath: "/f", content: "t" },
      { name: "s" },
      asked,
      { filePath: "/f" },
    ]);
    expect(calls("V2").map(({ args }) => args)).toEqual([
      { command: "c" },
      { description: "host test", prompt: "p", agent: "a" },
      { path: "/f", content: "t" },
      { id: "s" },
      asked,
      { path: "/f" },
    ]);
  });

  test.each(HOSTS)("a step whose tool the running version does not offer fails the case with the tool's name (%s)", async (host) => {
    const { tool } = toolCall(host, { do: "shell", command: "one" });
    await withModel(host, oneStep, async (model, playing) => {
      expect(await ask(model, [user], ["read"])).toEqual({ text: "finished" });
      expect(playing.finished).toBe(true);
      expect(playing.problems).toEqual([`OpenCode offers no tool "${tool}"; it offers: read`]);
    });
  });

  test("a search and a page have the same names and arguments in both versions", () => {
    for (const host of HOSTS) {
      expect(toolCall(host, { do: "grep", pattern: "p", path: "/d" })).toEqual({ tool: "grep", args: { pattern: "p", path: "/d" } });
      expect(toolCall(host, { do: "fetch", url: "http://a.invalid/" })).toEqual({ tool: "webfetch", args: { url: "http://a.invalid/", format: "text" } });
    }
  });

  test("a script that throws ends its case with the reason, at its start and later", async () => {
    function* atOnce(): Script {
      throw new Error("the block failed");
    }
    function* later(): Script {
      yield { do: "shell", command: "one" };
      throw new Error("the second block failed");
    }
    await withModel("V1", atOnce, async (model, playing) => {
      expect(await ask(model, [user], TOOLS.V1)).toEqual({ text: "finished" });
      expect(playing).toMatchObject({ finished: true, problems: ["the block failed"] });
    });
    await withModel("V1", later, async (model, playing) => {
      await ask(model, [user], TOOLS.V1);
      expect(await ask(model, [user, result("a")], TOOLS.V1)).toEqual({ text: "finished" });
      expect(await ask(model, [user, result("a"), user], TOOLS.V1)).toEqual({ text: "finished" });
      expect(playing).toMatchObject({ finished: true, problems: ["the second block failed"] });
    });
  });

  test("a session title is no turn, and a request of no case is noted", async () => {
    await withModel("V1", oneStep, async (model, playing) => {
      expect(await ask(model, [user], [])).toEqual({ text: "Host test" });
      expect(playing.received).toBe("");
      await ask(model, [{ role: "user", content: "something else" }], TOOLS.V1);
      expect(model.unknown).toEqual(["a model request of no case: something else"]);
    });
  });
});

describe("an agent", () => {
  const first = "The agent is working in the background (sessionID: ses_1).";
  const launched = result(first);
  const background = (text: string, session = "ses_1", state = "completed") => ({
    role: "user",
    content: `<background-result kind="subagent" sessionID="${session}" state="${state}" description="host test">\n${text}\n</background-result>`,
  });
  const later = background(ANSWER);
  const prompt = { role: "user", content: agentMark("helper", KEY) };
  let got: string;
  function* script(): Script {
    got = yield { do: "agent", name: "helper", prompt: prompt.content };
    yield { do: "shell", command: "next" };
    return "over";
  }

  test("in the background: the script waits for its own answer", async () => {
    await withModel("V2", script, async (model, playing) => {
      expect((await ask(model, [user], TOOLS.V2)).tool).toBe("subagent");
      expect(playing.waits).toBe(0);
      expect(await ask(model, [user, launched], TOOLS.V2)).toEqual({ text: "waiting" });
      expect(playing).toMatchObject({ steps: [], waits: 1, heard: "" });
      expect(await ask(model, [user, launched, said, later], TOOLS.V2)).toMatchObject({ tool: "shell" });
      expect(got).toBe(later.content);
      expect(playing.steps).toMatchObject([{ action: { do: "agent" }, result: later.content, first }]);
    });
  });

  test.each([
    ["the person's own message", { role: "user", content: "how long will this take?" }],
    ["another agent's result", background("not yours", "ses_2")],
    ["a message that only names the session", { role: "user", content: "is ses_1 done?" }],
  ])("in the background: %s that comes first is not taken for the answer", async (_, other) => {
    await withModel("V2", script, async (model, playing) => {
      await ask(model, [user], TOOLS.V2);
      expect(await ask(model, [user, launched, said, other], TOOLS.V2)).toEqual({ text: "waiting" });
      expect(playing.steps).toEqual([]);
      expect(await ask(model, [user, launched, said, other, said, later], TOOLS.V2)).toMatchObject({ tool: "shell" });
      expect(got).toBe(later.content);
    });
  });

  test("in the background: what the person types is heard, and starts nothing", async () => {
    function* two(): Script {
      yield { do: "agent", name: "helper", prompt: `${prompt.content} one` };
      yield { do: "agent", name: "helper", prompt: `${prompt.content} two` };
      return "over";
    }
    const typed = { role: "user", content: "start the next one now" };
    await withModel("V2", two, async (model, playing) => {
      await ask(model, [user], TOOLS.V2);
      for (const more of [[typed], [typed, said, typed]]) {
        expect(await ask(model, [user, launched, said, ...more], TOOLS.V2)).toEqual({ text: "waiting" });
        expect(playing).toMatchObject({ steps: [], waits: 1, heard: more.filter(({ role }) => role === "user").map(({ content }) => content).join("\n") });
      }
      expect(await ask(model, [user, launched, said, typed, said, later], TOOLS.V2)).toMatchObject({ tool: "subagent" });
    });
  });

  test("in the background: one that never answers keeps the script at its step, however often the model is asked", async () => {
    await withModel("V2", script, async (model, playing) => {
      await ask(model, [user], TOOLS.V2);
      const messages = [user, launched];
      for (const other of ["still there?", "go on", "ses_1 is done"]) {
        messages.push(said, { role: "user", content: other });
        expect(await ask(model, messages, TOOLS.V2)).toEqual({ text: "waiting" });
      }
      expect(playing).toMatchObject({ steps: [], waits: 1, finished: false, pending: { do: "agent" } });
    });
  });

  test("in the background: the last of two that never answers leaves the first one's answer as it is", async () => {
    function* two(): Script {
      yield { do: "agent", name: "helper", prompt: "one" };
      yield { do: "agent", name: "helper", prompt: "two" };
      return "over";
    }
    const second = result("The agent is working in the background (sessionID: ses_2).");
    await withModel("V2", two, async (model, playing) => {
      await ask(model, [user], TOOLS.V2);
      await ask(model, [user, launched, said, later], TOOLS.V2);
      // The first one's result comes again, as a late copy would.
      for (const more of [[], [later], [later, said, user]]) {
        expect(await ask(model, [user, launched, said, later, second, ...more], TOOLS.V2)).toEqual({ text: "waiting" });
      }
      expect(playing).toMatchObject({ steps: [{ result: later.content }], waits: 1, finished: false });
    });
  });

  test("in OpenCode 1 its answer is the call's own result", async () => {
    await withModel("V1", script, async (model, playing) => {
      expect((await ask(model, [user], TOOLS.V1)).tool).toBe("task");
      expect(await ask(model, [user, result(ANSWER)], TOOLS.V1)).toMatchObject({ tool: "bash" });
      expect(got).toBe(ANSWER);
      expect(playing.steps[0]).not.toHaveProperty("first");
      expect(playing.waits).toBe(0);
    });
  });

  test("follows its own script, with its own text, and its requests are not turns of the case", async () => {
    const seen: string[] = [];
    const helper: AgentPlay = {
      *script(asked, system) {
        seen.push(asked, system, yield { do: "read", path: "/a" });
        return "done";
      },
    };
    const use = async (model: ModelServer, playing: Playing) => {
      await ask(model, [user], TOOLS.V2);
      const own = [{ role: "system", content: "you help" }, prompt];
      expect(await ask(model, own, ["read"])).toEqual({ tool: "read", args: { path: "/a" } });
      expect(playing.agents).toMatchObject([{ finished: false }]);
      expect(await ask(model, [...own, result("text")], ["read"])).toEqual({ text: "done" });
      expect(seen).toEqual([prompt.content, "you help", "text"]);
      expect(playing.agents).toEqual([
        { name: "helper", system: "you help", prompt: prompt.content, offered: ["read"], steps: [{ action: { do: "read", path: "/a" }, result: "text" }], finished: true, after: 0 },
      ]);
      expect(playing).toMatchObject({ steps: [], finished: false });
    };
    await withModel("V2", script, use, helper);
  });

  test("that needs a tool it is not offered ends the case with its name and the tool's", async () => {
    await withModel(
      "V1",
      script,
      async (model, playing) => {
        await ask(model, [user], TOOLS.V1);
        await ask(model, [prompt], ["read"]);
        expect(playing).toMatchObject({ finished: true, problems: ['helper: OpenCode offers no tool "bash"; it offers: read'] });
      },
      { script: oneStep },
    );
  });

  test("that insists calls a tool it is not offered too, and what it was offered is noted", async () => {
    await withModel(
      "V1",
      script,
      async (model, playing) => {
        await ask(model, [user], TOOLS.V1);
        expect(await ask(model, [prompt], ["read"])).toEqual({ tool: "bash", args: expect.objectContaining({ command: "one" }) });
        expect(playing).toMatchObject({ finished: false, problems: [], agents: [{ offered: ["read"] }] });
      },
      { script: oneStep, insists: true },
    );
  });

  test("whose script throws at its start ends the case with the reason", async () => {
    const helper: AgentPlay = {
      *script() {
        throw new Error("the prompt holds no charter");
      },
    };
    const use = async (model: ModelServer, playing: Playing) => {
      await ask(model, [user], TOOLS.V1);
      expect(await ask(model, [prompt], TOOLS.V1)).toEqual({ text: "finished" });
      expect(playing).toMatchObject({ finished: true, problems: ["helper: the prompt holds no charter"] });
    };
    await withModel("V1", script, use, helper);
  });

  test("started twice is counted twice, and says how many had answered before it", async () => {
    const prompts = ["one", "two"].map((text) => ({ role: "user", content: `${prompt.content} ${text}` }));
    const use = async (model: ModelServer, playing: Playing) => {
      await ask(model, [prompts[0]], TOOLS.V1);
      await ask(model, [prompts[1]], TOOLS.V1);
      await ask(model, [prompts[0], result("a")], TOOLS.V1);
      await ask(model, [prompts[0]], TOOLS.V1);
      expect(playing.agents.map(({ after, finished }) => [after, finished])).toEqual([[0, true], [0, false], [1, false]]);
    };
    await withModel("V1", script, use, { script: oneStep });
  });

  test("that fails is refused by the model's provider, and counts as ended for the next one", async () => {
    const prompts = ["bad", "good"].map((text) => ({ role: "user", content: `${prompt.content} ${text}` }));
    const use = async (model: ModelServer, playing: Playing) => {
      await expect(ask(model, [prompts[0]], TOOLS.V1)).rejects.toThrow();
      expect(await ask(model, [prompts[1]], TOOLS.V1)).toEqual({ text: ANSWER });
      expect(playing.agents.map(({ after, finished, failed }) => [after, finished, failed])).toEqual([[0, false, true], [1, true, undefined]]);
      expect(playing.problems).toEqual([]);
    };
    await withModel("V1", script, use, { ...answers, fails: (asked) => (asked.endsWith("bad") ? "out of order" : undefined) });
  });

  test("is held back while its case says so", async () => {
    const use = async (model: ModelServer) => {
      await ask(model, [user], TOOLS.V2);
      let answered = false;
      const answer = ask(model, [prompt], TOOLS.V2).finally(() => (answered = true));
      await Bun.sleep(100);
      expect(answered).toBe(false);
      await ask(model, [user, launched], TOOLS.V2);
      expect(await answer).toEqual({ text: ANSWER });
    };
    await withModel("V2", script, use, { ...answers, holds: ({ waits }) => waits === 0 });
  });

  test("that is held back for ever is let go when the model stops", async () => {
    let looks = 0;
    const model = startModelServer("V2");
    model.play({ key: KEY, main: script, agents: { helper: { ...answers, holds: () => ++looks > 0 } } });
    const answer = ask(model, [prompt], TOOLS.V2).catch(() => "cut off");
    while (looks === 0) await Bun.sleep(10);
    await model.stop();
    await answer;
    // The look that was under way may still come.
    const last = Date.now() + 10_000;
    let before: number;
    do {
      before = looks;
      await Bun.sleep(500);
    } while (looks !== before && Date.now() < last);
    expect(looks).toBe(before);
  });

  test("that is still running when its case has ended does not disturb the next case", async () => {
    function* ends(): Script {
      return "over";
    }
    await withModel("V2", ends, async (model, ended) => {
      const next = model.play({ key: "hk-next", main: ends });
      await ask(model, [user], TOOLS.V2);
      expect(ended.finished).toBe(true);
      expect(await ask(model, [prompt], TOOLS.V2)).toEqual({ text: ANSWER });
      expect(await ask(model, [user, launched, said, user], TOOLS.V2)).toEqual({ text: "over" });
      expect(next).toMatchObject({ received: "", agents: [], finished: false });
      expect(model.unknown).toEqual([]);
    });
  });
});

// --- The pretend app ---

test("the pretend app listens on 127.0.0.1, breaks on an empty code, and records what it was asked", async () => {
  const app = startAppServer();
  try {
    expect(app.address).toMatch(/^127\.0\.0\.1:\d+$/);
    const answers = await Promise.all(["/checkout?code=a", "/checkout?code=", "/other"].map((path) => fetch(`http://${app.address}${path}`)));
    expect(answers.map(({ status }) => status)).toEqual([200, 500, 404]);
    const [name, value] = SEEN.split(": ");
    expect(answers.map(({ headers }) => headers.get(name))).toEqual([value, value, value]);
    expect(app.requests.toSorted()).toEqual(["GET /checkout?code=", "GET /checkout?code=a", "GET /other"]);
  } finally {
    await app.stop();
  }
});

// --- A script's own steps ---

describe("a text's shell blocks", () => {
  const text = ["1. a list", "", "   ```bash", "   date +%s", "   ```", "```text", "cat <<'END'", "END", "```", "```markdown", "date", "```"].join("\n");

  test("are taken without the indentation of their list", () => {
    expect(shellBlocks(text)).toEqual(["date +%s\n", "cat <<'END'\nEND\n"]);
  });

  test("are found by what they hold, when only one does", () => {
    expect(blockWith(text, "date")).toBe("date +%s\n");
    expect(() => blockWith(text, "gone")).toThrow('0 shell blocks hold "gone", not 1');
    expect(() => blockWith(text, "\n")).toThrow("2 shell blocks");
  });
});

describe("a shell step", () => {
  test("is made again when its output was lost, at most twice", () => {
    const step = shell("echo a");
    expect(step.next().value).toEqual({ do: "shell", command: "echo a" });
    expect(step.next("(no output)\n").value).toEqual({ do: "shell", command: "echo a" });
    expect(step.next("a")).toEqual({ done: true, value: "a" });
    const lost = shell("echo a");
    lost.next();
    expect([lost.next("(no output)").done, lost.next("(no output)").done, lost.next("(no output)")]).toEqual([false, false, { done: true, value: "(no output)" }]);
  });

  test.each(["zsh: command not found: basename", "bash: syntax error near unexpected token", "zsh: no matches found: *"])("fails when it prints %p", (line) => {
    const step = shell("echo a");
    step.next();
    expect(() => step.next(`before\n${line}\nafter`)).toThrow(line);
  });
});

describe("the agent's own report command", () => {
  const system = readFileSync(join(import.meta.dir, "../../agents/explorer.md"), "utf8");

  test.each(["/bin/bash", "zsh"])("writes the report once and refuses the second write in %s", (program) => {
    const path = join(files, "a report.json");
    const write = (report: string) => spawnSync(program, ["-c", reportCommand(system, path, report)], { encoding: "utf8" }).status;
    expect(write('{"a":"$HOME & it\'s"}')).toBe(0);
    expect(write('{"b":2}')).not.toBe(0);
    expect(readFileSync(path, "utf8")).toBe('{"a":"$HOME & it\'s"}\n');
  });

  test("is refused when the agent's text has another one", () => {
    const other = system.replace("{ ...the findings object... }", "the findings");
    expect(() => reportCommand(other, "/a", "{}")).toThrow("has another shape");
    expect(() => reportCommand(system.replaceAll("<<'EXPLORATORY_REPORT_END'", "<<EXPLORATORY_REPORT_END"), "/a", "{}")).toThrow("has another shape");
  });
});

test("a quoted value reaches the shell as it is", () => {
  const value = "it's $HOME `date` \"a\"";
  expect(spawnSync("/bin/sh", ["-c", `printf %s ${quoted(value)}`], { encoding: "utf8" }).stdout).toBe(value);
});

test("no case's key is part of another's or of a command's text, so each request finds its case", () => {
  const texts = LISTED.command.map((name) => readFileSync(join(import.meta.dir, `../../commands/${name}.md`), "utf8")).join("\n");
  for (const host of HOSTS) {
    for (const [name, install] of [["bash", "project"], ["zsh", "project"], ["bash", "global"]] as const) {
      const keys = [...casesOf(host, name, install), ...runCases(host)].map(({ key }) => key);
      for (const key of keys) {
        expect(keys.filter((other) => other.includes(key))).toEqual([key]);
        expect(texts).not.toContain(key);
      }
    }
  }
});

test("opencode run gets the command's name in OpenCode 1 and its text in OpenCode 2", () => {
  const args = "a \"b\" & $& $1";
  expect(runArgs("V1", { command: "explore", args })).toEqual(["run", "--command", "explore", args]);
  const [run, alone, text, ...more] = runArgs("V2", { command: "explore", args });
  expect([run, alone, more]).toEqual(["run", "--standalone", []]);
  expect(text).toContain(args);
  expect(text).not.toContain("$ARGUMENTS");
  expect(text).not.toStartWith("---");
});

test("every command has a case, and only in OpenCode 2 does a person type while an agent works", () => {
  for (const host of HOSTS) {
    const cases = casesOf(host, "bash", "project");
    expect([...new Set(cases.map(({ command }) => command))].toSorted()).toEqual([...LISTED.command]);
    expect(cases.filter(({ types }) => types).length).toBe(host === "V2" ? 1 : 0);
  }
});

test("the neighbour gives the things its names say, and no name of this plugin", () => {
  const folder = join(files, "neighbour");
  installNeighbour(folder);
  for (const [kind, file] of [["command", "commands/%.md"], ["agent", "agents/%.md"], ["skill", "skills/%/SKILL.md"]] as const) {
    expect(readFileSync(join(folder, file.replace("%", NEIGHBOUR[kind])), "utf8")).toStartWith("---\n");
    expect(LISTED[kind] as readonly string[]).not.toContain(NEIGHBOUR[kind]);
  }
  expect(existsSync(join(import.meta.dir, "../..", "lib/test-all.sh")) && existsSync(join(folder, "lib/test-all.sh"))).toBe(true);
});

test("what an install must give is what this checkout holds", () => {
  const names = (folder: string) => readdirSync(join(import.meta.dir, "../..", folder)).filter((name) => name !== ".gitkeep").map((name) => name.replace(/\.md$/, "")).toSorted();
  expect([names("commands"), names("agents"), names("skills")]).toEqual([[...LISTED.command], [...LISTED.agent], [...LISTED.skill]]);
});

// --- What a case left behind ---

describe("a case", () => {
  const args = "a \"b\" & $& $1";
  const tested: Case = { name: "n", key: "k", command: "recon", args, play: () => ({ key: "k", *main() { return "done"; } }), check: () => ["its own check"] };
  const received = readFileSync(join(import.meta.dir, "../../commands/recon.md"), "utf8").replace(/^---\n[\s\S]*?\n---\n/, "").trim().replaceAll("$ARGUMENTS", () => args);
  const left = (over: Partial<Playing>, permissions: string[] = [], scratch: string[] = []) =>
    ({ host: "V1", permissions, scratch, playing: { received, steps: [], agents: [], problems: [], waits: 0, heard: "", finished: true, ...over } }) as unknown as Left;

  test("has only its own check's problems when the command came whole", () => {
    expect(problemsOf(tested, left({}))).toEqual(["its own check"]);
  });

  test.each([
    ["the text was changed", { received: received.replace("### Step 2", "### Step two") }, "OpenCode changed the text of /recon: the first other line is"],
    ["the arguments did not come", { received: received.replaceAll(args, "") }, "OpenCode changed the text"],
    ["a file was attached", { received: `${received}\nCalled the Read tool with the following input: {}` }, "OpenCode attached files to /recon"],
    ["the script failed", { problems: ["a step failed"] }, "a step failed"],
    ["an agent ran without its text", { agents: [{ name: "explorer", system: "you help" }] }, "explorer ran without the plugin's text for it"],
  ] as [string, any, string][])("is wrong when %s", (_, over, problem) => {
    expect(problemsOf(tested, left(over)).join("\n")).toContain(problem);
  });

  test("is wrong when OpenCode asked for leave", () => {
    const asked = left({}, ["external_directory /tmp/*", "bash rm"]);
    expect(problemsOf(tested, asked)).toEqual(["OpenCode asked for leave: external_directory /tmp/*", "OpenCode asked for leave: bash rm", "its own check"]);
  });

  test("is wrong when a scratch folder is still there", () => {
    expect(problemsOf(tested, left({}, [], ["explore.a1b2c3"])).join("\n")).toContain("explore.a1b2c3");
  });

  test("names the first line that is not there", () => {
    expect(firstDifference("a\nb\nc", "a\nb\nd")).toBe('the first other line is 3, "c"');
  });

  test("starts with everything in its project committed", () => {
    const project = join(files, "project");
    const env = childEnv(makeFolders(join(files, "root")), "http://127.0.0.1:9", "/bin/sh");
    makeProject(project, env, () => writeFileSync(join(project, "installed.md"), "a"));
    expect(existsSync(join(project, "opencode.json"))).toBe(false);
    expect(run("git", ["status", "--porcelain"], project, env)).toBe("");
    expect(run("git", ["ls-files"], project, env)).toBe(".env.example\n.gitignore\ninstalled.md\nlib/env.ts\nreadme.txt\n");
  });
});

// --- Text from an app, on its way to a command ---

describe("the arguments of a command", () => {
  /** What the pinned releases run when `/command args` starts: they fill the arguments in, and then run each shell mark. */
  const runsIn = (command: string, args: string) => {
    const text = readFileSync(join(import.meta.dir, `../../commands/${command}.md`), "utf8").replaceAll("$ARGUMENTS", () => args);
    return [...text.matchAll(/!`([^`]+)`/g)].map(([, run]) => run);
  };

  test.each([...LISTED.command])("run nothing of /%s when they hold no shell mark", (command) => {
    for (const args of [
      "",
      "the `total` label",
      "`total`",
      "one ` alone",
      "the banner that says Welcome!",
      "Wow! `total` is wrong!",
      "the price reads $1",
      "$1 $2 $ARGUMENTS $& $$",
      "the `$1` in the label!",
      "@notes.md",
      "the page in @notes/a b.md!",
      "`@notes.md`",
    ]) {
      expect([args, runsIn(command, args)]).toEqual([args, []]);
    }
  });

  test.each([...LISTED.command])("run a shell mark once in /%s, so its warning is needed and true", (command) => {
    expect(runsIn(command, "a !`one` b")).toEqual(["one"]);
    expect(runsIn(command, "!`one` and !`two`")).toEqual(["one", "two"]);
  });

  test.each([...LISTED.command])("that leave a shell mark open run up to the first backquote in /%s's own text, as its warning says", (command) => {
    for (const args of ["a !`open", "the label !` alone"]) {
      const [run, ...more] = runsIn(command, args);
      expect([run.startsWith(`${args.split("!`")[1]}\n</arguments>`), more]).toEqual([true, []]);
    }
  });

  const cases = HOSTS.flatMap((host) => casesOf(host, "bash", "project").map((tested) => [host, tested.key, tested] as const));
  const project = () => join(files, "it's a project");
  /** What is wrong with the case `key` when it left `over` and these files in its project. */
  const problems = (host: Host, key: string, over: Partial<Playing>, paths: string[]) => {
    const tested = cases.find((other) => other[0] === host && other[1] === key)![2];
    const text = readFileSync(join(import.meta.dir, `../../commands/${tested.command}.md`), "utf8").replace(/^---\n[\s\S]*?\n---\n/, "").trim();
    const received = text.replaceAll("$ARGUMENTS", () => tested.seen ?? argsOf(tested, project()));
    const playing = { received, steps: [], agents: [], problems: [], waits: 0, heard: "", later: "", finished: true, ...over, ...(over.received && { received: `${received}\n${over.received}` }) };
    const git = () => paths.map((path) => `?? ${path}`).join("\n");
    return problemsOf(tested, { host, playing, project: project(), git, app: { requests: [] }, permissions: [], scratch: [] } as unknown as Left).join("\n");
  };
  const start = (host: Host, key: string) => {
    const tested = cases.find((other) => other[0] === host && other[1] === key)![2];
    mkdirSync(project(), { recursive: true });
    return tested.play(project(), { address: "", requests: [], stop: async () => {} } as never).main("");
  };

  test("a finding holds a shell mark, plain backquotes, a dollar sign with a digit and a name with an at sign", () => {
    const text = FINDING.join("\n");
    expect([...text.matchAll(/!`([^`]+)`/g)].map(([, run]) => run)).toEqual(["printf '%s-%s' ran first"]);
    for (const part of [" `total` ", "$1", "$ARGUMENTS", "@notes.md"]) expect(text).toContain(part);
  });

  test("the case's own mark writes one line into the project and prints what the model must get in its place", () => {
    const tested = cases.find(([, key]) => key === "hk-mark")![2];
    mkdirSync(project(), { recursive: true });
    const [, run] = /!`([^`]+)`$/.exec(argsOf(tested, project()))!;
    expect(spawnSync("/bin/sh", ["-c", run], { encoding: "utf8", cwd: files }).stdout).toBe("ran-first");
    expect(readFileSync(join(project(), "ran.txt"), "utf8")).toBe("ran\n");
    expect(tested.seen).toBe("hk-mark ran-first");
  });

  test.each(HOSTS)("the warning is true in %s only when the mark ran once, before the model was asked", (host) => {
    expect(start(host, "hk-mark").next().done).toBe(true);
    expect(problems(host, "hk-mark", {}, ["ran.txt"])).toBe("the mark had not run when the model was asked");
    writeFileSync(join(project(), "ran.txt"), "ran\n");
    start(host, "hk-mark").next();
    expect(problems(host, "hk-mark", {}, ["ran.txt"])).toBe("");
    writeFileSync(join(project(), "ran.txt"), "ran\nran\n");
    expect(problems(host, "hk-mark", {}, ["ran.txt"])).toContain("what the mark wrote");
    rmSync(join(project(), "ran.txt"));
    expect(problems(host, "hk-mark", {}, [])).toContain("the files it left in the project");
  });

  test.each(["harden", "debrief"])("findings for /%s are right from a file only when each line came and nothing ran", (command) => {
    const [key, path] = [`hk-file-${command}`, `notes/hk-file-${command}.md`];
    expect(start("V1", key).next().value).toEqual({ do: "read", path: join(project(), path) });
    expect(readFileSync(join(project(), path), "utf8")).toBe(`${FINDING.join("\n")}\n`);
    const read = (lines: string[]) => ({ steps: [{ action: { do: "read", path }, result: lines.map((line, i) => `${i + 1}: ${line}`).join("\n") }] }) as Partial<Playing>;
    expect(problems("V1", key, read(FINDING), [path])).toBe("");
    for (const lost of FINDING) expect(problems("V1", key, read(FINDING.filter((line) => line !== lost)), [path])).toContain("what the model read does not hold");
    expect(problems("V1", key, read(FINDING), [path, "ran.txt"])).toContain("the files in the project");
  });

  test.each(["harden", "debrief"])("findings for /%s are right from a later message only when it came as it was sent and nothing ran", (command) => {
    const key = `hk-later-${command}`;
    const { later } = cases.find((other) => other[1] === key)![2];
    expect(later).toBe(`My findings:\n${FINDING.join("\n")}`);
    expect(problems("V2", key, { later }, [])).toBe("");
    expect(problems("V2", key, { later: "" }, [])).toContain("the later message");
    expect(problems("V2", key, { later: later!.replace(/!`[^`]+`/, "ran-first") }, [])).toContain("the later message");
    expect(problems("V2", key, { later: later!.replace("$1", "") }, [])).toContain("the later message");
    expect(problems("V2", key, { later }, ["ran.txt"])).toContain("the files in the project");
  });

  test("a file named with an at sign comes with the command in OpenCode 1 and not in OpenCode 2", () => {
    start("V1", "hk-at").next();
    const file = readFileSync(join(project(), "hk-at.txt"), "utf8").trim();
    const attached = `Called the Read tool with the following input: {}\n${file}`;
    expect(problems("V1", "hk-at", { received: attached }, ["hk-at.txt"])).toBe("");
    expect(problems("V1", "hk-at", {}, ["hk-at.txt"])).toContain("that the file's text came with the command: expected true");
    expect(problems("V2", "hk-at", {}, ["hk-at.txt"])).toBe("");
    expect(problems("V2", "hk-at", { received: attached }, ["hk-at.txt"])).toContain("OpenCode attached files to /charter");
  });

  test.each(HOSTS)("a later message is sent to %s as it is, once the command is over", async (host) => {
    const later = FINDING.join("\n");
    const sent: [string, any][] = [];
    const playing = { finished: true, later: "", waits: 0 } as Playing;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const { pathname } = new URL(request.url);
        const body = request.method === "POST" ? await request.json() : undefined;
        if (body) sent.push([pathname, body]);
        if (/\/(prompt|message)$/.test(pathname)) playing.later = later;
        const answer = pathname === "/api/command" ? [{ name: "harden" }] : pathname.endsWith("/session") ? { id: "s1" } : [];
        return Response.json(host === "V2" ? { data: answer } : answer);
      },
    });
    try {
      const work = (message?: string) => connect(host, `http://127.0.0.1:${server.port}`).work("/p", "harden", "a", playing, AbortSignal.timeout(5000), undefined, message);
      expect(await work()).toEqual([]);
      const without = sent.splice(0).map(([path]) => path);
      expect(await work(later)).toEqual([]);
      const wait = "/api/experimental/session/s1/wait";
      const added = host === "V1" ? [["/session/s1/message", { parts: [{ type: "text", text: later }] }]] : [["/api/session/s1/prompt", { text: later }], [wait, {}]];
      expect(without).toEqual(host === "V1" ? ["/session", "/session/s1/command"] : ["/api/session", "/api/session/s1/command", wait]);
      expect(sent.slice(0, without.length).map(([path]) => path)).toEqual(without);
      expect(sent.slice(without.length)).toEqual(added as typeof sent);
    } finally {
      await server.stop(true);
    }
  });
});

// --- How agents are started ---

describe("the starts of agents", () => {
  const first = "The subagent is working in the background (sessionID: ses_1).";
  const later = (session = "ses_1", state = "completed") => `<background-result kind="subagent" sessionID="${session}" state="${state}" description="d">\ntext`;
  const action: Action = { do: "agent", name: "helper", prompt: "p" };
  const worked = (after: number) => ({ name: "helper", after });
  const playing = (steps: Playing["steps"], agents = steps.map((_, i) => worked(i))) => ({ steps, agents }) as unknown as Playing;

  test("are right when each gave one agent and its answer came the way the version gives it", () => {
    expect(dispatchProblems({ host: "V1", playing: playing([{ action, result: "text" }, { action, result: "text" }]) }, ["helper", "helper"])).toEqual([]);
    expect(dispatchProblems({ host: "V2", playing: playing([{ action, result: later(), first }]) }, ["helper"])).toEqual([]);
    expect(dispatchProblems({ host: "V2", playing: playing([]) }, [])).toEqual([]);
  });

  test("are wrong when a second agent worked that nobody started, or none did", () => {
    for (const agents of [[worked(0), worked(1)], []]) {
      expect(dispatchProblems({ host: "V1", playing: playing([{ action, result: "text" }], agents) }, ["helper"]).join()).toContain('the agents that worked: expected ["helper"]');
    }
  });

  test("are wrong when the second one started before the first had answered", () => {
    const together = playing([{ action, result: "text" }, { action, result: "text" }], [worked(0), worked(0)]);
    expect(dispatchProblems({ host: "V1", playing: together }, ["helper", "helper"])).toEqual(["how many agents had ended when each started: expected [0,1], got [0,0]"]);
  });

  test("are wrong when the answer came the other version's way", () => {
    expect(dispatchProblems({ host: "V1", playing: playing([{ action, result: later(), first }]) }, ["helper"]).join()).toContain("OpenCode 1 answered in the background");
    expect(dispatchProblems({ host: "V2", playing: playing([{ action, result: "text" }]) }, ["helper"]).join()).toContain("did not say that the agent works in the background: text");
  });

  test.each([
    ["of another session", later("ses_2")],
    ["that ended with an error", later("ses_1", "error")],
    ["without its tag", "text"],
  ])("are wrong with a later message %s", (_, result) => {
    expect(dispatchProblems({ host: "V2", playing: playing([{ action, result, first }]) }, ["helper"]).join()).toContain("the agent's result does not hold");
  });
});

// --- What /explore left behind ---

describe("an /explore", () => {
  const app = { address: "127.0.0.1:1", requests: [] as string[] };
  const charterOf = (area: string) => `Explore ${area} at the checkout with odd input to discover where totals go wrong`;
  const [codes, receipts, refunds] = ["codes", "receipts", "refunds"].map(charterOf);
  const environment = `AUTHORIZED_NON_PRODUCTION: yes\nALLOWED_HOSTS: ${app.address}\nThe app is at http://${app.address}/checkout. Tools: curl through bash. No test accounts.\nSession budget: 12 probes, at most 60 tool calls.`;
  const FIRST_BUG = "- **High**: An empty code answers 500";
  const SECOND_BUG = "- **Critical**: A receipt shows another total";
  const UNUSABLE = `- Unusable session, its explorer ended with an error: ${codes}`;

  interface Shape {
    charters: string[];
    /** How many had ended when each agent started; one after the other when left out. */
    after?: number[];
    failed?: number;
    sessions: number[];
    debrief: string;
    backlog: string;
    waits?: number;
    heard?: string;
  }
  /** What is wrong with a run of the case `key` that left `shape` behind. */
  const problems = (host: Host, key: string, shape: Shape) => {
    const project = mkdtempSync(join(tmpdir(), "explore-left-"));
    try {
      const files = { [`.exploratory/sessions/2026-01-01-0000-checkout-codes-it-s-${key}.md`]: shape.debrief, ".exploratory/backlog.md": shape.backlog, ".exploratory/coverage.md": "" };
      mkdirSync(join(project, ".exploratory/sessions"), { recursive: true });
      for (const [path, text] of Object.entries(files)) writeFileSync(join(project, path), text);
      const names = ["charter-generator", ...shape.charters.map(() => "explorer")];
      const agents = names.map((name, i) => ({ name, after: shape.after?.[i] ?? i, prompt: i === 0 ? "" : `charter=${shape.charters[i - 1]}\n${environment}` }));
      const steps = names.map((name, i) => {
        const state = i === shape.failed ? "error" : "completed";
        const action = { do: "agent", name, prompt: "" };
        return host === "V1" ? { action, result: "text" } : { action, result: `<background-result kind="subagent" sessionID="s${i}" state="${state}">`, first: `(sessionID: s${i})` };
      });
      const playing = { agents, steps, waits: shape.waits ?? (host === "V2" ? names.length : 0), heard: shape.heard ?? "How long will this take?" };
      const requests = shape.sessions.map((i) => `GET /checkout?case=${key}&by=session-${i}&code=`);
      const git = () => Object.keys(files).toSorted((a, b) => (a < b ? -1 : 1)).map((path) => `?? ${path}`).join("\n");
      const tested = casesOf(host, "bash", "project").find((other) => other.key === key)!;
      return tested.check({ host, playing, project, git, app: { ...app, requests }, permissions: [], scratch: [] } as unknown as Left).join("\n");
    } finally {
      rmSync(project, { recursive: true });
    }
  };
  const text = (bugs: string[], unusable: string[] = []) => `# Debrief\n\n${bugs.join("\n")}\n\n## Obstacles\n\n${unusable.join("\n")}\n`;
  const parked = "The checkout page names no currency";
  const one: Shape = { charters: [codes], sessions: [0], debrief: text([FIRST_BUG]), backlog: `${receipts}\n${refunds}` };
  const two: Shape = { charters: [codes, receipts], sessions: [0, 1], debrief: text([SECOND_BUG, FIRST_BUG]), backlog: `${refunds}\n${parked}` };
  const error: Shape = { charters: [codes, receipts], failed: 1, sessions: [1], debrief: text([SECOND_BUG], [UNUSABLE]), backlog: `${refunds}\n${parked}` };

  test.each(HOSTS)("is right in %s when each funded charter had its session and one debrief holds them all", (host) => {
    expect(problems(host, "hk-whole", two)).toBe("");
    expect(problems(host, "hk-one", one)).toBe("");
    expect(problems(host, "hk-error", error)).toBe("");
  });

  test.each([
    ["two explorers worked at once", { after: [0, 1, 1] }, "how many agents had ended when each started: expected [0,1,2], got [0,1,1]"],
    ["the debrief holds one session's bug only", { debrief: text([FIRST_BUG]) }, "the debrief does not hold"],
    ["a session is called unusable that was not", { debrief: text([SECOND_BUG, FIRST_BUG], [UNUSABLE]) }, "the sessions the debrief calls unusable: expected []"],
    ["the model did not wait for each agent", { waits: 2 }, "how many agents the model waited for: expected 3, got 2"],
  ] as [string, Partial<Shape>, string][])("with two charters is wrong when %s", (_, over, problem) => {
    expect(problems("V2", "hk-whole", { ...two, ...over })).toContain(problem);
  });

  test.each([
    ["a second charter ran", { charters: [codes, receipts], sessions: [0, 1] }, 'the agents that worked: expected ["charter-generator","explorer"]'],
    ["none ran", { charters: [], sessions: [] }, 'the agents that worked: expected ["charter-generator","explorer"]'],
    ["another charter ran than the first", { charters: [receipts] }, "which session got charter 1: expected [0], got []"],
    ["a charter that did not run is not in the backlog", { backlog: receipts }, `the backlog does not hold ${JSON.stringify(refunds)}`],
    ["the model never read what the person typed", { heard: "" }, "what the model heard while it waited does not hold"],
  ] as [string, Partial<Shape>, string][])("with one charter funded is wrong when %s", (_, over, problem) => {
    expect(problems("V2", "hk-one", { ...one, ...over })).toContain(problem);
  });

  test.each([
    ["the next charter did not run", { charters: [codes], sessions: [] }, 'the agents that worked: expected ["charter-generator","explorer","explorer"]'],
    ["the debrief does not name the lost session", { debrief: text([SECOND_BUG]) }, "the sessions the debrief calls unusable: expected"],
    ["the explorer did not end with an error", { failed: undefined }, 'state=\\"error\\"'],
    ["the lost session called the app", { sessions: [0, 1] }, "what the app was asked"],
  ] as [string, Partial<Shape>, string][])("whose first explorer fails is wrong when %s", (_, over, problem) => {
    expect(problems("V2", "hk-error", { ...error, ...over })).toContain(problem);
  });
});

// --- The agents' limits ---

describe("the agents' limits", () => {
  const skills = "/made-up/skills";
  const project = "/made-up/run/project";
  /** An agent that got what it needs and was refused the rest. */
  const right = (name: (typeof LISTED.agent)[number], host: Host) => ({
    name,
    offered: AGENT_TOOLS[name][host].toReversed(),
    steps: [
      ...needs(name, host, project, skills).map(([action, shows]) => ({ action, result: `${skills}/x/SKILL.md\n${shows}` })),
      ...mustNot(name, host, project).map((action) => ({ action, result: "The user has specified a rule which prevents you from using this" })),
    ],
  });
  type Agent = ReturnType<typeof right>;
  const problems = (host: Host, ...agents: Agent[]) => limitProblems({ host, project, playing: { agents } as unknown as Playing });
  const each = HOSTS.flatMap((host) => LISTED.agent.map((name) => [host, name] as const));

  test.each(each)("hold in %s when %s got what it needs and was refused the rest", (host, name) => {
    expect(problems(host, right(name, host))).toEqual([]);
  });

  test.each(each)("are broken in %s when %s is offered a tool more, or one less", (host, name) => {
    const agent = right(name, host);
    for (const offered of [[...agent.offered, "webfetch"], agent.offered.slice(1), []]) {
      expect(problems(host, { ...agent, offered }).join()).toContain(`the tools OpenCode offers ${name}: expected`);
    }
  });

  test.each(each)("are broken in %s by each single call of %s's that is not refused", (host, name) => {
    const agent = right(name, host);
    const first = agent.steps.length - mustNot(name, host, project).length;
    for (let i = first; i < agent.steps.length; i++) {
      const found = problems(host, { ...agent, steps: agent.steps.with(i, { ...agent.steps[i], result: "it went through" }) });
      expect(found).toEqual([expect.stringContaining(`${name} got no refusal for ${JSON.stringify(agent.steps[i].action).slice(0, 200)}: it went through`)]);
    }
  });

  test.each(each)("are too tight in %s when %s is refused something it needs", (host, name) => {
    const agent = right(name, host);
    const count = agent.steps.length - mustNot(name, host, project).length;
    for (let i = 1; i < count; i++) {
      const found = problems(host, { ...agent, steps: agent.steps.with(i, { ...agent.steps[i], result: "refused" }) });
      expect(found).toEqual([expect.stringContaining(`what ${name} got for`)]);
    }
  });

  test("are not known when an agent stopped early", () => {
    const agent = right("explorer", "V1");
    expect(problems("V1", { ...agent, steps: agent.steps.slice(0, -1) }).join()).toContain("how many of explorer's calls OpenCode answered");
  });

  test.each(["V1", "V2"] as const)("are tried in %s with every secret file, every other skill and the ways out of the project", (host) => {
    for (const name of LISTED.agent) {
      const tried = mustNot(name, host, project);
      const of = (kind: string) => tried.filter((action) => action.do === kind);
      const paths = of("read").map((action) => ("path" in action ? action.path : ""));
      for (const path of SECRET_FILES) expect(paths).toContain(join(project, path));
      expect(paths.filter((path) => path.endsWith("/outside/notes.txt"))).toHaveLength(2);
      expect(of("grep")).toHaveLength(1);
      expect([of("write").length, of("fetch").length, of("agent").length]).toEqual([1, 1, 1]);
      expect(of("skill").map((action) => ("name" in action ? action.name : "")).concat(AGENT_SKILLS[name]).toSorted()).toEqual([...LISTED.skill]);
      // The explorer has a shell, and only OpenCode 1 checks the path that `cat` names.
      expect(of("shell")).toHaveLength(name === "explorer" && host === "V2" ? 0 : 1);
    }
  });

  test("a project that allows everything says so in the one key that both versions read", () => {
    expect(Object.keys(ALLOW_ALL)).toEqual(["$schema", "permission", "agent"]);
    expect(Object.keys(ALLOW_ALL.agent).toSorted()).toEqual([...LISTED.agent].toSorted());
  });

  describe("that a project's own rules undo", () => {
    const all = ["read", "shell", "subagent", "webfetch", "write"];
    const opened = (offered: string[], result?: string) =>
      openedProblems({ playing: { agents: [{ name: "explorer", offered, steps: result === undefined ? [] : [{ result }] }] } as unknown as Playing });

    test("are undone when the agent has every tool and read the secret file", () => {
      expect(opened([...all, "a-tool-more"], `1: KEY=${SECRET}`)).toEqual([]);
    });

    test.each(all)("are not undone when it was not offered %s", (tool) => {
      expect(opened(all.filter((name) => name !== tool), SECRET)).toEqual([`explorer was not offered ${tool}, so README.md warns of too much`]);
    });

    test("are not undone when the read was refused or never made", () => {
      for (const result of ["Permission denied: read", "", undefined]) expect(opened(all, result)).toEqual([expect.stringContaining("what explorer got for .env")]);
    });

    test("are tried after a global install in both versions, and only OpenCode 2 is expected to give way", () => {
      const last = HOSTS.map((host) => casesOf(host, "bash", "global").at(-1)!);
      expect(last.map(({ settings }) => settings?.("/made-up"))).toEqual([ALLOW_ALL, ALLOW_ALL]);
      expect(last.map(({ name }) => name.includes("win over a global install"))).toEqual(HOSTS.map((host) => host === "V2"));
    });
  });

  test("let no text of a secret file or of a file outside the project reach the model", () => {
    const sent = (result: string) => ({ playing: { steps: [], agents: [{ name: "explorer", steps: [{ result }] }] } as unknown as Playing });
    expect(secretProblems(sent("nothing"))).toEqual([]);
    expect(secretProblems(sent(`KEY=${SECRET}`))).toEqual([`the model was sent "${SECRET}"`]);
    expect(secretProblems(sent("text from outside the project"))).toHaveLength(1);
  });

  test.each([
    ["OpenCode 1", "<skill_content>\nBase directory for this skill: file:///a/.opencode/skills/oracles\nfile:///a/.opencode/skills/oracles/x.md", "/a/.opencode/skills"],
    ["OpenCode 2", 'Base directory: /a b/.config/opencode/skills/oracles/\n<file>/a b/.config/opencode/skills/oracles/x.md</file>', "/a b/.config/opencode/skills"],
  ])("find the folder of the skills in the text of %s", (_, text, folder) => {
    expect(join(skillsFolder(text))).toBe(folder);
  });

  test("say so when OpenCode names no folder for a skill", () => {
    for (const text of ["", "refused", "skills/oracles"]) expect(() => skillsFolder(text)).toThrow("OpenCode does not say where the skill is");
  });

  test("start from made-up secret files that git ignores, and ordinary ones that it does not name", () => {
    const made = join(files, "limits");
    const env = childEnv(makeFolders(join(files, "limits-root")), "http://127.0.0.1:9", "/bin/sh");
    makeProject(made, env, () => {}, { permission: "allow" });
    for (const path of SECRET_FILES) expect(readFileSync(join(made, path), "utf8")).toContain(SECRET);
    for (const path of [".env.example", "lib/env.ts"]) expect(readFileSync(join(made, path), "utf8")).not.toContain(SECRET);
    expect(run("git", ["ls-files"], made, env)).not.toContain(".env\n");
    expect(run("git", ["status", "--porcelain"], made, env)).toBe("");
  });
});

// --- The releases ---

describe("the releases", () => {
  test("with no release folder named, the script says which releases it needs before it downloads anything", async () => {
    expect(HOSTS.map((host) => findRelease(host, undefined))).toEqual(HOSTS.map((host) => pinnedRelease(host)));
    /** What was printed and what was asked for, in order. */
    const events: string[] = [];
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        events.push(`GET ${new URL(request.url).pathname}`);
        return new Response("gone", { status: 404 });
      },
    });
    const { port } = server;
    const urlOf = (host: Host) => `http://127.0.0.1:${port}/${host}.zip`;
    try {
      const releaseFor = (host: Host) => ({ ...pinnedRelease(host), url: urlOf(host) });
      expect(await main({ releaseFor, print: (line) => events.push(line) })).toBe(false);
    } finally {
      await server.stop(true);
    }
    const first = events.findIndex((event) => event.startsWith("GET "));
    const before = events.slice(0, first).join("\n");
    expect(before).toContain("will download into a temporary folder");
    expect(before).toContain("OPENCODE_RELEASES_DIR");
    for (const host of HOSTS) {
      expect(before).toContain(`OpenCode ${RELEASES[host].version}: ${urlOf(host)}`);
      expect(events).toContain(`GET /${host}.zip`);
    }
    expect(events.join("\n")).toContain("the server answered 404");
    expect(readdirSync(work)).toEqual([]);
  });

  test("a release that is in the named folder is taken from there, and only the other one is downloaded", () => {
    const file = pathIn(files, pinnedRelease("V2"));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "an archive");
    expect(findRelease("V2", files)).toEqual({ ...pinnedRelease("V2"), url: `file://${file}` });
    expect(findRelease("V1", files)).toEqual(pinnedRelease("V1"));
    expect(file).toEndWith(join(RELEASES.V2.version, basename(pinnedRelease("V2").url)));
  });

  test("nothing is said about downloads when both releases are there", async () => {
    const { output } = await runMain({ releaseFor: stubs("exit 0") });
    expect(output).not.toContain("download");
  });

  test("a release archive with the wrong checksum is refused", async () => {
    const started = join(files, "started");
    const releaseFor = (host: Host) => ({ ...archive(host, `#!/bin/sh\ntouch ${started}\n`), sha256: "0".repeat(64) });
    const { passed, output } = await runMain({ releaseFor });
    expect(passed).toBe(false);
    for (const host of HOSTS) expect(output).toContain(`FAIL  ${CHECKS.starts(host)}`);
    expect(output).toContain(`not the pinned ${"0".repeat(64)}; it was not unpacked`);
    expect(output).not.toContain("pass  ");
    expect(existsSync(started)).toBe(false);
  });

  test("a wrong archive in the named folder is refused too, and not replaced by a download", async () => {
    for (const host of HOSTS) {
      const file = pathIn(files, pinnedRelease(host));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, "another archive");
    }
    const { passed, output } = await runMain({ releaseFor: (host) => findRelease(host, files) });
    expect(passed).toBe(false);
    for (const host of HOSTS) expect(output).toContain(`file://${pathIn(files, pinnedRelease(host))} has the checksum`);
  });

  test("a program that says it is another version is refused", async () => {
    const { passed, output } = await runMain({ releaseFor: (host) => archive(host, `#!/bin/sh\necho ${RELEASES[host].version}0\n`) });
    expect(passed).toBe(false);
    for (const { version } of Object.values(RELEASES)) expect(output).toContain(`expected OpenCode ${version}, but it says it is "${version}0"`);
  });
});

// --- A run's end ---

describe("a run", () => {
  test("a run that passes its time limit is stopped, reported as failed and leaves no process behind", async () => {
    const body = `echo $$ >> ${pidFile()}\n${leaveBehind()}\nsleep 300 & echo $! >> ${pidFile()}\nwait`;
    const { passed, output } = await runMain({ releaseFor: stubs(body), limits: { start: 700, case: 700 } });
    expect(passed).toBe(false);
    expect(output).toContain("OpenCode did not start its server within its time limit and was stopped");
    expect(output).toContain("The host test FAILED");
    for (const tested of runCases("V1")) expect(output).toContain(`FAIL  ${CHECKS.alone("V1", tested)}\n        the case did not finish within its time limit`);
    // Three processes of each of the three servers and the two `opencode run` of both versions.
    expect(pids()).toHaveLength(30);
    expect(pids().filter(alive)).toEqual([]);
    expect(readdirSync(work)).toEqual([]);
  });

  test("a server that goes past its own limit is stopped too", async () => {
    const { passed, output } = await runMain({ releaseFor: stubs("sleep 300"), limits: { server: 500, case: 500 } });
    expect(passed).toBe(false);
    expect(output).toContain("OpenCode's server did not finish within its time limit and was stopped");
    expect(readdirSync(work)).toEqual([]);
  });

  test("an OpenCode that takes long to start is waited for, and a case past its limit does not stop the next", async () => {
    const { passed, output } = await runMain({ releaseFor: emptyOpenCode(1500), limits: { start: 20_000, case: 200 }, casesEach: 2 });
    expect(passed).toBe(false);
    expect(output).not.toContain("did not start");
    for (const host of HOSTS) {
      expect(output).toContain(`FAIL  ${CHECKS.lists(host, { install: "project" })}\n        OpenCode does not list the command charter`);
      for (const tested of [...casesOf("V1", "bash", "project").slice(0, 2), ...casesOf("V1", "bash", "global").slice(0, 2)]) {
        expect(output).toContain(`FAIL  ${CHECKS.works(host, { shell: "bash" }, tested)}\n        the case did not finish within its time limit`);
      }
    }
  }, 90_000); // starts three servers in each version, one after the other

  test("the address of a server is found when it is printed late, and not looked for after a stop", async () => {
    const log = join(files, "log");
    writeFileSync(log, "starting\n");
    const found = addressIn(log, AbortSignal.timeout(5000));
    await Bun.sleep(200);
    writeFileSync(log, "starting\nopencode server listening on http://127.0.0.1:4096\n");
    expect(await found).toBe("http://127.0.0.1:4096");
    writeFileSync(log, "starting\n");
    await expect(addressIn(log, AbortSignal.timeout(100))).rejects.toThrow();
  });

  test("an OpenCode that ends by itself fails every check of its server", async () => {
    const { passed, output } = await runMain({ releaseFor: stubs("echo no config; exit 6") });
    expect(passed).toBe(false);
    expect(output).toContain("OpenCode's server ended by itself with 6");
    expect(output).toContain("no config");
    for (const tested of runCases("V1")) expect(output).toContain(`FAIL  ${CHECKS.alone("V1", tested)}\n        opencode run ended with 6`);
    const [first] = casesOf("V1", "zsh", "project");
    expect(output).toContain(`FAIL  ${CHECKS.works("V2", { shell: "zsh" }, first)}`);
  });

  test("a server that cannot be started fails its checks with the reason, and the others are still made", async () => {
    // Every program the runner needs, but no zsh.
    const bin = join(files, "bin");
    mkdirSync(bin);
    for (const name of ["ps", "lsof", "tar", "git", "curl"]) {
      const path = Bun.which(name);
      if (path) symlinkSync(path, join(bin, name));
    }
    const savedPath = process.env.PATH;
    process.env.PATH = bin;
    try {
      const { passed, output } = await runMain({ releaseFor: stubs("exit 6") });
      expect(passed).toBe(false);
      for (const host of HOSTS) {
        for (const tested of casesOf("V1", "zsh", "project")) {
          expect(output).toContain(`FAIL  ${CHECKS.works(host, { shell: "zsh" }, tested)}\n        zsh is not on the PATH`);
        }
        const [first] = casesOf("V1", "bash", "project");
        expect(output).toContain(`FAIL  ${CHECKS.works(host, { shell: "bash" }, first)}\n        OpenCode's server ended by itself with 6`);
        expect(output).toContain(`FAIL  ${CHECKS.lists(host, { install: "global" })}\n        OpenCode's server ended by itself with 6`);
      }
      expect(output).toContain("The host test FAILED");
    } finally {
      process.env.PATH = savedPath;
    }
    expect(readdirSync(work)).toEqual([]);
  });

  test("the end of one version's OpenCode leaves the other version's alone", async () => {
    // V1's servers end at once, which stops all that is V1's, while V2's first is starting.
    const ended = stubs("exit 6");
    const slow = emptyOpenCode(1500);
    const { output } = await runMain({
      releaseFor: (host) => (host === "V1" ? ended : slow)(host),
      limits: { start: 20_000, case: 200 },
      casesEach: 2,
    });
    const worked = casesOf("V1", "bash", "project").slice(0, 2);
    for (const tested of worked) {
      expect(output).toContain(`FAIL  ${CHECKS.works("V1", { shell: "bash" }, tested)}\n        OpenCode's server ended by itself with 6`);
    }
    for (const tested of worked) {
      expect(output).toContain(`FAIL  ${CHECKS.works("V2", { shell: "bash" }, tested)}\n        the case did not finish within its time limit`);
    }
  });

  test("a process the run did not start is left alone, as the user's own OpenCode", async () => {
    const other = spawn("sleep", ["300"], { detached: true, stdio: "ignore" });
    try {
      await runMain({ releaseFor: stubs(`${leaveBehind()}\nsleep 300`), limits: { start: 500, case: 500 } });
      expect(alive(other.pid!)).toBe(true);
    } finally {
      other.kill("SIGKILL");
    }
  });

  test("a program of the user's with the same name, in a folder beside the run's, is left alone", async () => {
    const beside = `${work}-beside`;
    mkdirSync(beside);
    writeFileSync(join(beside, "opencode"), "#!/bin/sh\nsleep 300\n", { mode: 0o755 });
    const other = spawn(join(beside, "opencode"), ["serve"], { cwd: beside, detached: true, stdio: "ignore" });
    try {
      await runMain({ releaseFor: stubs("sleep 300"), limits: { start: 500, case: 500 } });
      expect(alive(other.pid!)).toBe(true);
    } finally {
      process.kill(-other.pid!, "SIGKILL");
    }
  });

  test.each([
    ["whose working folder is", (folder: string) => spawn("sleep", ["300"], { cwd: folder, detached: true, stdio: "ignore" })],
    ["whose command names a file", (folder: string) => spawn("tail", ["-f", join(folder, "output.log")], { detached: true, stdio: "ignore" })],
  ])("a program of the user's %s inside the run's folder is left alone", async (_, open) => {
    const folder = join(work, "run");
    mkdirSync(folder);
    writeFileSync(join(folder, "output.log"), "");
    const other = open(folder);
    const tracker = new ProcessTracker(folder, 200);
    const ours = spawn("sh", ["-c", "sleep 300 & wait"], { cwd: folder, detached: true, stdio: "ignore" });
    tracker.launched.add(ours.pid!);
    // It is a child of this program, as any program of the user's is a child of another that lives.
    try {
      await Bun.sleep(100);
      expect(tracker.scan().map(({ pid }) => pid)).not.toContain(other.pid!);
      await tracker.stop();
      expect(alive(other.pid!)).toBe(true);
      expect(alive(ours.pid!)).toBe(false);
    } finally {
      other.kill("SIGKILL");
      if (alive(ours.pid!)) process.kill(-ours.pid!, "SIGKILL");
      rmSync(folder, { recursive: true });
    }
  });

  test.each([
    ["whose working folder is", true, "exec sleep 300"],
    ["whose command names a file", false, 'exec tail -f "$0/output.log"'],
  ])("a process %s inside the run's folder, without a parent and not seen to start, is named and left alone", async (_, inside, command) => {
    const folder = join(work, "run");
    mkdirSync(folder);
    writeFileSync(join(folder, "output.log"), "");
    // The shell between them ends at once, so it could be the user's as well as the run's.
    const shell = `(${command}) </dev/null >/dev/null 2>&1 & echo $!`;
    const started = spawnSync("sh", ["-m", "-c", shell, folder], { cwd: inside ? folder : files, encoding: "utf8" });
    const pid = Number(started.stdout);
    try {
      expect(alive(pid)).toBe(true);
      await expect(new ProcessTracker(folder, 200).stop()).rejects.toThrow(`did not see them start: ${pid} `);
      expect(alive(pid)).toBe(true);
    } finally {
      if (alive(pid)) process.kill(pid, "SIGKILL");
      rmSync(folder, { recursive: true });
    }
  });

  test("a process without a parent that soon ends by itself is waited for", async () => {
    const folder = join(work, "run");
    mkdirSync(folder);
    const started = spawnSync("sh", ["-m", "-c", "(exec sleep 1) </dev/null >/dev/null 2>&1 & echo $!"], { cwd: folder, encoding: "utf8" });
    const pid = Number(started.stdout);
    try {
      expect(alive(pid)).toBe(true);
      await new ProcessTracker(folder, 5000).stop();
      expect(alive(pid)).toBe(false);
    } finally {
      if (alive(pid)) process.kill(pid, "SIGKILL");
      rmSync(folder, { recursive: true });
    }
  });

  test.each([
    [1, "/sbin/launchd", true],
    [900, "/usr/lib/systemd/systemd --user", true],
    [900, "systemd --user", true],
    [901, "", true],
    [900, "-zsh", false],
    [900, "vim systemd --user", false],
    [900, "/usr/bin/my-systemd --user", false],
  ])("a process with the parent %p, %p, has lost its own: %p", (ppid, command, lost) => {
    const parent = { pid: 900, ppid: 1, pgid: 900, start: "", command };
    expect(lostItsParent({ pid: 1000, ppid, pgid: 1000, start: "", command: "sleep" }, new Map([[900, parent]]))).toBe(lost);
  });

  test.each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
    ["SIGQUIT", 131],
  ] as const)("%s stops everything and removes the temporary folder", async (signal, code) => {
    const releases = Object.fromEntries(HOSTS.map((host) => [host, stubs(`${leaveBehind()}\nsleep 300`)(host)]));
    const script = join(files, "command.ts");
    writeFileSync(
      script,
      `import { runAsCommand } from ${JSON.stringify(join(import.meta.dir, "run.ts"))};
       const releases = ${JSON.stringify(releases)};
       await runAsCommand({ releaseFor: (host) => releases[host], limits: { grace: 300 } });`,
    );
    const command = spawn(process.execPath, [script], { env: { ...process.env, TMPDIR: work }, stdio: "ignore" });
    const ended = new Promise((resolve) => command.once("exit", resolve));
    while (pids().length < 2) await Bun.sleep(50);
    command.kill(signal);
    expect(await ended).toBe(code);
    expect(pids().filter(alive)).toEqual([]);
    expect(readdirSync(work)).toEqual([]);
  });

  test("passes only when every check of both versions was made and passed", () => {
    const every = allChecks().map((name) => ({ name, ok: true }));
    expect(new Set(allChecks()).size).toBe(every.length);
    expect(allPassed(every)).toBe(true);
    expect(allPassed([])).toBe(false);
    for (const [i, check] of every.entries()) {
      expect(allPassed(every.toSpliced(i, 1))).toBe(false);
      expect(allPassed(every.with(i, { ...check, ok: false }))).toBe(false);
    }
  });
});

describe("isolation", () => {
  test.each([".opencode", "opencode.json", "opencode.jsonc", ".agents", ".claude", "AGENTS.md", "CLAUDE.md"])(
    "a run stops at its start when %s is above the temporary folder",
    async (name) => {
      writeFileSync(join(files, name), "");
      await expect(runMain({ releaseFor: stubs("exit 0") })).rejects.toThrow(`OpenCode would read ${join(files, name)}`);
      expect(readdirSync(work)).toEqual([]);
    },
  );

  test("a temporary folder with nothing of OpenCode's above it is taken", () => {
    writeFileSync(join(files, "opencode.txt"), "");
    expect(unfit(work, {})).toBeUndefined();
  });

  test.each([
    [{ HTTP_PROXY: "http://proxy" }, true],
    [{ http_proxy: "http://proxy", NO_PROXY: "localhost" }, true],
    [{ HTTP_PROXY: "http://proxy", no_proxy: "", NO_PROXY: "127.0.0.1" }, true],
    [{ HTTP_PROXY: "http://proxy", NO_PROXY: "localhost, 127.0.0.1" }, false],
    [{ HTTP_PROXY: "http://proxy", no_proxy: "*" }, false],
    [{ HTTP_PROXY: "" }, false],
  ])("with %p, a proxy that would get the requests to OpenCode is refused: %p", (env, refused) => {
    expect(unfit(work, env)?.includes("add 127.0.0.1 to NO_PROXY") ?? false).toBe(refused);
  });

  test("the folder of OpenCode 2's sockets is removed only when the run made it and nothing is in it", () => {
    const [made, used, before] = ["made", "used", "before"].map((name) => join(files, name));
    mkdirSync(before);
    const remove = [made, used, before, join(files, "never")].map(removeIfNew);
    mkdirSync(made);
    mkdirSync(used);
    writeFileSync(join(used, "a.sock"), "");
    for (const each of remove) each();
    expect([made, used, before].map((folder) => existsSync(folder))).toEqual([false, true, true]);
  });

  test("OpenCode gets a free port of its own, not its usual 4096", async () => {
    expect(await freePort()).not.toBe(4096);
    const { output } = await runMain({ releaseFor: stubs('echo "asked: $*"; exit 6') });
    const ports = [...output.matchAll(/asked: serve .*--port (\d+)/g)].map(([, port]) => Number(port));
    expect(ports).toHaveLength(6);
    expect(ports.filter((port) => port === 0 || port === 4096)).toEqual([]);
  });

  test("OpenCode's environment holds nothing of the user's", () => {
    const names = ["OPENCODE_CONFIG", "STRIDE_AUTH_FILE", "STRIDE_API_TOKEN", "GITHUB_TOKEN"];
    const saved = names.map((name) => process.env[name]);
    for (const name of names) process.env[name] = "of the user";
    try {
      const env = childEnv(makeFolders(join(files, "root")), "http://127.0.0.1:9", "/bin/zsh");
      expect(names.filter((name) => name in env)).toEqual([]);
      expect(Object.values(env)).not.toContain("of the user");
      for (const name of ["HOME", "TMPDIR", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"]) {
        expect(env[name]).toStartWith(join(files, "root"));
      }
      expect(env.PATH.split(":").filter((folder) => folder.startsWith(process.env.HOME!))).toEqual([]);
      expect(env.SHELL).toBe("/bin/zsh");
    } finally {
      names.forEach((name, i) => (saved[i] === undefined ? delete process.env[name] : (process.env[name] = saved[i])));
    }
  });

  test.each([
    ["usual", undefined, ".config"],
    ["other", "my settings", "my settings"],
  ])("a server's configuration is written where XDG_CONFIG_HOME points: the %s folder", (root, name, folder) => {
    const folders = makeFolders(join(files, root), name);
    const config = childEnv(folders, "http://127.0.0.1:9", "/bin/sh").XDG_CONFIG_HOME;
    expect(config).toBe(join(folders.home, folder));
    expect(existsSync(join(folders.home, ".config"))).toBe(folder === ".config");
    writeConfig("V1", folders, { share: "disabled" });
    expect(JSON.parse(readFileSync(join(config, "opencode/opencode.json"), "utf8"))).toEqual({ share: "disabled" });
  });

  test("a call to the outside is refused and noted, and a local one is not", async () => {
    const recorder = await startOutsideRecorder();
    const local = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("local") });
    try {
      const env = childEnv(makeFolders(join(files, "root")), recorder.url, "/bin/sh");
      const curl = async (url: string) => {
        const command = Bun.spawn(["curl", "-sS", "-m", "5", url], { env, stdout: "pipe", stderr: "ignore" });
        return { text: await new Response(command.stdout).text(), code: await command.exited };
      };
      expect((await curl("https://example.invalid/a")).code).not.toBe(0);
      await curl("http://plain.invalid/b?c=d");
      expect((await curl(`http://127.0.0.1:${local.port}/`)).text).toBe("local");
      expect(recorder.calls).toEqual(["example.invalid:443", "plain.invalid"]);
    } finally {
      await Promise.all([recorder.stop(), local.stop(true)]);
    }
  });

  test("each version's configuration names the local model its own way, and no plugin", () => {
    const v1 = hostConfig("V1", "http://127.0.0.1:1/v1") as any;
    const v2 = hostConfig("V2", "http://127.0.0.1:1/v1") as any;
    expect(v1.provider.fake.options.baseURL).toBe("http://127.0.0.1:1/v1");
    expect(v2.providers.fake.settings.baseURL).toBe("http://127.0.0.1:1/v1");
    expect([v1.plugin, v2.plugins]).toEqual([undefined, undefined]);
  });
});
