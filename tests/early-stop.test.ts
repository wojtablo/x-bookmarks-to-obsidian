import { describe, expect, it } from 'vitest';
import { filterNew } from '../src/early-stop.js';

describe('filterNew', () => {
  const known = new Set(['k1', 'k2', 'k3', 'k4']);
  const isKnown = (id: string) => known.has(id);

  it('collects unknown IDs from the top of the list', () => {
    const result = filterNew(['n1', 'n2', 'k1', 'k2', 'k3'], isKnown);
    expect(result.newIds).toEqual(['n1', 'n2']);
    expect(result.stop).toBe(true);
  });

  it('stops only after 3 consecutive known IDs', () => {
    // Known IDs interleaved with new ones must not trigger the stop.
    const result = filterNew(['k1', 'n1', 'k2', 'k3', 'n2', 'k1', 'k2', 'k3'], isKnown);
    expect(result.newIds).toEqual(['n1', 'n2']);
    expect(result.stop).toBe(true);
  });

  it('does not stop when fewer than 3 consecutive known IDs are seen', () => {
    const result = filterNew(['n1', 'k1', 'k2', 'n2'], isKnown);
    expect(result.newIds).toEqual(['n1', 'n2']);
    expect(result.stop).toBe(false);
  });

  it('returns everything as new for an empty state (backfill case)', () => {
    const result = filterNew(['n1', 'n2', 'n3'], () => false);
    expect(result.newIds).toEqual(['n1', 'n2', 'n3']);
    expect(result.stop).toBe(false);
  });
});
