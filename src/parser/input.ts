import { DOUBLE_QUOTE, LESS_THAN, SINGLE_QUOTE } from './characters.ts';

/**
 * Copies the input string into a `Uint16Array` of its character codes. The parser reads
 * the codes from the array, which is several times faster than calling string methods.
 */

// The array is this much longer than the input. The first three extra entries are `<`,
// `"` and `'`, so a loop that searches for one of them always finds it and needs no
// length check. The rest are zeros, which match nothing, so code that reads a fixed
// number of entries ahead (20 for a timestamp) can do so near the end of the input.
const PADDING = 64;

export const EMPTY_INPUT = new Uint16Array(0);

// A Buffer copies the string much faster than a loop does. The bytes it writes are only
// the same as the character codes on a little endian machine.
const hasBuffer = typeof Buffer === 'function' && new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;

// A small input is copied into memory that is kept between parses, which saves an allocation
const SMALL_INPUT = 16384;
const smallCodes = new Uint16Array(SMALL_INPUT + PADDING);
let smallBytes: Buffer | undefined;

// Returns the character codes of `xml`, followed by the padding
export function copyInput(xml: string): Uint16Array {
  const length = xml.length;
  let codes: Uint16Array;

  if (hasBuffer && length <= SMALL_INPUT) {
    smallBytes ??= Buffer.from(smallCodes.buffer);
    smallBytes.write(xml, 0, 'utf16le');
    smallBytes.fill(0, length * 2, (length + PADDING) * 2);
    codes = smallCodes;
  } else if (hasBuffer) {
    const bytes = Buffer.allocUnsafeSlow((length + PADDING) * 2);
    bytes.write(xml, 0, 'utf16le');
    bytes.fill(0, length * 2);
    codes = new Uint16Array(bytes.buffer, bytes.byteOffset, length + PADDING);
  } else {
    codes = new Uint16Array(length + PADDING);
    const bytes = new Uint8Array(encoder === null ? 0 : length);

    // Input that is all ASCII has the same bytes in UTF-8 as it has character codes,
    // and the encoder writes those much faster than the loop does
    if (encoder !== null && encoder.encodeInto(xml, bytes).read === length) {
      codes.set(bytes);
    } else {
      for (let i = 0; i < length; i++) {
        codes[i] = xml.charCodeAt(i);
      }
    }
  }

  codes[length] = LESS_THAN;
  codes[length + 1] = DOUBLE_QUOTE;
  codes[length + 2] = SINGLE_QUOTE;

  return codes;
}
