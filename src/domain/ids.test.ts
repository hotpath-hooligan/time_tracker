import { describe, expect, it } from 'vitest';
import { dayTaskIdFor, labelIdFor, MAX_LABEL_LENGTH } from './ids';

describe('deterministic ids (FR-11.6)', () => {
  it('gives labels that differ only by case or surrounding spaces the same id', () => {
    expect(labelIdFor('learn_french')).toBe('lbl:learn_french');
    expect(labelIdFor('  Learn_French ')).toBe(labelIdFor('learn_french'));
    expect(labelIdFor('deep_work')).not.toBe(labelIdFor('learn_french'));
  });

  it('builds day task ids from the date and routine task', () => {
    expect(dayTaskIdFor('2026-12-11', 'abc')).toBe('2026-12-11:abc');
  });

  it('keeps ids within the server limit of 200 characters', () => {
    expect(labelIdFor('x'.repeat(MAX_LABEL_LENGTH)).length).toBeLessThanOrEqual(200);
    expect(dayTaskIdFor('2026-12-11', crypto.randomUUID()).length).toBeLessThanOrEqual(200);
  });
});
