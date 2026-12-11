import { describe, expect, test } from 'vitest';
import { dateToXmltvUtcTimestamp, xmltvTimestampToUtcDate } from '../src/utils.ts';

describe('dateToXmltvUtcTimestamp', () => {
  test('should return a valid xmltv UTC timestamp', () => {
    const date = new Date('2022-01-01T00:00:00Z');
    const expected = '20220101000000 +0000';
    const result = dateToXmltvUtcTimestamp(date);
    expect(result).toEqual(expected);
  });
});

describe('xmltvTimestampToUtcDate', () => {
  test('should return a valid UTC date', () => {
    const timestamp = '20220101000000 +0000';
    const expected = new Date('2022-01-01T00:00:00Z');
    const result = xmltvTimestampToUtcDate(timestamp);
    expect(result).toEqual(expected);
  });

  test('should handle positive timezones', () => {
    const timestamp = '20220101000000 +0100';
    const expected = new Date('2021-12-31T23:00:00Z');
    const result = xmltvTimestampToUtcDate(timestamp);
    expect(result).toEqual(expected);
  });

  test('should handle negative timezones ', () => {
    const timestamp = '20220101000000 -0400';
    const expected = new Date('2022-01-01T04:00:00Z');
    const result = xmltvTimestampToUtcDate(timestamp);
    expect(result).toEqual(expected);
  });

  test('should handle misformatted timestamps ', () => {
    const timestamp = '2022 01 01 000000    -0400';
    const expected = new Date('2022-01-01T04:00:00Z');
    const result = xmltvTimestampToUtcDate(timestamp);
    expect(result).toEqual(expected);
  });

  test('should handle iso formatted timestamps without spaces ', () => {
    const timestamp = '2022-01-01T00:00:00.000-0400';
    const expected = new Date('2022-01-01T04:00:00Z');
    const result = xmltvTimestampToUtcDate(timestamp);
    expect(result).toEqual(expected);
  });

  test('should handle iso formatted timestamps with Z timezone', () => {
    const timestamp = '2022-01-01T00:00:00.000Z';
    const expected = new Date('2022-01-01T00:00:00Z');
    const result = xmltvTimestampToUtcDate(timestamp);
    expect(result).toEqual(expected);
  });

  test.each([
    ['20220101123456 +0000', '2022-01-01T12:34:56Z'],
    ['20220101003000 +0530', '2021-12-31T19:00:00Z'],
    ['20221231233000 -0130', '2023-01-01T01:00:00Z'],
    ['20240229000000 +0000', '2024-02-29T00:00:00Z'],
  ])('reads the standard format %s', (timestamp, expected) => {
    expect(xmltvTimestampToUtcDate(timestamp)).toEqual(new Date(expected));
  });

  test('reads a timestamp that is 20 characters long but not in the standard format', () => {
    expect(xmltvTimestampToUtcDate('2022-01-01T00:00:00Z')).toEqual(new Date('2022-01-01T00:00:00Z'));
  });

  // The DTD lets a timestamp stop after the year, month, day, hour or minute
  test.each([
    ['1990', '1990-01-01T00:00:00Z'],
    ['199007', '1990-07-01T00:00:00Z'],
    ['19900715', '1990-07-15T00:00:00Z'],
    ['1990071512', '1990-07-15T12:00:00Z'],
    ['199007151230', '1990-07-15T12:30:00Z'],
    ['19900715123045', '1990-07-15T12:30:45Z'],
  ])('reads the shortened timestamp %s as UTC', (timestamp, expected) => {
    expect(xmltvTimestampToUtcDate(timestamp)).toEqual(new Date(expected));
  });

  test.each([
    ['1990 +0100', '1989-12-31T23:00:00Z'],
    ['199007 +0200', '1990-06-30T22:00:00Z'],
    ['19900715 -0800', '1990-07-15T08:00:00Z'],
    ['1990071512 +0100', '1990-07-15T11:00:00Z'],
    ['199007151230 -0530', '1990-07-15T18:00:00Z'],
    ['19900715123045+0100', '1990-07-15T11:30:45Z'],
    ['19900715123045  +0100', '1990-07-15T11:30:45Z'],
    ['19900715123045 +01:00', '1990-07-15T11:30:45Z'],
    ['19900715123045 +01', '1990-07-15T11:30:45Z'],
  ])('applies the timezone of the shortened or unusual timestamp %s', (timestamp, expected) => {
    expect(xmltvTimestampToUtcDate(timestamp)).toEqual(new Date(expected));
  });

  test.each([
    ['19900715123045 UTC', '1990-07-15T12:30:45Z'],
    ['19900715123045 GMT', '1990-07-15T12:30:45Z'],
    ['19900715123045Z', '1990-07-15T12:30:45Z'],
    ['200007281733 BST', '2000-07-28T16:33:00Z'],
    ['19900715123045 bst', '1990-07-15T11:30:45Z'],
    ['1990 EST', '1990-01-01T05:00:00Z'],
    ['19900715123045 PDT', '1990-07-15T19:30:45Z'],
    ['19900715123045 CEST', '1990-07-15T10:30:45Z'],
    ['19900715123045 ACST', '1990-07-15T03:00:45Z'],
    ['19900715123045 NST', '1990-07-15T16:00:45Z'],
  ])('reads the timezone name in %s as its offset', (timestamp, expected) => {
    expect(xmltvTimestampToUtcDate(timestamp)).toEqual(new Date(expected));
  });

  test.each([
    ['19900715123045 CST', '1990-07-15T12:30:45Z'],
    ['19900715123045 IST', '1990-07-15T12:30:45Z'],
    ['19900715123045 XYZ', '1990-07-15T12:30:45Z'],
  ])('reads the ambiguous or unknown timezone name in %s as UTC', (timestamp, expected) => {
    expect(xmltvTimestampToUtcDate(timestamp)).toEqual(new Date(expected));
  });

  test('reads the T of an ISO date as a separator and not as a timezone', () => {
    expect(xmltvTimestampToUtcDate('1990-07-15T12:30:45')).toEqual(new Date('1990-07-15T12:30:45Z'));
  });

  test.each([
    ['1990-07-15', '1990-07-15T00:00:00Z'],
    ['1990-07', '1990-07-01T00:00:00Z'],
    ['1990-07-15T12:30:45-04:00', '1990-07-15T16:30:45Z'],
    ['1990-07-15T12:30:45.250+0100', '1990-07-15T11:30:45Z'],
    [' 1990 ', '1990-01-01T00:00:00Z'],
  ])('reads the ISO date or padded value %s', (timestamp, expected) => {
    expect(xmltvTimestampToUtcDate(timestamp)).toEqual(new Date(expected));
  });

  test('ignores a field that is cut short and digits after the seconds', () => {
    expect(xmltvTimestampToUtcDate('1990071512304')).toEqual(new Date('1990-07-15T12:30:00Z'));
    expect(xmltvTimestampToUtcDate('199007151230451')).toEqual(new Date('1990-07-15T12:30:45Z'));
  });

  test('reads a month or day of 00 as the first', () => {
    expect(xmltvTimestampToUtcDate('19900000')).toEqual(new Date('1990-01-01T00:00:00Z'));
  });

  test.each(['0000', '00960229', '17991231', '1799', '0999-06-15'])(
    'returns an invalid Date for %s, which is before 1800',
    (timestamp) => {
      expect(xmltvTimestampToUtcDate(timestamp).getTime()).toBeNaN();
    },
  );

  test.each([
    ['20221301', 'month 13'],
    ['20220230', '30 February'],
    ['20230229', '29 February outside a leap year'],
    ['19000229', '29 February in 1900'],
    ['00990229', '29 February in year 99'],
    ['2022010124', 'hour 24'],
    ['202201010060', 'minute 60'],
    ['20220101000060', 'second 60'],
    ['20221301000000 +0000', 'month 13 in the usual format'],
    ['20220431000000 +0100', '31 April in the usual format'],
  ])('returns an invalid Date for %s, which has %s', (timestamp) => {
    expect(xmltvTimestampToUtcDate(timestamp).getTime()).toBeNaN();
  });

  test.each([
    ['99991231235959 -0100', 'year 10000 in UTC'],
    ['99991231235959 -01:00', 'year 10000 in UTC, read by the general approach'],
    ['18000101003000 +0100', 'year 1799 in UTC'],
    ['1800-01-01T00:30:00+01:00', 'year 1799 in UTC, read by the general approach'],
  ])('returns an invalid Date for %s, which is in %s', (timestamp) => {
    expect(xmltvTimestampToUtcDate(timestamp).getTime()).toBeNaN();
  });

  test('reads a time written in 1799 that is in 1800 in UTC', () => {
    expect(xmltvTimestampToUtcDate('17991231233000 -0100')).toEqual(new Date('1800-01-01T00:30:00Z'));
    expect(xmltvTimestampToUtcDate('1799-12-31T23:30:00-01:00')).toEqual(new Date('1800-01-01T00:30:00Z'));
    expect(xmltvTimestampToUtcDate('17991231233000 +0000').getTime()).toBeNaN();
  });

  test('reads the first and last times in the years 1800 to 9999 in UTC', () => {
    expect(xmltvTimestampToUtcDate('99991231235959 +0000')).toEqual(new Date('9999-12-31T23:59:59Z'));
    expect(xmltvTimestampToUtcDate('18000101010000 +0100')).toEqual(new Date('1800-01-01T00:00:00Z'));
    expect(xmltvTimestampToUtcDate('1800')).toEqual(new Date('1800-01-01T00:00:00Z'));
  });

  test('reads 29 February in a leap year', () => {
    expect(xmltvTimestampToUtcDate('20240229000000 +0000')).toEqual(new Date('2024-02-29T00:00:00Z'));
    expect(xmltvTimestampToUtcDate('20000229')).toEqual(new Date('2000-02-29T00:00:00Z'));
  });

  test('returns an invalid Date when there is no whole year', () => {
    expect(xmltvTimestampToUtcDate('19').getTime()).toBeNaN();
    expect(xmltvTimestampToUtcDate('soon').getTime()).toBeNaN();
  });
});
