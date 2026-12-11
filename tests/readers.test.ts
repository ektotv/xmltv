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

// The second copy of an element that is stored as a list gets different values, so that the
// order of the list is checked
function getAttributeValue(element: string, name: string, copy: number): string {
  const convert = attributeConverters[name];
  // An attribute with a list of values the DTD allows gets one from the list
  const allowed = definitions[element].allowed?.[name];

  if (allowed !== undefined) {
    return String(allowed[copy - 1]);
  }

  if (convert === TIMESTAMP) {
    return '20220331180000 +0100';
  }

  if (convert === NUMBER) {
    return copy === 1 ? '10' : '20';
  }

  return convert === YES ? 'yes' : `${name} &amp; value${copy === 1 ? '' : ' ' + copy}`;
}

function getText(name: string, copy: number): string {
  if (name === 'date') {
    return '2021';
  }

  if (name === 'length') {
    return '60';
  }

  return name === 'present' || name === 'colour' ? 'yes' : `${name} &lt;text&gt;${copy === 1 ? '' : ' ' + copy}`;
}

function writeElement(name: string, form: Form, empty: boolean, copy = 1): string {
  const definition = definitions[name];
  const attributes = (definition.attributes ?? []).map(
    (attribute) => `${form.gap}${attribute}=${form.quote}${getAttributeValue(name, attribute, copy)}${form.quote}`,
  );
  // An element that is stored as a list is written twice
  const childGroups = (definition.children ?? []).map((child) =>
    definitions[child].single === true
      ? [writeElement(child, form, empty)]
      : [writeElement(child, form, empty, 1), writeElement(child, form, empty, 2)],
  );

  // The groups of children are reversed, and the copies in each group keep their order
  if (form.reversed) {
    attributes.reverse();
    childGroups.reverse();
  }
  const children = childGroups.flat();

  const open = `<${name}${attributes.join('')}${form.beforeEnd}`;

  if (definition.children !== undefined) {
    // A person has a name as well as child elements
    const text = definition.holdsText === true && !empty ? getText(name, copy) : '';
    return `${open}>${text}${form.between}${children.join(form.between)}${form.between}</${name}>`;
  }

  if (name === 'icon' || name === 'previously-shown' || name === 'new') {
    return `${open}/>`;
  }

  return empty ? `${open}></${name}>` : `${open}>${getText(name, copy)}</${name}>`;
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
      { value: 'title <text>', lang: 'lang & value' },
      { value: 'title <text> 2', lang: 'lang & value 2' },
    ]);
    expect(programme?.review?.[1]).toEqual({
      value: 'review <text> 2',
      type: 'url',
      source: 'source & value 2',
      reviewer: 'reviewer & value 2',
      lang: 'lang & value 2',
    });
    expect(programme?.icon?.[1]).toEqual({ src: 'src & value 2', width: 20, height: 20 });
    expect(programme?.credits?.actor?.[1]).toMatchObject({ value: 'actor <text> 2', guest: true });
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
