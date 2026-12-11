/**
 * Reads the characters from `start` up to `end` as a whole number.
 * Returns NaN when any of them is not a digit.
 */
function digits(text: string, start: number, end: number) {
  let number = 0;
  for (let i = start; i < end; i++) {
    const digit = text.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) {
      return NaN;
    }
    number = number * 10 + digit;
  }
  return number;
}

/**
 * A timestamp must be in the years 1800 to 9999 in UTC, so its year has four digits and
 * starts with at least 18. Anything else is invalid. A TV guide is about the near past
 * and future, and the oldest dates it needs are when a film was made, which is after 1800.
 * The years are checked on the time in UTC, after its timezone is applied.
 */
export const FIRST_YEAR = 1800;
export const LAST_YEAR = 9999;
// A time written in 1799 can be in 1800 in UTC, so the written year may be one less. An
// earlier year cannot reach 1800, and Date.UTC would read years 0 to 99 as 1900 to 1999.
export const FIRST_WRITTEN_YEAR = FIRST_YEAR - 1;
// 1 January 1800 and 1 January 10000, in UTC
export const FIRST_TIME = -5_364_662_400_000;
export const END_TIME = 253_402_300_800_000;

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * True when the fields name a time that exists. A day of 0 is read as the first, as
 * the general approach reads it.
 */
export function isRealTime(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
  seconds: number,
): boolean {
  if (month < 1 || month > 12 || hours > 23 || minutes > 59 || seconds > 59) {
    return false;
  }

  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= (month === 2 && isLeapYear ? 29 : DAYS_IN_MONTH[month - 1]);
}

/**
 * Converts an XMLTV timestamp string to a UTC Date object.
 * @param timestamp The XMLTV timestamp string to convert.
 * @returns A Date object representing the UTC time of the timestamp.
 */
export function xmltvTimestampToUtcDate(timestamp: string) {
  // Almost every timestamp in a real file is written as "YYYYMMDDhhmmss +hhmm",
  // so read that format by position before trying the slower general approach.
  if (timestamp.length === 20 && timestamp.charCodeAt(14) === 32) {
    const sign = timestamp.charCodeAt(15) === 43 ? 1 : timestamp.charCodeAt(15) === 45 ? -1 : NaN;
    const offsetMinutes = sign * (digits(timestamp, 16, 18) * 60 + digits(timestamp, 18, 20));
    const year = digits(timestamp, 0, 4);
    const month = digits(timestamp, 4, 6);
    const day = digits(timestamp, 6, 8);

    const hours = digits(timestamp, 8, 10);
    const minutes = digits(timestamp, 10, 12);
    const seconds = digits(timestamp, 12, 14);

    // Date.UTC reads a month of 00 as December of the year before, so that is left to the
    // general approach, which reads it as January
    if (year >= FIRST_WRITTEN_YEAR && month >= 1 && isRealTime(year, month, day, hours, minutes, seconds)) {
      const time = Date.UTC(year, month - 1, day === 0 ? 1 : day, hours, minutes - offsetMinutes, seconds);

      // A character that is not a digit makes the time NaN, and the general approach takes over.
      if (time === time) {
        return time >= FIRST_TIME && time < END_TIME ? new Date(time) : new Date(NaN);
      }
    }
  }

  return readLooseTimestamp(timestamp);
}

const SPACE = 32;
const PLUS = 43;
const MINUS = 45;
const FULL_STOP = 46;
const DIGIT_0 = 48;
const DIGIT_9 = 57;

const isDigit = (code: number) => code >= DIGIT_0 && code <= DIGIT_9;
const isLetter = (code: number) => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

/**
 * The offsets in minutes of common timezone names. Names that mean more than one zone,
 * such as CST and IST, are left out, so they are read as UTC like any unknown name.
 */
const TIMEZONE_OFFSETS = /* @__PURE__ */ new Map([
  ['UTC', 0],
  ['UT', 0],
  ['GMT', 0],
  ['Z', 0],
  ['WET', 0],
  ['WEST', 60],
  ['BST', 60],
  ['CET', 60],
  ['CEST', 120],
  ['MET', 60],
  ['MEST', 120],
  ['EET', 120],
  ['EEST', 180],
  ['MSK', 180],
  ['SAST', 120],
  ['NST', -210],
  ['NDT', -150],
  ['EST', -300],
  ['EDT', -240],
  ['CDT', -300],
  ['MST', -420],
  ['MDT', -360],
  ['PST', -480],
  ['PDT', -420],
  ['AKST', -540],
  ['AKDT', -480],
  ['HST', -600],
  ['HKT', 480],
  ['SGT', 480],
  ['AWST', 480],
  ['JST', 540],
  ['KST', 540],
  ['ACST', 570],
  ['ACDT', 630],
  ['AEST', 600],
  ['AEDT', 660],
  ['NZST', 720],
  ['NZDT', 780],
]);

/**
 * Reads the minutes of a timezone written as `hhmm`, `hh:mm` or `hh`, which must run up
 * to `end`, the end of the text without the whitespace after it. Returns NaN when the
 * text from `start` is anything else. `hh` is only allowed after a plus, because
 * "1990-07" ends in a minus and two digits.
 */
function readOffsetMinutes(timestamp: string, start: number, end: number, allowHoursOnly: boolean): number {
  const rest = end - start;
  if (rest === 2 && allowHoursOnly) {
    return digits(timestamp, start, start + 2) * 60;
  }
  if (rest === 4) {
    return digits(timestamp, start, start + 2) * 60 + digits(timestamp, start + 2, start + 4);
  }
  if (rest === 5 && timestamp.charCodeAt(start + 2) === 58) {
    return digits(timestamp, start, start + 2) * 60 + digits(timestamp, start + 3, start + 5);
  }

  return NaN;
}

/**
 * Reads every other way a timestamp is written. The DTD allows "YYYYMMDDhhmmss" to stop
 * after the year, month, day, hour or minute, with or without a timezone, and real files
 * also have ISO dates and stray spaces. The digits are read in order as year, month, day,
 * hour, minute and second, and other characters between them are skipped. A missing
 * timezone means UTC. A common timezone name such as "BST" is read as its offset, and
 * any other name as UTC.
 */
function readLooseTimestamp(timestamp: string): Date {
  // year, month, day, hour, minute, second
  const fields = [0, 1, 1, 0, 0, 0];
  let field = 0;
  let digitsInField = 0;
  let value = 0;
  let offsetMinutes = 0;

  // Found once, because a timezone must run to here and the text can have many minuses
  let trimmedEnd = timestamp.length;
  while (trimmedEnd > 0 && timestamp.charCodeAt(trimmedEnd - 1) <= SPACE) {
    trimmedEnd--;
  }

  for (let i = 0; i < timestamp.length; i++) {
    const code = timestamp.charCodeAt(i);

    if (isDigit(code)) {
      if (field > 5) {
        continue;
      }
      value = value * 10 + (code - DIGIT_0);
      digitsInField++;

      // The year has four digits and every other field has two
      if (digitsInField === (field === 0 ? 4 : 2)) {
        fields[field++] = value;
        digitsInField = 0;
        value = 0;
      }
    } else if (code === FULL_STOP) {
      // Skip a fraction of a second
      while (isDigit(timestamp.charCodeAt(i + 1))) {
        i++;
      }
    } else if (code === PLUS || code === MINUS) {
      const minutes = readOffsetMinutes(timestamp, i + 1, trimmedEnd, code === PLUS);

      // A minus that is not followed by a timezone separates the parts of an ISO date
      if (minutes === minutes) {
        offsetMinutes = code === PLUS ? minutes : -minutes;
        break;
      }
    } else if (isLetter(code)) {
      let end = i + 1;
      while (isLetter(timestamp.charCodeAt(end))) {
        end++;
      }

      // The T of an ISO date is not a timezone, and the digits after it are read on
      const minutes = TIMEZONE_OFFSETS.get(timestamp.slice(i, end).toUpperCase());
      if (minutes !== undefined) {
        offsetMinutes = minutes;
        break;
      }
      i = end - 1;
    }
  }

  // Without a whole year there is no date
  if (field === 0) {
    return new Date(NaN);
  }

  const [year, givenMonth, day, hours, minutes, seconds] = fields;
  const month = givenMonth === 0 ? 1 : givenMonth;

  // A field that is out of range, such as month 13 or 30 February, gives an invalid Date
  if (year < FIRST_WRITTEN_YEAR || !isRealTime(year, month, day, hours, minutes, seconds)) {
    return new Date(NaN);
  }

  const time = Date.UTC(year, month - 1, day === 0 ? 1 : day, hours, minutes - offsetMinutes, seconds);
  return new Date(time >= FIRST_TIME && time < END_TIME ? time : NaN);
}

/**
 * Converts a UTC Date object to an XMLTV timestamp string.
 * @param date The Date object to convert.
 * @returns An XMLTV timestamp string representing the UTC time of the date.
 */
export function dateToXmltvUtcTimestamp(date: Date) {
  const padZeroes = (num: number) => (num < 10 ? `0${num}` : num.toString());

  // The writer only passes dates in the years 1800 to 9999, which have four digits
  const year = date.getUTCFullYear().toString();
  const month = padZeroes(date.getUTCMonth() + 1);
  const day = padZeroes(date.getUTCDate());
  const hours = padZeroes(date.getUTCHours());
  const minutes = padZeroes(date.getUTCMinutes());
  const seconds = padZeroes(date.getUTCSeconds());

  return `${year}${month}${day}${hours}${minutes}${seconds} +0000`;
}
