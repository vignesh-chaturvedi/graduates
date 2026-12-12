import { describe, expect, it } from 'vitest';
import {
  PRACTICE_EVERY_MS,
  PRACTICE_FULL_EVERY_MS,
  PRACTICE_WINDOW_SEC,
  SETTLE_DELAY_SEC,
  SETTLE_GIVE_UP_SEC,
  practiceScanDue,
  practiceWindow,
} from '../src/classes';

const NOW_MS = 1_797_000_000_000;
const NOW = NOW_MS / 1000;

describe('practice scan schedule', () => {
  it('starts with a full scan', () => {
    expect(practiceScanDue({ lastRunMs: 0, lastFullMs: 0, more: null }, NOW_MS)).toBe('full');
  });

  it('waits between scans when the last one found nothing more', () => {
    const s = { lastRunMs: NOW_MS - 30_000, lastFullMs: NOW_MS - 30_000, more: null };
    expect(practiceScanDue(s, NOW_MS)).toBeNull();
    expect(practiceScanDue(s, NOW_MS - 30_000 + PRACTICE_EVERY_MS)).toBe('recent');
  });

  it('runs a full scan once an hour', () => {
    const s = { lastRunMs: NOW_MS - 1000, lastFullMs: NOW_MS - PRACTICE_FULL_EVERY_MS, more: null };
    expect(practiceScanDue(s, NOW_MS)).toBe('full');
  });

  it('runs again on the next tick after a full batch, at the same scope', () => {
    const recent = { lastRunMs: NOW_MS - 30_000, lastFullMs: NOW_MS - 600_000, more: 'recent' as const };
    expect(practiceScanDue(recent, NOW_MS)).toBe('recent');
    const full = { lastRunMs: NOW_MS - 30_000, lastFullMs: NOW_MS - 30_000, more: 'full' as const };
    expect(practiceScanDue(full, NOW_MS)).toBe('full');
  });

  it('scans at most once every five minutes in a day without backlog', () => {
    const s = { lastRunMs: 0, lastFullMs: 0, more: null };
    let scans = 0;
    let full = 0;
    for (let t = NOW_MS; t < NOW_MS + 86_400_000; t += 30_000) {
      const scope = practiceScanDue(s, t);
      if (!scope) continue;
      scans += 1;
      s.lastRunMs = t;
      if (scope === 'full') {
        full += 1;
        s.lastFullMs = t;
      }
    }
    expect(scans).toBe(86_400_000 / PRACTICE_EVERY_MS);
    expect(full).toBe(86_400_000 / PRACTICE_FULL_EVERY_MS);
  });
});

describe('practice window', () => {
  it('reads the whole 72 hours in a full scan', () => {
    expect(practiceWindow(NOW, 'full')).toEqual({ from: NOW - PRACTICE_WINDOW_SEC, to: NOW - 86_400 - SETTLE_DELAY_SEC });
  });

  it('reads only the newest hours in a recent scan, covering every card still retrying', () => {
    const { from, to } = practiceWindow(NOW, 'recent');
    expect(to).toBe(NOW - 86_400 - SETTLE_DELAY_SEC);
    // A card is void once T0 + 24 h + SETTLE_GIVE_UP_SEC has passed; an hour of slack covers the retry spacing.
    expect(from).toBeLessThanOrEqual(NOW - 86_400 - SETTLE_GIVE_UP_SEC - 3600);
    expect(to - from).toBeLessThan(4 * 3600);
  });
});
