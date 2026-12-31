import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MAX_POB2_INPUT_BYTES } from "../../shared/constants";
import { MAX_POB2_FINALISTS, VERIFIED_STAT_KEYS, type Pob2Deltas } from "../../shared/pob2-verifier-api";
import { POB2_BRIDGE_SCRIPT } from "./bridge-script";

const MAGIC = "POE2PLANNER/1";
const MAX_ITEM_BYTES = 32 * 1024;
const TIMEOUT_MS = 35_000;

export interface Pob2Runtime {
  executable: string;
  cwd: string;
  luaPath: string;
  luaCPath?: string;
  fingerprint: string;
}

export interface Pob2ProcessInput {
  xml: string;
  upgradeKey: string;
  items: string[];
}

export class Pob2ProcessError extends Error {
  constructor(readonly kind: "timeout" | "failed") {
    super(kind === "timeout" ? "PoB2 verification timed out." : "PoB2 could not evaluate these listings.");
  }
}

function frame(value: string) {
  return `${Buffer.byteLength(value)}\n${value}`;
}

function decodeOutput(stdout: string, count: number): (Pob2Deltas | null)[] {
  const rows = stdout.split(/\r?\n/).filter((line) => line.startsWith(MAGIC + " "));
  if (rows.pop() !== MAGIC + " done" || rows.length !== count) throw new Pob2ProcessError("failed");
  return rows.map((row, index) => {
    const [position, ...values] = row.slice(MAGIC.length + 1).split(" ");
    if (position !== String(index + 1)) throw new Pob2ProcessError("failed");
    if (values.length === 1 && values[0] === "skip") return null;
    if (values.length !== VERIFIED_STAT_KEYS.length ||
      values.some((value) => !/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(Number(value)))) {
      throw new Pob2ProcessError("failed");
    }
    return Object.fromEntries(VERIFIED_STAT_KEYS.map((key, i) => [key, Number(values[i])])) as Pob2Deltas;
  });
}

export async function runPob2Process(
  runtime: Pob2Runtime,
  input: Pob2ProcessInput,
  options: { timeoutMs?: number; script?: string; signal?: AbortSignal } = {}
): Promise<(Pob2Deltas | null)[]> {
  if (Buffer.byteLength(input.xml) > MAX_POB2_INPUT_BYTES || Buffer.byteLength(input.upgradeKey) > 1024 ||
      !input.items.length || input.items.length > MAX_POB2_FINALISTS ||
      input.items.some((item) => Buffer.byteLength(item) > MAX_ITEM_BYTES)) {
    throw new Pob2ProcessError("failed");
  }

  const scratch = await mkdtemp(path.join(tmpdir(), "planner-pob2-"));
  try {
    const scriptPath = path.join(scratch, "verify.lua");
    await writeFile(scriptPath, options.script ?? POB2_BRIDGE_SCRIPT, { mode: 0o600 });
    const body = `${MAGIC}\n${frame(input.xml)}${frame(input.upgradeKey)}${input.items.length}\n${input.items.map(frame).join("")}`;
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = execFile(runtime.executable, [scriptPath, scratch], {
        cwd: runtime.cwd,
        env: {
          SystemRoot: process.env.SystemRoot,
          PATH: process.env.PATH,
          HOME: scratch,
          USERPROFILE: scratch,
          TMPDIR: scratch,
          LUA_PATH: runtime.luaPath + ";;",
          LUA_CPATH: (runtime.luaCPath ?? "") + ";;"
        },
        encoding: "utf8",
        timeout: options.timeoutMs ?? TIMEOUT_MS,
        killSignal: "SIGKILL",
        maxBuffer: 256 * 1024,
        windowsHide: true,
        signal: options.signal
      }, (error, output) => {
        if (error) reject(new Pob2ProcessError(error.killed && !options.signal?.aborted ? "timeout" : "failed"));
        else resolve(output);
      });
      child.stdin?.on("error", () => {
        // The process callback reports early exits and launch failures.
      });
      child.stdin?.end(body);
    });
    return decodeOutput(stdout, input.items.length);
  } finally {
    await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
  }
}
