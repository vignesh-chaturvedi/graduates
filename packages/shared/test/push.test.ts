import { describe, expect, it } from 'vitest';
import {
  channelsText,
  clockText,
  inQuietHours,
  isPushToken,
  isTimeZone,
  localMinutes,
  parseChannels,
  quietDelaySec,
} from '../src/push';

const CLASS_ONE = 1_796_907_600; // Thu 10 Dec 2026 13:00 UTC
const QUIET = [23 * 60, 8 * 60] as const;

describe('push channels', () => {
  it('reads stored channels, with defaults for none stored', () => {
    expect(parseChannels(null)).toEqual(['classes', 'prizes']);
    expect(parseChannels('')).toEqual([]);
    expect(parseChannels('reminders,classes,bogus')).toEqual(['classes', 'reminders']);
    expect(channelsText(['prizes', 'classes'])).toBe('classes,prizes');
  });

  it('accepts only Expo push tokens', () => {
    expect(isPushToken('ExponentPushToken[abcDEF123_-xyz]')).toBe(true);
    expect(isPushToken('ExpoPushToken[abcdefgh12]')).toBe(true);
    expect(isPushToken('ExponentPushToken[]')).toBe(false);
    expect(isPushToken('ExponentPushToken[abc def ghi]')).toBe(false);
    expect(isPushToken('fcm:abcdefgh')).toBe(false);
  });
});

describe('local time', () => {
  it('reads the clock in the player time zone, then the offset, then UTC', () => {
    expect(localMinutes(CLASS_ONE, 'UTC', null)).toBe(13 * 60);
    expect(localMinutes(CLASS_ONE, 'Asia/Kolkata', null)).toBe(18 * 60 + 30);
    expect(localMinutes(CLASS_ONE, 'America/Los_Angeles', null)).toBe(5 * 60);
    expect(localMinutes(CLASS_ONE, null, 330)).toBe(18 * 60 + 30);
    expect(localMinutes(CLASS_ONE, 'Mars/Olympus', -480)).toBe(5 * 60);
    expect(localMinutes(CLASS_ONE, null, null)).toBe(13 * 60);
    expect(isTimeZone('Asia/Kolkata')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
  });

  it('finds quiet hours across midnight', () => {
    expect(inQuietHours(23 * 60 + 30, ...QUIET)).toBe(true);
    expect(inQuietHours(7 * 60 + 59, ...QUIET)).toBe(true);
    expect(inQuietHours(8 * 60, ...QUIET)).toBe(false);
    expect(inQuietHours(22 * 60 + 59, ...QUIET)).toBe(false);
    expect(inQuietHours(90, 60, 120)).toBe(true);
    expect(inQuietHours(120, 60, 120)).toBe(false);
    expect(inQuietHours(600, 600, 600)).toBe(false);
  });

  it('delays a push to the end of quiet hours and never drops it', () => {
    expect(quietDelaySec(CLASS_ONE, ...QUIET, 'Asia/Kolkata', null)).toBe(0);
    expect(quietDelaySec(CLASS_ONE, ...QUIET, 'America/Los_Angeles', null)).toBe(3 * 3600);
    // 23:30 in Kolkata is 18:00 UTC: wait until 08:00 local, 8.5 hours.
    expect(quietDelaySec(CLASS_ONE + 5 * 3600, ...QUIET, 'Asia/Kolkata', null)).toBe(8.5 * 3600);
    expect(quietDelaySec(CLASS_ONE + 45, ...QUIET, 'America/Los_Angeles', null)).toBe(3 * 3600 - 45);
    expect(clockText(23 * 60)).toBe('23:00');
    expect(clockText(8 * 60 + 5)).toBe('08:05');
  });
});
