// The explorer's own commands for its scratch folder and its report (D572), in
// bash and zsh, with every shape of temporary folder. No OpenCode is started.
//
//   bun test ./test/host/scratch.test.ts
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { blockWith, quoted, REPO, reportCommand, scratchFolder, scratchIn } from "./cases";
import type { Action } from "./model-server";

const EXPLORER = readFileSync(join(REPO, "agents/explorer.md"), "utf8");
const MAKE = blockWith(EXPLORER, "explore.XXXXXX");
const SHELLS = ["bash", "zsh"];
/** Root owns /usr and may write anywhere, so the cases that need another user or a refused write are not for root. */
const ROOT = process.getuid!() === 0;

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "scratch-test-")));
});
afterEach(() => {
  for (const name of readdirSync(root)) if (!name.startsWith("link")) chmodSync(join(root, name), 0o700);
  rmSync(root, { recursive: true, force: true });
});

const PATH = process.env.PATH!;
const sh = (shell: string, command: string, env: Record<string, string>) => {
  const { status, stdout, stderr } = spawnSync(shell, ["-c", command], { cwd: root, env: { PATH, HOME: root, ...env }, encoding: "utf8" });
  return { status, printed: stdout.trim(), stderr };
};
const folder = (name: string) => {
  const path = join(root, name);
  mkdirSync(path, { recursive: true });
  return path;
};
const mode = (path: string) => (statSync(path).mode & 0o777).toString(8);

describe.each(SHELLS)("the folder command in %s", (shell) => {
  const make = (env: Record<string, string>) => sh(shell, MAKE, env);

  test("makes one folder in the opencode folder, for its owner only", () => {
    const tmp = folder("tmp");
    const { status, printed } = make({ TMPDIR: tmp });
    expect(status).toBe(0);
    expect(dirname(printed)).toBe(join(tmp, "opencode"));
    expect(basename(printed)).toMatch(/^explore\.\w{6}$/);
    expect([mode(printed), mode(dirname(printed))]).toEqual(["700", "700"]);
  });

  test("makes a folder for its owner only whatever the umask is", () => {
    const { printed } = sh(shell, `umask 000\n${MAKE}`, { TMPDIR: folder("tmp") });
    expect([mode(printed), mode(dirname(printed))]).toEqual(["700", "700"]);
  });

  test("prints a path that the explorer's harness rule accepts", () => {
    expect(make({ TMPDIR: folder("tmp") }).printed).toMatch(/^[A-Za-z0-9._/-]+$/);
  });

  // OpenCode takes its temporary folder from the same function of Node's.
  test.each([
    ["TMPDIR", (tmp: string) => ({ TMPDIR: tmp })],
    ["a TMPDIR that ends with a slash", (tmp: string) => ({ TMPDIR: `${tmp}/` })],
    ["TMPDIR before TMP and TEMP", (tmp: string) => ({ TMPDIR: tmp, TMP: "/nowhere", TEMP: "/nowhere" })],
    ["TMP when TMPDIR is empty", (tmp: string) => ({ TMPDIR: "", TMP: tmp, TEMP: "/nowhere" })],
    ["TEMP when the other two are not set", (tmp: string) => ({ TEMP: tmp })],
  ])("uses the folder that OpenCode uses: %s", (_, envOf) => {
    const env: Record<string, string> = envOf(folder("tmp"));
    const { printed } = make(env);
    const { stdout } = spawnSync(process.execPath, ["-e", 'console.log(require("node:os").tmpdir())'], { env: { PATH, HOME: root, ...env }, encoding: "utf8" });
    expect(dirname(printed)).toBe(join(stdout.trim(), "opencode"));
  });

  test("takes /tmp when no variable names a folder", () => {
    // Printed, not made: /tmp/opencode is not this test's.
    const named = (env: Record<string, string>) => sh(shell, `${MAKE.split("\n")[0]}\nprintf %s "$T"`, env).printed;
    expect([named({}), named({ TMPDIR: "", TMP: "", TEMP: "" })]).toEqual(["/tmp/opencode", "/tmp/opencode"]);
  });

  test("works in a folder whose name holds a space, and the printed path can be used in quotes", () => {
    const tmp = folder("a folder");
    const { printed } = make({ TMPDIR: tmp });
    expect(dirname(printed)).toBe(join(tmp, "opencode"));
    expect(sh(shell, `echo kept > ${quoted(join(printed, "a.txt"))}`, {}).status).toBe(0);
    expect(readFileSync(join(printed, "a.txt"), "utf8")).toBe("kept\n");
  });

  test("works where the way to the temporary folder goes through a link", () => {
    const tmp = folder("tmp");
    symlinkSync(root, join(root, "link"));
    const { status, printed } = make({ TMPDIR: `${join(root, "link", "tmp")}/` });
    expect(status).toBe(0);
    expect(scratchIn(join(tmp, "opencode"))).toEqual([basename(printed)]);
  });

  test("keeps an opencode folder that is there as it is", () => {
    const tmp = folder("tmp");
    writeFileSync(join(folder("tmp/opencode"), "theirs"), "a");
    chmodSync(join(tmp, "opencode"), 0o755);
    const { status, printed } = make({ TMPDIR: tmp });
    expect(status).toBe(0);
    expect(readdirSync(join(tmp, "opencode")).toSorted()).toEqual([basename(printed), "theirs"].toSorted());
    expect(mode(join(tmp, "opencode"))).toBe("755");
  });

  test.each([
    ["its group", 0o775, "755"],
    ["everybody", 0o777, "755"],
    ["everybody, who cannot list it", 0o733, "711"],
  ])("takes the right to write in an opencode folder that is there from %s, before it makes its own", (_, before, after) => {
    const tmp = folder("tmp");
    chmodSync(folder("tmp/opencode"), before);
    const { status, printed } = make({ TMPDIR: tmp });
    expect(status).toBe(0);
    expect([mode(printed), mode(join(tmp, "opencode"))]).toEqual(["700", after]);
  });

  test("makes no folder when others keep the right to write in the opencode folder", () => {
    const tmp = folder("tmp");
    chmodSync(folder("tmp/opencode"), 0o777);
    const refused = MAKE.replace("chmod -- go-w", "false");
    expect(refused).not.toBe(MAKE);
    const { status, printed } = sh(shell, refused, { TMPDIR: tmp });
    expect([status === 0, printed, readdirSync(join(tmp, "opencode"))]).toEqual([false, "", []]);
  });

  test("follows the shell's TMPDIR when a start-up file sets another one than OpenCode has", () => {
    const [opencodes, shells] = [folder("tmp"), folder("other")];
    const { status, printed } = sh(shell, `export TMPDIR=${quoted(shells)}\n${MAKE}`, { TMPDIR: opencodes });
    expect(status).toBe(0);
    expect(dirname(printed)).toBe(join(shells, "opencode"));
    expect(readdirSync(opencodes)).toEqual([]);
  });

  test("gives sessions that start at the same time a folder each", async () => {
    const env = { PATH, HOME: root, TMPDIR: folder("tmp") };
    const printed = await Promise.all(
      Array.from({ length: 8 }, async () => {
        const child = spawn(shell, ["-c", MAKE], { env });
        const text = new Response(child.stdout as unknown as ReadableStream).text();
        await new Promise((ended) => child.once("exit", ended));
        return (await text).trim();
      }),
    );
    expect(new Set(printed).size).toBe(8);
    expect(printed.every((path) => existsSync(path))).toBe(true);
  });

  test("leaves the folder of a session that was stopped before its clean-up alone, and makes another", () => {
    const env = { TMPDIR: folder("tmp") };
    const stopped = make(env).printed;
    // Before the write: without a path it would land in the folder the tests run in.
    expect(dirname(stopped)).toBe(join(env.TMPDIR, "opencode"));
    writeFileSync(join(stopped, "answer.txt"), "a");
    const next = make(env).printed;
    expect(next).not.toBe(stopped);
    expect(readdirSync(next)).toEqual([]);
    expect(readdirSync(stopped)).toEqual(["answer.txt"]);
  });

  test.each([
    ["is a file", (path: string) => writeFileSync(path, "a")],
    ["is a link to a folder of one's own", (path: string) => symlinkSync(folder("elsewhere"), path)],
    ...(ROOT ? [] : [["is a link to a folder of another user", (path: string) => symlinkSync("/usr", path)] as const]),
    ["is a link to nothing", (path: string) => symlinkSync(join(root, "elsewhere"), path)],
    ...(ROOT ? [] : [["may not be written", (path: string) => mkdirSync(path, { mode: 0o500 })] as const]),
  ])("fails, prints no path and writes nothing when the opencode folder %s", (_, plant) => {
    const tmp = folder("tmp");
    plant(join(tmp, "opencode"));
    const { status, printed } = make({ TMPDIR: tmp });
    expect(status).not.toBe(0);
    expect(printed).toBe("");
    const elsewhere = join(root, "elsewhere");
    expect(existsSync(elsewhere) ? readdirSync(elsewhere) : []).toEqual([]);
    chmodSync(tmp, 0o700);
    // Never through a link: that would change the folder it leads to.
    if (lstatSync(join(tmp, "opencode")).isDirectory()) chmodSync(join(tmp, "opencode"), 0o700);
  });

  test.skipIf(ROOT)("fails when the opencode folder belongs to another user", () => {
    // The folder is this user's, so the test for the owner is asked about one that is not.
    const theirs = MAKE.replace('T="${T%/}/opencode"', 'T="/usr"');
    expect(theirs).not.toBe(MAKE);
    const { status, printed } = sh(shell, theirs, { TMPDIR: folder("tmp") });
    expect([status === 0, printed]).toEqual([false, ""]);
    // Without that test it would be the folder's own mode that stops it.
    const line = '[ -O "$T" ] && ';
    expect(theirs).toContain(line);
    const rest = 'chmod -- go-w "$T" && mktemp -d "$T/explore.XXXXXX"';
    expect(theirs).toContain(rest);
    expect(sh(shell, theirs.replace(line, "").replace(rest, "echo made"), {}).printed).toBe("made");
    expect(sh(shell, theirs.replace(rest, "echo made"), {}).printed).toBe("");
  });

  test("a report path in a folder that is not there yet fails once, and is written after the one mkdir", () => {
    const report = join(root, "new/deeper/report.json");
    const write = reportCommand(EXPLORER, report, '{"bugs":[]}');
    expect(sh(shell, write, {}).status).not.toBe(0);
    expect(existsSync(dirname(report))).toBe(false);
    expect(sh(shell, `mkdir -p -- ${quoted(dirname(report))}`, {}).status).toBe(0);
    expect(sh(shell, write, {}).status).toBe(0);
    expect(JSON.parse(readFileSync(report, "utf8"))).toEqual({ bugs: [] });
  });
});

test("the explorer is told one way to make its folder, and one for its probe files", () => {
  const made = [...EXPLORER.matchAll(/mktemp -d[^`\n]*/g)].map(([command]) => command);
  expect(made).toEqual(['mktemp -d "$T/explore.XXXXXX"', "mktemp -d '<PROBE_DIR>/explore.XXXXXX'"]);
});

// --- How a case follows it ---

describe("a case's scratch folder", () => {
  /** Works the script; `answer` stands for what OpenCode gives back. */
  const follow = (answer: (action: Action) => string) => {
    const script = scratchFolder("make it", root);
    const { value } = script.next();
    return script.next(answer(value as Action)).value;
  };
  const makes = (...names: string[]) => names.forEach((name) => mkdirSync(join(root, name)));

  test("is the one the command made and printed, as it was printed", () => {
    expect(follow(() => (makes("explore.a"), "/link/to/explore.a\n"))).toBe("/link/to/explore.a");
  });

  test("is found on the disk when OpenCode lost the output", () => {
    expect(follow(() => (makes("explore.a"), "(no output)"))).toBe(join(root, "explore.a"));
  });

  test("is not one that was there before", () => {
    makes("explore.old");
    expect(follow(() => (makes("explore.new"), "/x/explore.new"))).toBe("/x/explore.new");
  });

  test.each([
    ["none", [], "made 0 scratch folders"],
    ["two", ["explore.a", "explore.b"], "made 2 scratch folders"],
    ["one it did not print", ["explore.a"], "did not print the folder it made"],
  ] as [string, string[], string][])("is wrong when the command makes %s", (_, names, problem) => {
    expect(() => follow(() => (makes(...names), "something else"))).toThrow(problem);
  });
});
