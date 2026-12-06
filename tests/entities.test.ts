import { describe, expect, test } from 'vitest';
import { decodeXmlEntities } from '../src/entities.ts';

describe('decodeXmlEntities', () => {
  test.each([
    ['a &amp; b', 'a & b'],
    ['&lt;&gt;&quot;&apos;', '<>"\''],
    ['&#169; &#xA9; &#XA9; &#xa9;', '© © © ©'],
    ['&#x1F600;', '\u{1F600}'],
    ['&#00000000065;', 'A'],
    ['&amp;amp;', '&amp;'],
    ['&&amp;&', '&&&'],
    ['&amp;&lt;&#65;&#x42;&gt;', '&<AB>'],
    ['&#xD7FF; &#xE000; &#x10FFFF;', '퟿  \u{10FFFF}'],
    ['&#128;', '\u0080'],
    ['no entities', 'no entities'],
  ])('decodes %s', (input, expected) => {
    expect(decodeXmlEntities(input)).toBe(expected);
  });

  test.each([
    ['&nbsp; &copy;'],
    ['&amp'],
    ['&ampx;'],
    ['&AMP;'],
    ['& lt;'],
    ['&#; &#x; &#xZZ; &#12a;'],
    ['&l; &lx; &ltx &g; &gx;'],
    ['&a; &am; &amx; &ap; &apo; &apox;'],
    ['&q; &qu; &quo; &quox;'],
    ['&#xFFFFFFFFFFFFFFFFFFFFFF'],
  ])('leaves %s unchanged', (input) => {
    expect(decodeXmlEntities(input)).toBe(input);
  });

  test('replaces a reference to an invalid code point with U+FFFD', () => {
    expect(decodeXmlEntities('&#0; &#x110000; &#xD800; &#99999999999;')).toBe('� � � �');
    expect(decodeXmlEntities(`&#x${'F'.repeat(100_000)};`)).toBe('�');
  });

  test('decodes a reference with a very long run of leading zeros', () => {
    expect(decodeXmlEntities(`&#${'0'.repeat(100_000)}65;`)).toBe('A');
    expect(decodeXmlEntities(`&#x${'0'.repeat(100_000)}41;`)).toBe('A');
  });

  test.each([
    ['& repeated, then one ;', '&'.repeat(200_000) + ';'],
    ['&# repeated, then one ;', '&#'.repeat(100_000) + ';'],
    ['&a repeated, then one ;', '&a'.repeat(100_000) + ';'],
    ['&#x repeated, then one ;', '&#x'.repeat(70_000) + ';'],
  ])('takes linear time on %s', (_label, input) => {
    const start = performance.now();

    expect(decodeXmlEntities(input)).toBe(input);
    // A quadratic scan takes several hundred milliseconds on this input
    expect(performance.now() - start).toBeLessThan(100);
  });
});
