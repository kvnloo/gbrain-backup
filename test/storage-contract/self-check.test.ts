/**
 * 1. Protects: every storage contract scenario can be passed, notices each
 *    fault planted for it, and a known failure never hides another one.
 * 2. Fails when: a scenario stops checking something it claims to check, or
 *    the report counts a missing feature or a crashed run as a pass.
 */
import { describe, expect, test } from 'bun:test';
import { FAULTS, model } from './model.ts';
import { judge, runScenario } from './run.ts';
import { SCENARIOS } from './scenarios/index.ts';
import type { Adapter } from './types.ts';

describe('scenarios against the in-memory model', () => {
  for (const scenario of SCENARIOS) {
    test(`${scenario.id} passes when nothing is broken: ${scenario.title}`, async () => {
      expect(await runScenario(model(), scenario)).toEqual({ status: 'pass' });
    });
    const faults = FAULTS[scenario.id as keyof typeof FAULTS] ?? [];
    test(`${scenario.id} has planted faults`, () => { expect(faults.length).toBeGreaterThan(0); });
    for (const fault of faults) {
      test(`${scenario.id} notices: ${fault}`, async () => {
        const outcome = await runScenario(model(fault), scenario);
        expect(outcome.status).toBe('fail');
        if (process.env.STORAGE_CONTRACT_SHOW) console.log(fault, JSON.stringify(outcome, null, 1).slice(0, 900));
      });
    }
  }
});

describe('the report', () => {
  const known = [{ scenario: 'X1', engine: 'e', steps: ['a', 'b'], issue: 1 }];
  const broken = (...steps: string[]) => steps.map(step => ({ step, detail: '' }));

  test('a known failure is not a pass', () => {
    expect(judge('e', 'X1', broken('a', 'b'), known)).toEqual({ status: 'known failure', issues: [1], broken: broken('a', 'b') });
  });
  test('another broken step beside a known failure fails', () => {
    expect(judge('e', 'X1', broken('a', 'b', 'c'), known)).toEqual({ status: 'fail', broken: broken('c'), fixed: [] });
  });
  test('a known failure that starts passing fails until its entry is removed', () => {
    expect(judge('e', 'X1', broken('a'), known)).toEqual({ status: 'fail', broken: [], fixed: [{ step: 'b', issue: 1 }] });
  });
  test('a known failure of one engine excuses no other engine', () => {
    expect(judge('other', 'X1', broken('a'), known).status).toBe('fail');
  });
  test('a missing feature is not built, and a crash or an empty scenario could not run', async () => {
    const bare: Adapter = { ...model(), capabilities: new Set() };
    expect(await runScenario(bare, SCENARIOS[0])).toEqual({ status: 'not built', missing: ['members', 'folder-rules', 'file-sync'] });
    const dead: Adapter = { ...model(), open: async () => { throw new Error('no server'); } };
    expect((await runScenario(dead, SCENARIOS[0])).status).toBe('could not run');
    expect((await runScenario(model(), { ...SCENARIOS[0], run: async () => {} })).status).toBe('could not run');
  });
});
