import { describe, expect, test } from 'vitest';
import { parseXmltv } from '../src/main.ts';
import { attributeConverters, definitions, NUMBER, TIMESTAMP, YES } from '../src/parser/definitions.ts';

/**
 * The parser has a reader for the usual way each element is written and a general reader
 * for everything else. Both must give the same result. These tests build a document from
 * the table of elements, so an element or attribute added to the table is covered here
 * without a change to the tests.
 */

type Form = {
  // Written between the name of an element and its first attribute, and between attributes
  gap: string;
  // Written before the `>` of an open tag
  beforeEnd: string;
  // Written between child elements
  between: string;
  quote: string;
  reversed: boolean;
};

const usual: Form = { gap: ' ', beforeEnd: '', between: '', quote: '"', reversed: false };

function getAttributeValue(name: string): string {
  const convert = attributeConverters[name];

  if (convert === TIMESTAMP) {
    return '20220331180000 +0100';
  }

  if (convert === NUMBER) {
    return '10';
  }

  return convert === YES ? 'yes' : `${name} &amp; value`;
}

function getText(name: string): string {
  if (name === 'date') {
    return '2021';
  }

  if (name === 'length') {
    return '60';
  }

  return name === 'present' || name === 'colour' ? 'yes' : `${name} &lt;text&gt;`;
}

function writeElement(name: string, form: Form, empty: boolean): string {
  const definition = definitions[name];
  const attributes = (definition.attributes ?? []).map(
    (attribute) => `${form.gap}${attribute}=${form.quote}${getAttributeValue(attribute)}${form.quote}`,
  );
  const children = (definition.children ?? []).flatMap((child) => {
    // An element that is stored as a list is written twice
    const written = writeElement(child, form, empty);
    return definitions[child].single === true ? [written] : [written, written];
  });

  if (form.reversed) {
    attributes.reverse();
    children.reverse();
  }

  const open = `<${name}${attributes.join('')}${form.beforeEnd}`;

  if (definition.children !== undefined) {
    return `${open}>${form.between}${children.join(form.between)}${form.between}</${name}>`;
  }

  if (name === 'icon' || name === 'previously-shown' || name === 'new') {
    return `${open}/>`;
  }

  return empty ? `${open}></${name}>` : `${open}>${getText(name)}</${name}>`;
}

const forms: [string, Form][] = [
  ['a line break in place of each space', { ...usual, gap: '\n' }],
  ['a tab before the end of each open tag', { ...usual, beforeEnd: '\t' }],
  ['line breaks and indentation between elements', { ...usual, between: '\n    ' }],
  ['comments between elements', { ...usual, between: '<!-- a comment -->' }],
  ['single quotes', { ...usual, quote: "'" }],
  ['attributes and children in reverse order', { ...usual, reversed: true }],
  ['every difference at once', { gap: '\r\n  ', beforeEnd: ' ', between: '\n<?pi?>\n', quote: "'", reversed: true }],
];

describe('The readers for the usual form and the general reader', () => {
  test('the document built from the table uses every element and attribute', () => {
    const xml = writeElement('tv', usual, false);

    for (const [name, definition] of Object.entries(definitions)) {
      expect(xml).toContain(`<${name}`);

      for (const attribute of definition.attributes ?? []) {
        expect(xml).toContain(`<${name} `);
        expect(xml).toContain(` ${attribute}="`);
      }
    }
  });

  test('the document in its usual form is read into every field', () => {
    const programme = parseXmltv(writeElement('tv', usual, false)).programmes?.[0];

    expect(programme?.start).toEqual(new Date('2022-03-31T17:00:00.000Z'));
    expect(programme?.title).toEqual([
      { _value: 'title <text>', lang: 'lang & value' },
      { _value: 'title <text>', lang: 'lang & value' },
    ]);
    expect(programme?.credits?.actor?.[1].guest).toBe(true);
    expect(programme?.video).toEqual({
      present: true,
      colour: true,
      aspect: 'aspect <text>',
      quality: 'quality <text>',
    });
    expect(programme?.extra).toBeUndefined();
  });

  describe.each([
    ['with text in every element', false],
    ['with no text in any element', true],
  ])('%s', (_, empty) => {
    const expected = parseXmltv(writeElement('tv', usual, empty));

    test.each(forms)('gives the same result with %s', (_name, form) => {
      expect(parseXmltv(writeElement('tv', form, empty))).toEqual(expected);
    });
  });

  test('gives the same result when every element also has an attribute that is not in the DTD', () => {
    const xml = writeElement('tv', usual, false);
    const withUnknown = parseXmltv(xml.replace(/<([a-z][a-z-]*)/g, '<$1 x-id="7"'));

    // Remove the unknown attribute from the result, so that what is left can be compared
    const removeUnknown = (value: unknown): unknown => {
      if (Array.isArray(value)) {
        return value.map(removeUnknown);
      }

      if (value === null || typeof value !== 'object' || value instanceof Date) {
        return value;
      }

      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => key !== 'extraAttributes')
          .map(([key, item]) => [key, removeUnknown(item)]),
      );
    };

    expect(JSON.stringify(withUnknown)).toContain('"extraAttributes":{"x-id":"7"}');
    expect(removeUnknown(withUnknown)).toEqual(parseXmltv(xml));
  });
});
