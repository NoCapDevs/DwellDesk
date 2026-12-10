import { describe, expect, it } from 'vitest';
import { bedLabels, isValidUpiId, parseRoomList, RoomListError } from './property';

describe('parseRoomList', () => {
  it('expands ranges', () => {
    expect(parseRoomList('101-105')).toEqual(['101', '102', '103', '104', '105']);
    expect(parseRoomList('G1 - G3')).toEqual(['G1', 'G2', 'G3']);
    expect(parseRoomList('g8-G10')).toEqual(['g8', 'g9', 'g10']);
  });

  it('keeps zero-padding when both ends have the same width', () => {
    expect(parseRoomList('008-011')).toEqual(['008', '009', '010', '011']);
    expect(parseRoomList('8-10')).toEqual(['8', '9', '10']);
  });

  it('accepts lists and mixes, by comma or new line', () => {
    expect(parseRoomList('101, 103,\n201-202, Terrace')).toEqual([
      '101',
      '103',
      '201',
      '202',
      'Terrace',
    ]);
  });

  it('rejects bad input with plain messages', () => {
    expect(() => parseRoomList('  ')).toThrow('Enter room numbers');
    expect(() => parseRoomList('110-101')).toThrow('goes backwards');
    expect(() => parseRoomList('A1-B5')).toThrow('two different prefixes');
    expect(() => parseRoomList('1-500')).toThrow('at most 200');
    expect(() => parseRoomList('101, 101')).toThrow('listed twice');
    expect(() => parseRoomList('room #5')).toThrow(RoomListError);
    expect(() => parseRoomList('1-150, 201-260')).toThrow('at most 200');
  });
});

describe('bedLabels', () => {
  it('labels beds A, B, C…', () => {
    expect(bedLabels(3)).toEqual(['A', 'B', 'C']);
    expect(bedLabels(12).at(-1)).toBe('L');
  });
  it('rejects out-of-range counts', () => {
    expect(() => bedLabels(0)).toThrow(RoomListError);
    expect(() => bedLabels(13)).toThrow(RoomListError);
    expect(() => bedLabels(1.5)).toThrow(RoomListError);
  });
});

describe('isValidUpiId', () => {
  it('accepts real-looking UPI IDs and rejects others', () => {
    expect(isValidUpiId('sunrisepg@okhdfc')).toBe(true);
    expect(isValidUpiId(' ramesh.k-1@ybl ')).toBe(true);
    expect(isValidUpiId('9876543210@paytm')).toBe(true);
    expect(isValidUpiId('no-at-sign')).toBe(false);
    expect(isValidUpiId('a@b')).toBe(false);
    expect(isValidUpiId('two@@ybl')).toBe(false);
  });
});
