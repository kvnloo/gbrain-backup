import { isDeepStrictEqual } from 'node:util';
import type { Adapter, Check, Scenario } from './types.ts';

export interface Broken { step: string; detail: string }

/** One bug with an open issue: exactly these steps of this scenario break on this engine. */
export interface KnownFailure { scenario: string; engine: string; steps: readonly string[]; issue: number }

export type Outcome =
  | { status: 'pass' }
  | { status: 'fail'; broken: Broken[]; fixed: { step: string; issue: number }[] }
  | { status: 'known failure'; issues: number[]; broken: Broken[] }
  | { status: 'not built'; missing: string[] }
  | { status: 'could not run'; error: string };

const show = (value: unknown) => (typeof value === 'string' ? JSON.stringify(value) : JSON.stringify(value) ?? String(value)).slice(0, 600);

export async function runScenario(adapter: Adapter, scenario: Scenario, known: readonly KnownFailure[] = []): Promise<Outcome> {
  const missing = scenario.needs.filter(need => !adapter.capabilities.has(need));
  if (missing.length) return { status: 'not built', missing };

  const broken: Broken[] = [];
  let checks = 0;
  const check: Check = {
    that(step, holds, detail = '') { checks++; if (!holds) broken.push({ step, detail }); },
    same(step, actual, expected) {
      this.that(step, isDeepStrictEqual(actual, expected), `got ${show(actual)}, expected ${show(expected)}`);
    },
  };
  try {
    const brain = await adapter.open();
    try { await scenario.run(brain, check); } finally { await brain.close(); }
  } catch (error) {
    return { status: 'could not run', error: String((error as Error)?.stack ?? error) };
  }
  if (!checks) return { status: 'could not run', error: 'the scenario checked nothing' };
  return judge(adapter.engine, scenario.id, broken, known);
}

/** A known failure excuses only its own steps, and only while all of them still break. */
export function judge(engine: string, scenario: string, broken: Broken[], known: readonly KnownFailure[]): Outcome {
  const mine = known.filter(k => k.engine === engine && k.scenario === scenario);
  const steps = new Set(broken.map(b => b.step));
  const excused = new Set(mine.flatMap(k => k.steps));
  const fixed = mine.flatMap(k => k.steps.filter(step => !steps.has(step)).map(step => ({ step, issue: k.issue })));
  const surprises = broken.filter(b => !excused.has(b.step));
  if (surprises.length || fixed.length) return { status: 'fail', broken: surprises, fixed };
  if (broken.length) return { status: 'known failure', issues: [...new Set(mine.map(k => k.issue))], broken };
  return { status: 'pass' };
}
