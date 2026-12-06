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

// How many characters are encoded at a time when there is no Buffer
const PIECE_LENGTH = 65536;

export const EMPTY_INPUT = /* @__PURE__ */ new Uint16Array(0);

// A Buffer copies the string much faster than a loop does. The bytes it writes are only
// the same as the character codes on a little endian machine.
function canCopyWithBuffer(): boolean {
  return typeof Buffer === 'function' && new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
}

function createEncoder(): TextEncoder | null {
  return typeof TextEncoder === 'function' ? new TextEncoder() : null;
}

// A character takes at most three bytes in UTF-8 for each UTF-16 code
function createPieceBytes(): Uint8Array {
  return new Uint8Array(PIECE_LENGTH * 3);
}

function createWordView(bytes: Uint8Array): Uint32Array {
  return new Uint32Array(bytes.buffer);
}

// These calls are marked as having no other effect, so a bundler can leave them out of
// an application that does not parse
const hasBuffer = /* @__PURE__ */ canCopyWithBuffer();
const encoder = /* @__PURE__ */ createEncoder();

// A small input is copied into memory that is kept between parses, which saves an allocation
const SMALL_INPUT = 16384;
const smallCodes = /* @__PURE__ */ new Uint16Array(SMALL_INPUT + PADDING);
let smallBytes: Buffer | undefined;

const pieceBytes = /* @__PURE__ */ createPieceBytes();
const pieceWords = /* @__PURE__ */ createWordView(pieceBytes);
const HIGH_BITS = 0x80808080;
const REPLACEMENT_CHARACTER = 0xfffd;
// A run of ASCII shorter than this is copied by a loop, which is faster than a call
const SHORT_RUN = 16;
// When the bytes of a sample outnumber its characters by more than one in this many,
// the text has so many characters outside ASCII that the plain loop is faster
const LOOP_ABOVE_ONE_IN = 48;
// How many characters at the start of a piece are encoded first to make that choice
const SAMPLE_LENGTH = 2048;

// Returns the index of the first byte from `from` that is not ASCII, or `end`
function findAsciiEnd(from: number, end: number): number {
  let index = from;

  while (index < end && (index & 3) !== 0 && pieceBytes[index] < 0x80) {
    index++;
  }

  if ((index & 3) === 0) {
    // Four bytes at a time, where any byte outside ASCII has its high bit set
    let word = index >> 2;
    const lastWord = end >> 2;

    while (word < lastWord && (pieceWords[word] & HIGH_BITS) === 0) {
      word++;
    }

    index = word << 2;

    while (index < end && pieceBytes[index] < 0x80) {
      index++;
    }
  }

  return index;
}

/**
 * Copies the UTF-8 bytes in `pieceBytes` into `codes` as UTF-16 codes, starting at
 * `target`. Runs of ASCII are copied by the engine, and the characters between them
 * are decoded here.
 */
function copyFromUtf8(xml: string, codes: Uint16Array, target: number, byteLength: number): void {
  let source = 0;

  while (source < byteLength) {
    const asciiEnd = findAsciiEnd(source, byteLength);

    if (asciiEnd - source < SHORT_RUN) {
      while (source < asciiEnd) {
        codes[target++] = pieceBytes[source++];
      }
    } else {
      codes.set(pieceBytes.subarray(source, asciiEnd), target);
      target += asciiEnd - source;
      source = asciiEnd;
    }

    while (source < byteLength && pieceBytes[source] >= 0x80) {
      const first = pieceBytes[source];

      if (first < 0xe0) {
        codes[target++] = ((first & 0x1f) << 6) | (pieceBytes[source + 1] & 0x3f);
        source += 2;
      } else if (first < 0xf0) {
        const code = ((first & 0x0f) << 12) | ((pieceBytes[source + 1] & 0x3f) << 6) | (pieceBytes[source + 2] & 0x3f);

        // The encoder writes this for half of a surrogate pair, so take the real code
        codes[target] = code === REPLACEMENT_CHARACTER ? xml.charCodeAt(target) : code;
        target++;
        source += 3;
      } else {
        const codePoint =
          (((first & 0x07) << 18) |
            ((pieceBytes[source + 1] & 0x3f) << 12) |
            ((pieceBytes[source + 2] & 0x3f) << 6) |
            (pieceBytes[source + 3] & 0x3f)) -
          0x10000;

        codes[target++] = 0xd800 | (codePoint >> 10);
        codes[target++] = 0xdc00 | (codePoint & 0x3ff);
        source += 4;
      }
    }
  }
}

/**
 * Copies `xml` into `codes` without a Buffer. The encoder turns a piece of the string
 * into UTF-8 bytes much faster than a loop reads its character codes. ASCII has the
 * same bytes in UTF-8 as it has character codes, so a piece that is all ASCII is copied
 * as it is. A piece with some other characters is copied by `copyFromUtf8`, and a piece
 * that starts with many of them is copied by the loop.
 */
function copyInPieces(xml: string, codes: Uint16Array, textEncoder: TextEncoder): void {
  const length = xml.length;
  let from = 0;

  while (from < length) {
    let to = from + PIECE_LENGTH < length ? from + PIECE_LENGTH : length;

    // Do not cut a surrogate pair in two
    if (to < length && (xml.charCodeAt(to - 1) & 0xfc00) === 0xd800) {
      to--;
    }

    const pieceLength = to - from;
    let sampleEnd = from + SAMPLE_LENGTH;

    if (sampleEnd < to && (xml.charCodeAt(sampleEnd - 1) & 0xfc00) === 0xd800) {
      sampleEnd--;
    }

    if (sampleEnd < to) {
      const sampleBytes = textEncoder.encodeInto(xml.substring(from, sampleEnd), pieceBytes).written;
      const sampleLength = sampleEnd - from;

      if ((sampleBytes - sampleLength) * LOOP_ABOVE_ONE_IN > sampleLength) {
        // The loop is written here and not called as a function. V8 ran a function that
        // was called once for each piece about five times slower.
        for (let i = from; i < to; i++) {
          codes[i] = xml.charCodeAt(i);
        }

        from = to;
        continue;
      }
    }

    const piece = pieceLength === length ? xml : xml.substring(from, to);
    const byteLength = textEncoder.encodeInto(piece, pieceBytes).written;

    if (byteLength === pieceLength) {
      codes.set(pieceBytes.subarray(0, byteLength), from);
    } else {
      copyFromUtf8(xml, codes, from, byteLength);
    }

    from = to;
  }
}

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

    if (encoder === null) {
      for (let i = 0; i < length; i++) {
        codes[i] = xml.charCodeAt(i);
      }
    } else {
      copyInPieces(xml, codes, encoder);
    }
  }

  codes[length] = LESS_THAN;
  codes[length + 1] = DOUBLE_QUOTE;
  codes[length + 2] = SINGLE_QUOTE;

  return codes;
}
