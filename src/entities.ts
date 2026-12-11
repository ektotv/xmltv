// The XML entity decoder from Eksml (https://github.com/evoactivity/eksml), copied here so
// this package has no runtime dependencies.

const HASH = 35; // #
const AMPERSAND = 38; // &
const DIGIT_0 = 48; // 0
const SEMICOLON = 59; // ;
const LOWER_A = 97; // a
const LOWER_G = 103; // g
const LOWER_L = 108; // l
const LOWER_M = 109; // m
const LOWER_O = 111; // o
const LOWER_P = 112; // p
const LOWER_Q = 113; // q
const LOWER_S = 115; // s
const LOWER_T = 116; // t
const LOWER_U = 117; // u
const LOWER_X = 120; // x

const REPLACEMENT_CHARACTER = '\uFFFD';
const MAX_CODE_POINT = 0x10ffff;

/**
 * Decode the entity references that XML defines without a DTD: `&amp;`,
 * `&lt;`, `&gt;`, `&quot;`, `&apos;`, and decimal (`&#169;`) and hex
 * (`&#xA9;`) character references.
 *
 * Anything else that starts with `&` is left unchanged, including unknown
 * names such as `&nbsp;` and references without a closing `;`. A character
 * reference to a code point that is not a valid Unicode scalar value is
 * replaced with U+FFFD.
 *
 * Every character is read a bounded number of times, so the time taken is
 * linear in the length of the input whatever it contains.
 *
 * Names are matched by comparing character codes, which measured faster
 * than `startsWith` on text with many references.
 */
export function decodeXmlEntities(input: string): string {
  let amp = input.indexOf('&');
  if (amp === -1) {
    return input;
  }

  let out = '';
  let last = 0;

  do {
    // Stays empty when the text at `amp` is not a reference
    let replacement = '';
    // Index after the reference when it is decoded, or the index to search
    // for the next `&` from when it is not
    let next = amp + 1;
    const first = input.charCodeAt(next);

    if (first === HASH) {
      let index = amp + 2;
      let codePoint = 0;
      let digitsStart = index;

      // Setting bit 5 turns X into x and leaves x unchanged
      if ((input.charCodeAt(index) | 0x20) === LOWER_X) {
        digitsStart = ++index;

        for (; ; index++) {
          const char = input.charCodeAt(index);
          let digit = char - DIGIT_0;

          if (!(digit >= 0 && digit <= 9)) {
            // Setting bit 5 turns A-F into a-f and leaves a-f unchanged
            digit = (char | 0x20) - LOWER_A + 10;
            if (digit < 10 || digit > 15) {
              break;
            }
          }

          // Stop growing past the largest code point, so a long run of
          // digits cannot lose precision
          if (codePoint <= MAX_CODE_POINT) {
            codePoint = codePoint * 16 + digit;
          }
        }
      } else {
        for (; ; index++) {
          const digit = input.charCodeAt(index) - DIGIT_0;
          if (!(digit >= 0 && digit <= 9)) {
            break;
          }
          if (codePoint <= MAX_CODE_POINT) {
            codePoint = codePoint * 10 + digit;
          }
        }
      }

      if (index > digitsStart && input.charCodeAt(index) === SEMICOLON) {
        // Code points 1 to 0xD7FF are always valid and fit in one UTF-16
        // unit. Almost every reference in real text is in that range.
        if ((codePoint - 1) >>> 0 < 0xd7ff) {
          replacement = String.fromCharCode(codePoint);
        } else if (codePoint === 0 || codePoint > MAX_CODE_POINT || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
          replacement = REPLACEMENT_CHARACTER;
        } else {
          replacement = String.fromCodePoint(codePoint);
        }
        next = index + 1;
      } else {
        // The digits just read hold no `&`, so the search can skip them
        next = index;
      }
    } else if (first === LOWER_L || first === LOWER_G) {
      if (input.charCodeAt(amp + 2) === LOWER_T && input.charCodeAt(amp + 3) === SEMICOLON) {
        replacement = first === LOWER_L ? '<' : '>';
        next = amp + 4;
      }
    } else if (first === LOWER_A) {
      const second = input.charCodeAt(amp + 2);

      if (second === LOWER_M) {
        if (input.charCodeAt(amp + 3) === LOWER_P && input.charCodeAt(amp + 4) === SEMICOLON) {
          replacement = '&';
          next = amp + 5;
        }
      } else if (
        second === LOWER_P &&
        input.charCodeAt(amp + 3) === LOWER_O &&
        input.charCodeAt(amp + 4) === LOWER_S &&
        input.charCodeAt(amp + 5) === SEMICOLON
      ) {
        replacement = "'";
        next = amp + 6;
      }
    } else if (first === LOWER_Q) {
      if (
        input.charCodeAt(amp + 2) === LOWER_U &&
        input.charCodeAt(amp + 3) === LOWER_O &&
        input.charCodeAt(amp + 4) === LOWER_T &&
        input.charCodeAt(amp + 5) === SEMICOLON
      ) {
        replacement = '"';
        next = amp + 6;
      }
    }

    if (replacement !== '') {
      if (last < amp) {
        out += input.substring(last, amp);
      }
      out += replacement;
      last = next;
    }

    // References often follow each other directly, and checking one
    // character is cheaper than a search
    amp = input.charCodeAt(next) === AMPERSAND ? next : input.indexOf('&', next);
  } while (amp !== -1);

  return last === 0 ? input : out + input.substring(last);
}
