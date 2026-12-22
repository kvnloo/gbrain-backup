/**
 * The storage correctness contract: what any GBrain storage engine must do.
 *
 * Scenarios see an engine only through this file. An adapter fills it in from
 * the engine's public surface (CLI, MCP and the page files) and never from its
 * tables. Retiring an engine removes its adapter; the scenarios stay.
 */

/** Alice may read what names her as a reader. Bob is a member nothing names. */
export type Caller = 'alice' | 'bob';

export interface Answer {
  ok: boolean;
  /** Machine-readable refusal code, null on success. */
  code: string | null;
  data: any;
  /** Everything the caller received, unparsed. Leaks are searched for here. */
  text: string;
}

export interface Tool { name: string; readOnly: boolean }

/** A page as the owner holds it on the host, with nothing hidden. */
export interface OwnerPage { text: string; facts: string[]; tags: string[] }

export interface Brain {
  tools(caller: Caller): Promise<Tool[]>;
  call(caller: Caller, tool: string, args: Record<string, unknown>): Promise<Answer>;
  /** The routes this engine offers for replacing a whole page. */
  saveRoutes: readonly string[];
  save(caller: Caller, route: string, page: { slug: string; content: string; revision: string }): Promise<Answer>;

  ownerPage(slug: string): Promise<OwnerPage | null>;
  ownerCall(tool: string, args: Record<string, unknown>): Promise<Answer>;

  writeFile(path: string, bytes: string): Promise<void>;
  readFile(path: string): Promise<string | null>;
  /** Import the page files, extraction included, and wait until nothing is pending. */
  sync(): Promise<void>;
  /** The engine's own nightly maintenance. */
  maintain(): Promise<void>;
  /** Keep a folder's pages to these readers. */
  addFolderRule(prefix: string, readers: Caller[]): Promise<void>;
  close(): Promise<void>;
}

export type Capability = 'members' | 'folder-rules' | 'file-sync' | 'extraction' | 'maintenance';

export interface Adapter {
  engine: string;
  version: string;
  /** A capability that is absent makes the scenarios that need it `not built`. */
  capabilities: ReadonlySet<Capability>;
  open(): Promise<Brain>;
}

export interface Scenario {
  id: string;
  promise: 'visibility' | 'lossless writes' | 'stable identity' | 'durable withdrawal';
  title: string;
  core: boolean;
  needs: readonly Capability[];
  run(brain: Brain, check: Check): Promise<void>;
}

/** Records every broken expectation instead of stopping at the first one. */
export interface Check {
  that(step: string, holds: boolean, detail?: string): void;
  same(step: string, actual: unknown, expected: unknown): void;
}
