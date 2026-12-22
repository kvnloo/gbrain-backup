import type { Scenario } from '../types.ts';
import { d1 } from './d1-forgotten.ts';
import { i2 } from './i2-names.ts';
import { v1 } from './v1-hidden-page.ts';
import { w1 } from './w1-read-and-save.ts';

export const SCENARIOS: readonly Scenario[] = [v1, w1, i2, d1];
