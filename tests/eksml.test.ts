import fs from 'node:fs';
import { describe, expect, test } from 'vitest';
import { objectToDom, parser, parseXmltv, writer, writeXmltv } from '../src/main.ts';
import { xmltvTimestampToUtcDate } from '../src/utils.ts';

const example = fs.readFileSync(`./tests/fixtures/example.xml`, { encoding: 'utf-8' });
const comments = fs.readFileSync(`./tests/fixtures/comments.xml`, { encoding: 'utf-8' });
const broken = fs.readFileSync(`./tests/fixtures/broken.xml`, { encoding: 'utf-8' });

describe('DOM tree', () => {
  test('starts with the XML declaration and the doctype', () => {
    const [declaration, doctype, tv] = parser(example);

    expect(declaration).toEqual({
      tagName: '?xml',
      attributes: { version: '1.0', encoding: 'UTF-8' },
      children: [],
    });
    expect(doctype).toEqual({
      tagName: '!DOCTYPE',
      attributes: { 'tv': null, 'SYSTEM': null, 'xmltv.dtd': null },
      children: [],
    });
    expect(tv).toMatchObject({ tagName: 'tv' });
  });

  test('trims text and uses null for elements without attributes', () => {
    const [tv] = parser(
      '<tv>\n  <channel id="1">\n    <display-name>  Channel 1\n</display-name>\n  </channel>\n</tv>',
    );

    expect(tv).toEqual({
      tagName: 'tv',
      attributes: null,
      children: [
        {
          tagName: 'channel',
          attributes: { id: '1' },
          children: [{ tagName: 'display-name', attributes: null, children: ['Channel 1'] }],
        },
      ],
    });
  });

  test('leaves out comments', () => {
    const parsed = parseXmltv(comments);

    expect(parsed.programmes).toEqual([
      {
        title: [{ _value: 'Breaking Bad' }],
        start: new Date('2022-03-31T15:00:00.000Z'),
        stop: new Date('2022-03-31T16:00:00.000Z'),
        channel: 'channel_one',
      },
    ]);
  });

  test('throws on a file with an unclosed tag', () => {
    const message = 'Unexpected close tag </programme> (expected </title>) at line 9, column 14';

    expect(() => parseXmltv(broken)).toThrowError(message);
    expect(() => parser(broken)).toThrowError(message);
  });
});

describe('Writing', () => {
  const header = '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE tv SYSTEM "xmltv.dtd">';

  test('a written DOM tree parses back to the same DOM tree', () => {
    const dom = parseXmltv(example, { asDom: true });

    expect(parseXmltv(writeXmltv(dom, { fromDom: true }), { asDom: true })).toEqual(dom);
  });

  test('a DOM tree keeps partial dates as written, and an object writes full timestamps', () => {
    const xml =
      '<tv><programme start="20220331180000 +0000" channel="a"><title>T</title><date>1990</date></programme></tv>';

    expect(writeXmltv(parseXmltv(xml, { asDom: true }), { fromDom: true })).toContain('<date>1990</date>');
    expect(writeXmltv(parseXmltv(xml))).toContain('<date>19900101000000 +0000</date>');
  });

  test('adds the XML declaration and doctype when the DOM tree has none', () => {
    expect(writer([{ tagName: 'tv', attributes: {}, children: [] }])).toEqual(`${header}<tv></tv>`);
  });

  test('encodes reserved characters in text and attribute values', () => {
    const xml = writer([
      { tagName: 'tv', attributes: { 'source-info-name': 'the "best" guide & more' }, children: ['1 < 2 & 3 > 2'] },
    ]);

    expect(xml).toEqual(
      `${header}<tv source-info-name="the &quot;best&quot; guide &amp; more">1 &lt; 2 &amp; 3 &gt; 2</tv>`,
    );
  });

  test('decodes entities when parsing and encodes them again when writing', () => {
    const xml = `${header}<tv><programme start="20220331180000 +0000" channel="a&amp;b"><title>Tom &amp; Jerry &lt;3</title></programme></tv>`;
    const parsed = parseXmltv(xml);

    expect(parsed.programmes?.[0].channel).toEqual('a&b');
    expect(parsed.programmes?.[0].title[0]._value).toEqual('Tom & Jerry <3');
    expect(writeXmltv(parsed)).toEqual(xml);
    expect(writeXmltv(parseXmltv(xml, { asDom: true }), { fromDom: true })).toEqual(xml);
  });

  test('self-closes empty new, icon and previously-shown elements only', () => {
    const empty = (tagName: string) => ({ tagName, attributes: {}, children: [] });
    const xml = writer([
      {
        tagName: 'tv',
        attributes: {},
        children: [empty('new'), empty('icon'), empty('previously-shown'), empty('desc')],
      },
    ]);

    expect(xml).toEqual(`${header}<tv><new/><icon/><previously-shown/><desc></desc></tv>`);
  });

  test('keeps the children of an element that is normally self-closed', () => {
    const xml = writer([{ tagName: 'icon', attributes: { src: 'a.png' }, children: ['text'] }]);

    expect(xml).toEqual(`${header}<icon src="a.png">text</icon>`);
  });

  test('keeps an existing XML declaration and doctype', () => {
    const xml = writer(parser('<?xml version="1.0"?><!DOCTYPE tv SYSTEM "xmltv.dtd"><tv></tv>'));

    expect(xml).toEqual('<?xml version="1.0"?><!DOCTYPE tv SYSTEM "xmltv.dtd"><tv></tv>');
  });

  test('refuses to write an Xmltv object as a DOM tree', () => {
    expect(() => writeXmltv({} as any, { fromDom: true })).toThrowError('Cannot write XMLTV from a DOM object');
  });

  test('writes plain values as attributes or as child elements depending on the name', () => {
    const xml = writeXmltv({
      programmes: [
        {
          channel: '1',
          start: new Date('2022-01-01T00:00:00Z'),
          title: 'Plain title',
          date: new Date('2021-06-01T00:00:00Z'),
          new: false,
          video: { colour: false, aspect: '16:9' },
          icon: [{ src: 'a.png', width: 10 }],
        },
      ],
    } as any);

    expect(xml).toEqual(
      `${header}<tv><programme channel="1" start="20220101000000 +0000">` +
        '<title>Plain title</title><date>20210601000000 +0000</date>' +
        '<video><colour>no</colour><aspect>16:9</aspect></video><icon src="a.png" width="10"/>' +
        '</programme></tv>',
    );
  });

  test('an object written and parsed again is unchanged', () => {
    const parsed = parseXmltv(example);

    expect(parseXmltv(writeXmltv(parsed))).toEqual(parsed);
    expect(objectToDom(parsed)).toEqual(objectToDom(parseXmltv(writeXmltv(parsed))));
  });
});

describe('xmltvTimestampToUtcDate', () => {
  test.each([
    ['20220101123456 +0000', '2022-01-01T12:34:56Z'],
    ['20220101003000 +0530', '2021-12-31T19:00:00Z'],
    ['20221231233000 -0130', '2023-01-01T01:00:00Z'],
    ['20240229000000 +0000', '2024-02-29T00:00:00Z'],
  ])('reads the standard format %s', (timestamp, expected) => {
    expect(xmltvTimestampToUtcDate(timestamp)).toEqual(new Date(expected));
  });

  test('reads a timestamp that is 20 characters long but not in the standard format', () => {
    expect(xmltvTimestampToUtcDate('2022-01-01T00:00:00Z')).toEqual(new Date('2022-01-01T00:00:00Z'));
  });
});

describe('Elements that differ from a plain text element', () => {
  const programme = (inner: string) =>
    `<tv><programme start="20220331180000 +0000" channel="a"><title>T</title>${inner}</programme></tv>`;

  test('keeps every country of a programme', () => {
    const xml = programme('<country lang="en">US</country><country>GB</country>');
    const parsed = parseXmltv(xml);

    expect(parsed.programmes?.[0].country).toEqual([{ _value: 'US', lang: 'en' }, { _value: 'GB' }]);
    expect(writeXmltv(parsed)).toContain('<country lang="en">US</country><country>GB</country>');
  });

  test('reads an empty premiere or last-chance as true and writes true as an empty element', () => {
    const parsed = parseXmltv(programme('<premiere/><last-chance></last-chance>'));

    expect(parsed.programmes?.[0].premiere).toBe(true);
    expect(parsed.programmes?.[0].lastChance).toBe(true);
    expect(writeXmltv(parsed)).toContain('<premiere></premiere><last-chance></last-chance>');
  });

  test('keeps the text and language of a premiere or last-chance', () => {
    const xml = programme('<premiere lang="en">First showing</premiere><last-chance>Last showing</last-chance>');
    const parsed = parseXmltv(xml);

    expect(parsed.programmes?.[0].premiere).toEqual({ _value: 'First showing', lang: 'en' });
    expect(parsed.programmes?.[0].lastChance).toEqual({ _value: 'Last showing' });
    expect(writeXmltv(parsed)).toContain(
      '<premiere lang="en">First showing</premiere><last-chance>Last showing</last-chance>',
    );
  });

  test('writes nothing for premiere or lastChance set to false, and yes or no for video flags', () => {
    const xml = writeXmltv({
      programmes: [
        {
          start: new Date('2022-03-31T18:00:00.000Z'),
          channel: 'a',
          title: [{ _value: 'T' }],
          video: { present: true, colour: false },
          premiere: false,
          lastChance: false,
        },
      ],
    });

    expect(xml).toContain('<video><present>yes</present><colour>no</colour></video>');
    expect(xml).not.toContain('premiere');
    expect(xml).not.toContain('last-chance');
  });

  test('gives an episode-num without a system the DTD default of onscreen', () => {
    const parsed = parseXmltv(
      programme('<episode-num>S01E01</episode-num><episode-num system="xmltv_ns">0.0.</episode-num>'),
    );

    expect(parsed.programmes?.[0].episodeNum).toEqual([
      { _value: 'S01E01', system: 'onscreen' },
      { _value: '0.0.', system: 'xmltv_ns' },
    ]);

    const xml = writeXmltv({
      programmes: [
        {
          start: new Date('2022-03-31T18:00:00.000Z'),
          channel: 'a',
          title: [{ _value: 'T' }],
          episodeNum: [{ _value: 'S01E01' }],
        },
      ],
    });

    expect(xml).toContain('<episode-num system="onscreen">S01E01</episode-num>');
  });
});
