import { afterEach, describe, expect, test, vi } from 'vitest';

const PIECE_LENGTH = 65536;

// The module decides how to copy when it is loaded, so each case loads it again
async function loadCopyInput(without: ('Buffer' | 'TextEncoder')[]) {
  vi.resetModules();

  for (const name of without) {
    vi.stubGlobal(name, undefined);
  }

  const { copyInput } = await import('../src/parser/input.ts');
  vi.unstubAllGlobals();

  return copyInput;
}

function expectSameCodes(codes: Uint16Array, xml: string) {
  const different: number[] = [];

  for (let i = 0; i < xml.length; i++) {
    if (codes[i] !== xml.charCodeAt(i)) {
      different.push(i);
    }
  }

  expect(different).toEqual([]);
  // After the input, the array holds `<`, `"` and `'`, and then zeros. PADDING in input.ts says why.
  expect([...codes.subarray(xml.length, xml.length + 5)]).toEqual([60, 34, 39, 0, 0]);
}

const inputs: [string, string][] = [
  ['an empty string', ''],
  ['short ASCII', '<tv></tv>'],
  ['ASCII longer than one piece', '<title>abc</title>'.repeat(9000)],
  ['a few accented characters in long ASCII', ('a'.repeat(999) + 'é').repeat(200)],
  ['characters of two, three and four bytes', 'aé番😀b'.repeat(40000)],
  ['text that is nearly all outside ASCII', 'привет мир '.repeat(20000)],
  ['dense text first and ASCII later', 'я'.repeat(PIECE_LENGTH) + 'a'.repeat(PIECE_LENGTH * 2)],
  ['ASCII first and dense text later', 'a'.repeat(PIECE_LENGTH * 2) + 'я'.repeat(PIECE_LENGTH)],
  ['a surrogate pair across the end of a piece', 'a'.repeat(PIECE_LENGTH - 1) + '😀' + 'b'.repeat(100)],
  ['a surrogate pair across the end of a sample', 'a'.repeat(2047) + '😀' + 'b'.repeat(PIECE_LENGTH)],
  ['half of a surrogate pair', 'a'.repeat(3000) + '\ud83d' + 'é' + '\ude00' + 'b'.repeat(3000)],
  ['half of a surrogate pair at the end', 'aé\ud83d'],
  ['the replacement character itself', 'a�é'.repeat(1000)],
  ['one character below a whole piece', 'é' + 'a'.repeat(PIECE_LENGTH - 2)],
  ['exactly one piece', 'é' + 'a'.repeat(PIECE_LENGTH - 1)],
  ['one character above a whole piece', 'é' + 'a'.repeat(PIECE_LENGTH)],
  ['every length of ASCII run up to 40', Array.from({ length: 40 }, (_, run) => 'a'.repeat(run) + 'é').join('')],
];

describe('Copying the input into character codes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  describe.each([
    ['with a Buffer', []],
    ['with a TextEncoder and no Buffer', ['Buffer']],
    ['with neither', ['Buffer', 'TextEncoder']],
  ] as [string, ('Buffer' | 'TextEncoder')[]][])('%s', (_, without) => {
    test.each(inputs)('copies %s', async (_name, xml) => {
      const copyInput = await loadCopyInput(without);

      expectSameCodes(copyInput(xml), xml);
    });

    test('copies a small input after a large one, and a large one after a small one', async () => {
      const copyInput = await loadCopyInput(without);
      const large = 'é<a>'.repeat(30000);

      expectSameCodes(copyInput(large), large);
      expectSameCodes(copyInput('<b/>'), '<b/>');
      expectSameCodes(copyInput(large), large);
    });
  });
});
