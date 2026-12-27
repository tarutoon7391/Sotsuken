// 表示整形の単体テスト（vitest の動作確認を兼ねる）
import { describe, it, expect } from 'vitest';
import {
  formatDuration, formatBytes, formatJoinCode, formatBoardDate, formatDateRange,
} from '../components/shared/format';

describe('formatDuration', () => {
  it('1時間未満は m:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65)).toBe('1:05');
  });
  it('1時間以上は h:mm:ss', () => {
    expect(formatDuration(3661)).toBe('1:01:01');
  });
  it('不正値は 0:00', () => {
    expect(formatDuration(-5)).toBe('0:00');
    expect(formatDuration('x')).toBe('0:00');
  });
});

describe('formatBytes', () => {
  it('単位を切り替える', () => {
    expect(formatBytes(512)).toBe('512B');
    expect(formatBytes(2048)).toBe('2KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0MB');
  });
});

describe('formatJoinCode', () => {
  it('8桁ならハイフンを入れる', () => {
    expect(formatJoinCode('ABCD2345')).toBe('ABCD-2345');
    expect(formatJoinCode('ABC')).toBe('ABC');
  });
});

describe('formatBoardDate', () => {
  it('日本時間の日付と曜日を出す（UTC では前日でも日本時間で数える）', () => {
    // UTC 12/26 15:30 = 日本時間 12/27 00:30（日曜）
    expect(formatBoardDate(new Date('2026-12-26T15:30:00Z'))).toBe('12月27日（日）');
    expect(formatBoardDate(new Date('2026-12-26T03:00:00Z'))).toBe('12月26日（土）');
  });
});

describe('formatDateRange', () => {
  it('同じ日なら終了は時刻だけ', () => {
    // UTC 01:00〜02:30 = 日本時間 10:00〜11:30
    expect(formatDateRange('2026-12-23T01:00:00Z', '2026-12-23T02:30:00Z')).toBe('12/23(水) 10:00〜11:30');
  });
  it('日をまたぐなら終了にも日付を付ける', () => {
    // 日本時間 12/23 23:30〜12/24 00:30
    expect(formatDateRange('2026-12-23T14:30:00Z', '2026-12-23T15:30:00Z')).toBe('12/23(水) 23:30〜12/24(木) 00:30');
  });
  it('片方が無いときは、ある方だけ出す', () => {
    expect(formatDateRange('2026-12-23T01:00:00Z', null)).toBe('12/23(水) 10:00');
    expect(formatDateRange(null, null)).toBe('');
  });
});
