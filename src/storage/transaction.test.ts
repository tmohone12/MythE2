import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { withVault } from "./transaction";

const transactionUrl = new URL("./transaction.ts", import.meta.url).href;
const tempDirs: string[] = [];

it("holds the vault's own lock, independent of the working directory", async () => {
  const root = tempDir();
  const probe = () => spawnSync("flock", ["-n", path.join(root,".lock"), "true"], {cwd:root}).status;
  await withVault(root, async () => { expect(probe()).toBe(1); });
  expect(probe()).toBe(0);
});

function tempDir(prefix = "myth-vault-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

interface RunResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

function runNode(
  script: string,
  args: string[],
  options: { preload?: string; env?: Record<string, string>; timeoutMs?: number } = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const nodeArgs: string[] = [];
    if (options.preload) nodeArgs.push("--import", pathToFileURL(options.preload).href);
    nodeArgs.push(script, ...args);
    const child = spawn(process.execPath, nodeArgs, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...options.env },
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`child timed out\nstderr: ${stderr}`));
    }, options.timeoutMs ?? 15_000);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });
  });
}

function writeScript(dir: string, name: string, source: string): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, source, "utf8");
  return file;
}

function childWithVault(body: string): string {
  return `import { withVault } from ${JSON.stringify(transactionUrl)};\n${body}\n`;
}

function listTempArtifacts(dir: string): string[] {
  const found: string[] = [];
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(current, entry.name));
      else if (entry.name.startsWith(".pending")) found.push(path.join(current, entry.name));
    }
  };
  walk(dir);
  return found;
}

const crashPreload = `
import fs from "node:fs";
const mode = process.env.VAULT_CRASH_MODE ?? "";
const logName = process.env.VAULT_CRASH_LOG ?? "events.jsonl";
const origRename = fs.renameSync;
let targetRenames = 0;
fs.renameSync = function (from, to, ...rest) {
  const result = origRename.call(fs, from, to, ...rest);
  const dest = String(to);
  if (dest.endsWith("/.pending")) {
    if (mode === "after-pending") process.kill(process.pid, "SIGKILL");
  } else {
    targetRenames += 1;
    if (mode === "after-first-write" && targetRenames === 1) process.kill(process.pid, "SIGKILL");
  }
  return result;
};
const origWrite = fs.writeSync;
fs.writeSync = function (...args) {
  const [fd, buffer, offset, length, position] = args;
  let fdPath = "";
  try {
    fdPath = fs.readlinkSync(\`/proc/self/fd/\${fd}\`);
  } catch {}
  if (
    mode === "partial-append" &&
    String(fdPath).endsWith("/" + logName) &&
    Buffer.isBuffer(buffer)
  ) {
    const off = typeof offset === "number" ? offset : 0;
    const len = typeof length === "number" ? length : buffer.length - off;
    if (len > 1) {
      const half = Math.max(1, Math.floor(len / 2));
      const written = origWrite.call(fs, fd, buffer, off, half, position);
      process.kill(process.pid, "SIGKILL");
      return written;
    }
  }
  return origWrite.apply(fs, args);
};
const origUnlink = fs.unlinkSync;
fs.unlinkSync = function (target, ...rest) {
  if (mode === "before-pending-unlink" && String(target).endsWith("/.pending")) {
    process.kill(process.pid, "SIGKILL");
  }
  return origUnlink.call(fs, target, ...rest);
};
`;

describe("withVault transactions", () => {
  it("stages writes and appends, reads its own staged changes, then commits", async () => {
    const root = tempDir();
    fs.writeFileSync(path.join(root, "state.json"), "old");
    fs.writeFileSync(path.join(root, "events.jsonl"), '{"n":0}\n');

    const result = await withVault(root, async (tx) => {
      expect(await tx.read("state.json")).toBe("old");
      expect(await tx.read("missing.txt")).toBeNull();

      tx.write("state.json", "new");
      tx.write("nested/note.txt", "hello");
      expect(await tx.read("state.json")).toBe("new");
      expect(await tx.read("nested/note.txt")).toBe("hello");

      tx.append("events.jsonl", { n: 1 });
      expect(await tx.read("events.jsonl")).toBe('{"n":0}\n{"n":1}\n');
      tx.append("events.jsonl", { n: 2 });
      expect(await tx.read("events.jsonl")).toBe('{"n":0}\n{"n":1}\n{"n":2}\n');

      tx.write("state.json", "newer");
      expect(await tx.read("state.json")).toBe("newer");
      return 42;
    });

    expect(result).toBe(42);
    expect(fs.readFileSync(path.join(root, "state.json"), "utf8")).toBe("newer");
    expect(fs.readFileSync(path.join(root, "nested", "note.txt"), "utf8")).toBe("hello");
    expect(fs.readFileSync(path.join(root, "events.jsonl"), "utf8")).toBe(
      '{"n":0}\n{"n":1}\n{"n":2}\n',
    );
    expect(listTempArtifacts(root)).toEqual([]);

    await withVault(root, async (tx) => {
      expect(await tx.read("nested/note.txt")).toBe("hello");
      tx.append("events.jsonl", { n: 3 });
    });
    expect(fs.readFileSync(path.join(root, "events.jsonl"), "utf8")).toBe(
      '{"n":0}\n{"n":1}\n{"n":2}\n{"n":3}\n',
    );
  });

  it("rolls back cleanly when the callback throws", async () => {
    const root = tempDir();
    fs.writeFileSync(path.join(root, "state.json"), "old");
    fs.writeFileSync(path.join(root, "events.jsonl"), '{"n":0}\n');

    await expect(
      withVault(root, async (tx) => {
        tx.write("state.json", "uncommitted");
        tx.write("nested/new.txt", "never");
        tx.append("events.jsonl", { n: 99 });
        expect(await tx.read("state.json")).toBe("uncommitted");
        throw new Error("callback failed");
      }),
    ).rejects.toThrow("callback failed");

    expect(fs.readFileSync(path.join(root, "state.json"), "utf8")).toBe("old");
    expect(fs.existsSync(path.join(root, "nested"))).toBe(false);
    expect(fs.readFileSync(path.join(root, "events.jsonl"), "utf8")).toBe('{"n":0}\n');
    expect(listTempArtifacts(root)).toEqual([]);

    await withVault(root, async (tx) => {
      expect(await tx.read("state.json")).toBe("old");
      expect(await tx.read("nested/new.txt")).toBeNull();
      expect(await tx.read("events.jsonl")).toBe('{"n":0}\n');
    });
  });

  it("rejects traversal, absolute, malformed, reserved, and symlink paths", async () => {
    const root = tempDir();
    const outside = tempDir();
    fs.mkdirSync(path.join(root, "real"));
    fs.writeFileSync(path.join(root, "real", "ok.txt"), "ok");
    fs.writeFileSync(path.join(outside, "secret.txt"), "secret");
    fs.symlinkSync(outside, path.join(root, "escape"));
    fs.symlinkSync(path.join(outside, "secret.txt"), path.join(root, "secret-link.txt"));

    await withVault(root, async (tx) => {
      expect(await tx.read("real/ok.txt")).toBe("ok");
    });

    const invalidPaths = [
      "",
      "../outside.txt",
      "real/../../outside.txt",
      "/etc/passwd",
      "real//ok.txt",
      "./real/ok.txt",
      "real/./ok.txt",
      "real/",
      "real\\ok.txt",
      ".pending",
      ".lock",
      ".pending.tmp-forged",
    ];
    for (const bad of invalidPaths) {
      await expect(
        withVault(root, async (tx) => {
          await tx.read(bad);
        }),
        `read should reject ${bad}`,
      ).rejects.toThrow(/Invalid vault path/);
      await expect(
        withVault(root, async (tx) => {
          tx.write(bad, "bad");
        }),
        `write should reject ${bad}`,
      ).rejects.toThrow(/Invalid vault path/);
      await expect(
        withVault(root, async (tx) => {
          tx.append(bad, { bad: true });
        }),
        `append should reject ${bad}`,
      ).rejects.toThrow(/Invalid vault path/);
    }

    await expect(
      withVault(root, async (tx) => {
        await tx.read("escape/secret.txt");
      }),
    ).rejects.toThrow(/symlink/i);
    await expect(
      withVault(root, async (tx) => {
        tx.write("escape/created.txt", "bad");
      }),
    ).rejects.toThrow(/symlink/i);
    await expect(
      withVault(root, async (tx) => {
        await tx.read("secret-link.txt");
      }),
    ).rejects.toThrow(/symlink/i);
    await expect(
      withVault(root, async (tx) => {
        tx.write("secret-link.txt", "bad");
      }),
    ).rejects.toThrow(/symlink/i);
    await expect(
      withVault(root, async (tx) => {
        tx.append("secret-link.txt", { bad: true });
      }),
    ).rejects.toThrow(/symlink/i);

    expect(fs.readFileSync(path.join(outside, "secret.txt"), "utf8")).toBe("secret");
    expect(fs.readdirSync(outside)).toEqual(["secret.txt"]);
    expect(fs.existsSync(path.join(root, "escape", "created.txt"))).toBe(false);
    expect(listTempArtifacts(root)).toEqual([]);
  });

  it("serializes read-modify-write across processes with the file lock", async () => {
    const root = tempDir();
    const helper = tempDir("myth-helper-");
    const script = writeScript(
      helper,
      "increment.mjs",
      childWithVault(`
const root = process.argv[2];
const id = process.argv[3];
const delay = Number(process.argv[4] ?? "60");
await withVault(root, async (tx) => {
  const raw = await tx.read("counter.txt");
  const current = raw === null ? 0 : Number(raw);
  await new Promise((resolve) => setTimeout(resolve, delay));
  tx.write("counter.txt", String(current + 1));
  tx.append("events.jsonl", { id, value: current + 1 });
});
`),
    );

    const workers = await Promise.all(
      ["a", "b", "c", "d"].map((id) => runNode(script, [root, id, "60"])),
    );
    for (const worker of workers) {
      expect(worker.code, worker.stderr).toBe(0);
    }

    expect(fs.readFileSync(path.join(root, "counter.txt"), "utf8")).toBe("4");
    const lines = fs
      .readFileSync(path.join(root, "events.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { id: string; value: number });
    expect(lines).toHaveLength(4);
    expect(new Set(lines.map((line) => line.id)).size).toBe(4);
    expect(lines.map((line) => line.value).sort()).toEqual([1, 2, 3, 4]);
    expect(listTempArtifacts(root)).toEqual([]);
  });

  it("releases the lock and discards uncommitted callback work after a crash", async () => {
    const root = tempDir();
    const helper = tempDir("myth-helper-");
    const marker = path.join(helper, "inside-callback");
    const script = writeScript(
      helper,
      "crash-lock.mjs",
      `import fs from "node:fs";
${childWithVault(`
const root = process.argv[2];
const marker = process.argv[3];
await withVault(root, async (tx) => {
  tx.write("lost.txt", "must-not-commit");
  fs.writeFileSync(marker, "inside");
  process.kill(process.pid, "SIGKILL");
});
`)}`,
    );

    const crashed = await runNode(script, [root, marker]);
    expect(crashed.signal).toBe("SIGKILL");
    expect(fs.readFileSync(marker, "utf8")).toBe("inside");
    expect(fs.existsSync(path.join(root, "lost.txt"))).toBe(false);
    expect(listTempArtifacts(root)).toEqual([]);

    const started = Date.now();
    let timeout: NodeJS.Timeout | undefined;
    const result = await Promise.race([
      withVault(root, async (tx) => {
        expect(await tx.read("lost.txt")).toBeNull();
        tx.write("ok.txt", "ok");
        return "recovered-lock";
      }),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("lock was not released after crash")), 5000);
      }),
    ]);
    if (timeout) clearTimeout(timeout);
    expect(result).toBe("recovered-lock");
    expect(Date.now() - started).toBeLessThan(3000);
    expect(fs.readFileSync(path.join(root, "ok.txt"), "utf8")).toBe("ok");
  });

  it("recovers after a crash right after writing the pending descriptor", async () => {
    const root = tempDir();
    const helper = tempDir("myth-helper-");
    seedVault(root);
    const preload = writeScript(helper, "crash-preload.mjs", crashPreload);
    const script = writeScript(helper, "commit.mjs", commitScript());

    const crashed = await runNode(script, [root], {
      preload,
      env: { VAULT_CRASH_MODE: "after-pending" },
    });
    expect(crashed.signal).toBe("SIGKILL");
    expect(fs.existsSync(path.join(root, ".pending"))).toBe(true);
    expect(fs.readFileSync(path.join(root, "a.txt"), "utf8")).toBe("old-a");
    expect(fs.existsSync(path.join(root, "nested"))).toBe(false);
    expect(fs.readFileSync(path.join(root, "events.jsonl"), "utf8")).toBe('{"n":0}\n');

    const recovered = await withVault(root, async (tx) => ({
      a: await tx.read("a.txt"),
      b: await tx.read("nested/b.txt"),
      log: await tx.read("events.jsonl"),
    }));
    expect(recovered).toEqual({
      a: "A",
      b: "B",
      log: '{"n":0}\n{"n":1}\n',
    });
    expect(fs.existsSync(path.join(root, ".pending"))).toBe(false);
    expect(listTempArtifacts(root)).toEqual([]);
  });

  it("recovers after a crash midway through multi-file writes", async () => {
    const root = tempDir();
    const helper = tempDir("myth-helper-");
    seedVault(root);
    const preload = writeScript(helper, "crash-preload.mjs", crashPreload);
    const script = writeScript(helper, "commit.mjs", commitScript());

    const crashed = await runNode(script, [root], {
      preload,
      env: { VAULT_CRASH_MODE: "after-first-write" },
    });
    expect(crashed.signal).toBe("SIGKILL");
    expect(fs.existsSync(path.join(root, ".pending"))).toBe(true);
    expect(fs.readFileSync(path.join(root, "a.txt"), "utf8")).toBe("A");
    expect(fs.existsSync(path.join(root, "nested", "b.txt"))).toBe(false);
    expect(fs.readFileSync(path.join(root, "events.jsonl"), "utf8")).toBe('{"n":0}\n');

    const recovered = await withVault(root, async (tx) => ({
      a: await tx.read("a.txt"),
      b: await tx.read("nested/b.txt"),
      log: await tx.read("events.jsonl"),
    }));
    expect(recovered).toEqual({
      a: "A",
      b: "B",
      log: '{"n":0}\n{"n":1}\n',
    });
    expect(fs.existsSync(path.join(root, ".pending"))).toBe(false);
    expect(listTempArtifacts(root)).toEqual([]);
  });

  it("completes a partial JSONL tail from an interrupted commit without truncating history", async () => {
    const root = tempDir();
    const helper = tempDir("myth-helper-");
    seedVault(root);
    const preload = writeScript(helper, "crash-preload.mjs", crashPreload);
    const script = writeScript(helper, "commit.mjs", commitScript());

    const crashed = await runNode(script, [root], {
      preload,
      env: { VAULT_CRASH_MODE: "partial-append" },
    });
    expect(crashed.signal).toBe("SIGKILL");
    expect(fs.existsSync(path.join(root, ".pending"))).toBe(true);
    const partial = fs.readFileSync(path.join(root, "events.jsonl"), "utf8");
    expect(partial.startsWith('{"n":0}\n')).toBe(true);
    const line = '{"n":1}\n';
    expect(partial.length).toBeGreaterThan('{"n":0}\n'.length);
    expect(partial.length).toBeLessThan('{"n":0}\n'.length + line.length);
    expect(line.startsWith(partial.slice('{"n":0}\n'.length))).toBe(true);

    const recovered = await withVault(root, async (tx) => ({
      a: await tx.read("a.txt"),
      b: await tx.read("nested/b.txt"),
      log: await tx.read("events.jsonl"),
    }));
    expect(recovered).toEqual({
      a: "A",
      b: "B",
      log: '{"n":0}\n{"n":1}\n',
    });
    expect(fs.readFileSync(path.join(root, "events.jsonl"), "utf8")).toBe(
      '{"n":0}\n{"n":1}\n',
    );
    expect(fs.existsSync(path.join(root, ".pending"))).toBe(false);
    expect(listTempArtifacts(root)).toEqual([]);
  });

  it("does not duplicate a fully applied append when cleanup of the descriptor is interrupted", async () => {
    const root = tempDir();
    const helper = tempDir("myth-helper-");
    seedVault(root);
    const preload = writeScript(helper, "crash-preload.mjs", crashPreload);
    const script = writeScript(helper, "commit.mjs", commitScript());

    const crashed = await runNode(script, [root], {
      preload,
      env: { VAULT_CRASH_MODE: "before-pending-unlink" },
    });
    expect(crashed.signal).toBe("SIGKILL");
    expect(fs.existsSync(path.join(root, ".pending"))).toBe(true);
    expect(fs.readFileSync(path.join(root, "a.txt"), "utf8")).toBe("A");
    expect(fs.readFileSync(path.join(root, "nested", "b.txt"), "utf8")).toBe("B");
    expect(fs.readFileSync(path.join(root, "events.jsonl"), "utf8")).toBe(
      '{"n":0}\n{"n":1}\n',
    );

    await withVault(root, async (tx) => {
      expect(await tx.read("events.jsonl")).toBe('{"n":0}\n{"n":1}\n');
    });
    expect(fs.readFileSync(path.join(root, "events.jsonl"), "utf8")).toBe(
      '{"n":0}\n{"n":1}\n',
    );
    expect(fs.existsSync(path.join(root, ".pending"))).toBe(false);
    expect(listTempArtifacts(root)).toEqual([]);
  });

  it("fails closed on a corrupt pending descriptor and keeps it for inspection", async () => {
    const root = tempDir();
    fs.writeFileSync(path.join(root, ".pending"), "{not-json");
    let called = false;
    await expect(
      withVault(root, async (tx) => {
        called = true;
        await tx.read("anything.txt");
      }),
    ).rejects.toThrow(/corruption/i);
    expect(called).toBe(false);
    expect(fs.readFileSync(path.join(root, ".pending"), "utf8")).toBe("{not-json");
  });

  it("fails closed when committed log history is modified before recovery", async () => {
    const root = tempDir();
    const helper = tempDir("myth-helper-");
    seedVault(root);
    const preload = writeScript(helper, "crash-preload.mjs", crashPreload);
    const script = writeScript(helper, "commit.mjs", commitScript());

    const crashed = await runNode(script, [root], {
      preload,
      env: { VAULT_CRASH_MODE: "after-pending" },
    });
    expect(crashed.signal).toBe("SIGKILL");
    fs.writeFileSync(path.join(root, "events.jsonl"), '{"n":9}\n');

    let called = false;
    await expect(
      withVault(root, async (tx) => {
        called = true;
        await tx.read("a.txt");
      }),
    ).rejects.toThrow(/corruption/i);
    expect(called).toBe(false);
    expect(fs.readFileSync(path.join(root, "events.jsonl"), "utf8")).toBe('{"n":9}\n');
    expect(fs.readFileSync(path.join(root, "a.txt"), "utf8")).toBe("old-a");
    expect(fs.existsSync(path.join(root, ".pending"))).toBe(true);
  });
});

function seedVault(root: string): void {
  fs.writeFileSync(path.join(root, "a.txt"), "old-a");
  fs.writeFileSync(path.join(root, "events.jsonl"), '{"n":0}\n');
}

function commitScript(): string {
  return childWithVault(`
const root = process.argv[2];
await withVault(root, async (tx) => {
  tx.write("a.txt", "A");
  tx.write("nested/b.txt", "B");
  tx.append("events.jsonl", { n: 1 });
});
`);
}
