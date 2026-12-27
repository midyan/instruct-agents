import {
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { homedir } from "node:os";

import type { RawEntry, RunRef, RunStore, Turn } from "./interface.js";

type StoredRow = RawEntry & {
  pos: number;
  turn: number;
  receivedAt: string;
};

type RunState = {
  ref: RunRef;
  hash: string;
  rows: StoredRow[];
  keys: Map<string, string>;
  cursors: Map<number, string>;
  launchIndex: string;
};

const hashPayload = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(v) ?? "")
    .digest("hex")
    .slice(0, 16);

const DEFAULT_ROOT = join(homedir(), ".instruct-agents", "runs");

type LeaseData = {
  fence: number;
  pid: number;
  expiresAt: number;
};

/** File-backed {@link RunStore} with cross-process leases (exclusive lock file). */
export class FileRunStore implements RunStore {
  readonly #root: string;
  #runs = new Map<string, RunState>();

  constructor(rootDir: string = DEFAULT_ROOT) {
    this.#root = rootDir;
  }

  get rootDir(): string {
    return this.#root;
  }

  async #ensureRoot(): Promise<void> {
    await mkdir(this.#root, { recursive: true });
  }

  #runDir(runId: string): string {
    return join(this.#root, runId);
  }

  #metaPath(runId: string): string {
    return join(this.#runDir(runId), "meta.json");
  }

  #journalPath(runId: string): string {
    return join(this.#runDir(runId), "journal.jsonl");
  }

  #cursorPath(runId: string): string {
    return join(this.#runDir(runId), "cursors.json");
  }

  #leasePath(runId: string): string {
    return join(this.#runDir(runId), "lease.json");
  }

  #launchKeyPath(launchKey: string): string {
    return join(
      this.#root,
      "_keys",
      `${createHash("sha256").update(launchKey).digest("hex")}.json`,
    );
  }

  async #loadRun(runId: string): Promise<RunState> {
    const cached = this.#runs.get(runId);
    if (cached) {
      return cached;
    }
    const metaRaw = await readFile(this.#metaPath(runId), "utf8");
    const meta = JSON.parse(metaRaw) as {
      ref: RunRef;
      hash: string;
      launchKey: string;
    };
    const rows: StoredRow[] = [];
    const keys = new Map<string, string>();
    try {
      const journal = await readFile(this.#journalPath(runId), "utf8");
      for (const line of journal.split("\n")) {
        if (!line.trim()) {
          continue;
        }
        const row = JSON.parse(line) as StoredRow;
        rows.push(row);
        keys.set(
          `${row.idSpace}\n${row.id}`,
          hashPayload([row.kind, row.payload]),
        );
      }
    } catch {
      // empty journal
    }
    const cursors = new Map<number, string>();
    try {
      const cursorsRaw = await readFile(this.#cursorPath(runId), "utf8");
      const parsed = JSON.parse(cursorsRaw) as Record<string, string>;
      for (const [k, v] of Object.entries(parsed)) {
        cursors.set(Number(k), v);
      }
    } catch {
      // no cursors yet
    }
    const state: RunState = {
      ref: meta.ref,
      hash: meta.hash,
      rows,
      keys,
      cursors,
      launchIndex: meta.launchKey,
    };
    this.#runs.set(runId, state);
    return state;
  }

  async #persistMeta(state: RunState): Promise<void> {
    const dir = this.#runDir(state.ref.runId);
    await mkdir(dir, { recursive: true });
    const tmp = join(dir, `meta.${randomUUID()}.json`);
    await writeFile(
      tmp,
      JSON.stringify({
        ref: state.ref,
        hash: state.hash,
        launchKey: state.launchIndex,
      }),
    );
    await rename(tmp, this.#metaPath(state.ref.runId));
    await mkdir(join(this.#root, "_keys"), { recursive: true });
    const keyTmp = `${this.#launchKeyPath(state.launchIndex)}.${randomUUID()}`;
    await writeFile(keyTmp, JSON.stringify({ runId: state.ref.runId }));
    await rename(keyTmp, this.#launchKeyPath(state.launchIndex));
  }

  async #appendJournal(runId: string, rows: StoredRow[]): Promise<void> {
    if (!rows.length) {
      return;
    }
    const lines = `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`;
    const path = this.#journalPath(runId);
    const fd = await open(path, "a");
    try {
      await fd.write(lines);
    } finally {
      await fd.close();
    }
  }

  async #persistCursors(state: RunState): Promise<void> {
    const obj = Object.fromEntries(state.cursors.entries());
    const tmp = join(
      this.#runDir(state.ref.runId),
      `cursors.${randomUUID()}.json`,
    );
    await writeFile(tmp, JSON.stringify(obj));
    await rename(tmp, this.#cursorPath(state.ref.runId));
  }

  async #tryLease(runId: string, ttlMs: number): Promise<LeaseData | null> {
    const path = this.#leasePath(runId);
    await mkdir(this.#runDir(runId), { recursive: true });
    const now = Date.now();
    try {
      const fence = now;
      const data: LeaseData = {
        fence,
        pid: process.pid,
        expiresAt: now + ttlMs,
      };
      const fd = await open(path, "wx");
      await fd.write(JSON.stringify(data), 0, "utf8");
      await fd.close();
      return data;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") {
        throw error;
      }
    }
    try {
      const existing = JSON.parse(await readFile(path, "utf8")) as LeaseData;
      if (existing.expiresAt > now) {
        return null;
      }
      await rm(path, { force: true });
      return this.#tryLease(runId, ttlMs);
    } catch {
      return null;
    }
  }

  async create(
    ref: RunRef,
    requestHash: string,
  ): Promise<{ created: boolean; ref: RunRef }> {
    await this.#ensureRoot();
    const keyPath = this.#launchKeyPath(ref.launchKey);
    try {
      const existing = JSON.parse(await readFile(keyPath, "utf8")) as {
        runId: string;
      };
      const state = await this.#loadRun(existing.runId);
      if (state.hash !== requestHash) {
        throw new Error(
          `Launch key "${ref.launchKey}" was used for a different request`,
        );
      }
      return { created: false, ref: structuredClone(state.ref) };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (error instanceof Error && !code) {
        throw error;
      }
      if (code !== "ENOENT") {
        throw error;
      }
    }

    const state: RunState = {
      ref: structuredClone(ref),
      hash: requestHash,
      rows: [],
      keys: new Map(),
      cursors: new Map(),
      launchIndex: ref.launchKey,
    };
    this.#runs.set(ref.runId, state);
    await this.#persistMeta(state);
    return { created: true, ref: state.ref };
  }

  async load(
    key: { runId: string } | { launchKey: string },
  ): Promise<RunRef | null> {
    await this.#ensureRoot();
    try {
      if ("runId" in key) {
        const state = await this.#loadRun(key.runId);
        return structuredClone(state.ref);
      }
      const keyPath = this.#launchKeyPath(key.launchKey);
      const { runId } = JSON.parse(await readFile(keyPath, "utf8")) as {
        runId: string;
      };
      return structuredClone((await this.#loadRun(runId)).ref);
    } catch {
      return null;
    }
  }

  async lease(
    runId: string,
    ttlMs: number,
  ): Promise<{
    fence: number;
    renew(): Promise<void>;
    release(): Promise<void>;
  } | null> {
    const acquired = await this.#tryLease(runId, ttlMs);
    if (!acquired) {
      return null;
    }
    const path = this.#leasePath(runId);
    return {
      fence: acquired.fence,
      renew: async () => {
        acquired.expiresAt = Date.now() + ttlMs;
        await writeFile(path, JSON.stringify(acquired));
      },
      release: async () => {
        try {
          const current = JSON.parse(await readFile(path, "utf8")) as LeaseData;
          if (current.fence === acquired.fence && current.pid === process.pid) {
            await rm(path, { force: true });
          }
        } catch {
          // already released
        }
      },
    };
  }

  async saveTurn(runId: string, turn: Turn, fence: number): Promise<void> {
    const lease = await readFile(this.#leasePath(runId), "utf8").catch(
      () => null,
    );
    if (!lease) {
      throw new Error("Stale lease");
    }
    const data = JSON.parse(lease) as LeaseData;
    if (data.fence !== fence) {
      throw new Error("Stale lease");
    }
    const state = await this.#loadRun(runId);
    state.ref.turns[turn.n - 1] = structuredClone(turn);
    await this.#persistMeta(state);
  }

  async append(
    runId: string,
    turn: number,
    entries: RawEntry[],
    o: { fence: number; cursor?: string },
  ): Promise<{ conflicts: string[] }> {
    const lease = await readFile(this.#leasePath(runId), "utf8").catch(
      () => null,
    );
    if (!lease) {
      throw new Error("Stale lease");
    }
    const data = JSON.parse(lease) as LeaseData;
    if (data.fence !== o.fence) {
      throw new Error("Stale lease");
    }
    const state = await this.#loadRun(runId);
    const conflicts: string[] = [];
    const newRows: StoredRow[] = [];
    const receivedAt = new Date().toISOString();
    for (const e of entries) {
      const key = `${e.idSpace}\n${e.id}`;
      const h = hashPayload([e.kind, e.payload]);
      const known = state.keys.get(key);
      if (known !== undefined) {
        if (known !== h) {
          conflicts.push(e.id);
        }
        continue;
      }
      state.keys.set(key, h);
      const row: StoredRow = {
        ...e,
        pos: state.rows.length + 1,
        turn,
        receivedAt,
      };
      state.rows.push(row);
      newRows.push(row);
    }
    if (o.cursor !== undefined) {
      state.cursors.set(turn, o.cursor);
      await this.#persistCursors(state);
    }
    if (newRows.length) {
      await this.#appendJournal(runId, newRows);
    }
    return { conflicts };
  }

  async *read(
    runId: string,
    afterPos = 0,
  ): AsyncIterable<
    StoredRow & { pos: number; turn: number; receivedAt: string }
  > {
    const state = await this.#loadRun(runId);
    yield* state.rows.slice(afterPos);
  }

  async cursor(runId: string, turn: number): Promise<string | undefined> {
    const state = await this.#loadRun(runId);
    return state.cursors.get(turn);
  }

  async *unfinished(): AsyncIterable<RunRef> {
    await this.#ensureRoot();
    let entries: string[];
    try {
      entries = await readdir(this.#root);
    } catch {
      return;
    }
    for (const name of entries) {
      if (name === "_keys") {
        continue;
      }
      try {
        const state = await this.#loadRun(name);
        if (state.ref.turns.some((t) => t.phase !== "ended" || !t.logClosed)) {
          yield structuredClone(state.ref);
        }
      } catch {
        // skip corrupt dirs
      }
    }
  }
}

/** Default on-disk store location for runs. */
export function defaultFileRunStore(rootDir?: string): FileRunStore {
  return new FileRunStore(rootDir);
}
