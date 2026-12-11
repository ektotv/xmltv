import { END_TIME, FIRST_TIME, FIRST_WRITTEN_YEAR, isRealTime } from '../utils.ts';
import { DIGIT_0, MINUS, PLUS, SPACE } from './characters.ts';

/**
 * Reads a timestamp from the character codes of the input without making a string.
 * It only reads the form that nearly every timestamp has. For that form it gives the
 * same time as `xmltvTimestampToUtcDate`, and for any other form it returns NaN, so
 * the caller can pass the text to `xmltvTimestampToUtcDate`.
 */

// Made negative by readTwoDigits when it reads a character that is not a digit
let notDigits = 0;

// Reads two characters as a number from 0 to 99
function readTwoDigits(codes: Uint16Array, at: number): number {
  const tens = codes[at] - DIGIT_0;
  const ones = codes[at + 1] - DIGIT_0;
  // One of these is negative when a character is outside 0 to 9
  notDigits |= tens | (9 - tens) | ones | (9 - ones);
  return tens * 10 + ones;
}

// The month most recently read, as year * 12 + month, and the number of days from
// 1 January 1970 to the day before that month starts. Timestamps that follow each other
// are nearly always in the same month.
let lastMonth = -1;
let lastMonthDays = 0;

// Reads the 20 characters from `start` as `YYYYMMDDhhmmss +hhmm` and returns the time in
// milliseconds since 1970. Returns NaN when the characters are in any other form.
export function readUsualTimestamp(codes: Uint16Array, start: number): number {
  const sign = codes[start + 15];

  if (codes[start + 14] !== SPACE || (sign !== PLUS && sign !== MINUS)) {
    return NaN;
  }

  notDigits = 0;
  const year = readTwoDigits(codes, start) * 100 + readTwoDigits(codes, start + 2);
  const month = readTwoDigits(codes, start + 4);
  const day = readTwoDigits(codes, start + 6);
  const hours = readTwoDigits(codes, start + 8);
  const minutes = readTwoDigits(codes, start + 10);
  const seconds = readTwoDigits(codes, start + 12);
  const offset = readTwoDigits(codes, start + 16) * 60 + readTwoDigits(codes, start + 18);

  // A year that is too early, and a field out of range, are left to xmltvTimestampToUtcDate. Every
  // month has 28 days, so only a later day needs the length of its month.
  if (
    notDigits < 0 ||
    year < FIRST_WRITTEN_YEAR ||
    month < 1 ||
    month > 12 ||
    hours > 23 ||
    minutes > 59 ||
    seconds > 59 ||
    (day > 28 && !isRealTime(year, month, day, hours, minutes, seconds))
  ) {
    return NaN;
  }

  if (year * 12 + month !== lastMonth) {
    // Years are counted from 1 March so that the leap day comes last
    const marchYear = month <= 2 ? year - 1 : year;
    const era = Math.floor(marchYear / 400);
    const yearOfEra = marchYear - era * 400;
    const dayOfYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5);

    lastMonth = year * 12 + month;
    lastMonthDays =
      era * 146097 + yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear - 719469;
  }

  const days = lastMonthDays + (day === 0 ? 1 : day);
  const time = (days * 1440 + hours * 60 + minutes + (sign === PLUS ? -offset : offset)) * 60000 + seconds * 1000;

  // A timezone can move a time outside the years 1800 to 9999, and then it is invalid
  return time >= FIRST_TIME && time < END_TIME ? time : NaN;
}
