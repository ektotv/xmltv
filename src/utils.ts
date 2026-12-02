/**
 * Reads the characters from `start` up to `end` as a whole number.
 * Returns NaN when any of them is not a digit.
 */
function digits(text: string, start: number, end: number) {
  let number = 0;
  for (let i = start; i < end; i++) {
    const digit = text.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) return NaN;
    number = number * 10 + digit;
  }
  return number;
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
    const day = digits(timestamp, 6, 8);
    const time = Date.UTC(
      digits(timestamp, 0, 4),
      digits(timestamp, 4, 6) - 1,
      day === 0 ? 1 : day,
      digits(timestamp, 8, 10),
      digits(timestamp, 10, 12) - offsetMinutes,
      digits(timestamp, 12, 14),
    );

    // A character that is not a digit makes the time NaN, and the general approach takes over.
    if (time === time) return new Date(time);
  }

  timestamp = timestamp.replace(/[\s]/g, '');
  let mainPart, timeZone;

  const numberOnlyTimestamp = timestamp.replace(/\D+/g, '');

  if (numberOnlyTimestamp.length <= 8) {
    if (numberOnlyTimestamp.length === 8) {
      const year = parseInt(numberOnlyTimestamp.slice(0, 4), 10);
      const month = parseInt(numberOnlyTimestamp.slice(4, 6), 10) - 1 || 0;
      const day = parseInt(numberOnlyTimestamp.slice(6, 8), 10) || 1;

      return new Date(Date.UTC(year, month, day));
    }

    if (numberOnlyTimestamp.length === 6) {
      const year = parseInt(numberOnlyTimestamp.slice(0, 4), 10);
      const month = parseInt(numberOnlyTimestamp.slice(4, 6), 10) - 1 || 0;

      return new Date(Date.UTC(year, month));
    }

    if (numberOnlyTimestamp.length === 4) {
      return new Date(numberOnlyTimestamp);
    }
  }

  if (timestamp.endsWith('Z')) {
    mainPart = timestamp.slice(0, -1);
    timeZone = null; // No adjustment needed for UTC
  } else {
    mainPart = timestamp.slice(0, -5);
    timeZone = timestamp.slice(-5);
  }

  const cleanTimestamp = mainPart.replace(/[-:Zz]/g, '');

  const year = parseInt(cleanTimestamp.slice(0, 4), 10);
  const month = parseInt(cleanTimestamp.slice(4, 6), 10) - 1 || 0;
  const day = parseInt(cleanTimestamp.slice(6, 8), 10) || 1;
  const hours = parseInt(cleanTimestamp.slice(8, 10), 10) || 0;
  const minutes = parseInt(cleanTimestamp.slice(10, 12), 10) || 0;
  const seconds = parseInt(cleanTimestamp.slice(12, 14), 10) || 0;

  const date = new Date(Date.UTC(year, month, day, hours, minutes, seconds));

  if (timeZone) {
    const offsetSign = timeZone.slice(0, 1);
    const offsetHours = parseInt(timeZone.slice(1, 3), 10);
    const offsetMinutes = parseInt(timeZone.slice(3, 5), 10);
    const totalOffsetMinutes = offsetHours * 60 + offsetMinutes;

    if (offsetSign === '+') {
      date.setUTCMinutes(date.getUTCMinutes() - totalOffsetMinutes);
    } else if (offsetSign === '-') {
      date.setUTCMinutes(date.getUTCMinutes() + totalOffsetMinutes);
    }
  }

  return date;
}

/**
 * Converts a UTC Date object to an XMLTV timestamp string.
 * @param date The Date object to convert.
 * @returns An XMLTV timestamp string representing the UTC time of the date.
 */
export function dateToXmltvUtcTimestamp(date: Date) {
  const padZeroes = (num: number) => (num < 10 ? `0${num}` : num.toString());

  const year = padZeroes(date.getUTCFullYear());
  const month = padZeroes(date.getUTCMonth() + 1);
  const day = padZeroes(date.getUTCDate());
  const hours = padZeroes(date.getUTCHours());
  const minutes = padZeroes(date.getUTCMinutes());
  const seconds = padZeroes(date.getUTCSeconds());

  return `${year}${month}${day}${hours}${minutes}${seconds} +0000`;
}
