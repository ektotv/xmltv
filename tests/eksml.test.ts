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
    expect(doctype).toEqual('!DOCTYPE tv SYSTEM "xmltv.dtd"');
    expect(tv).toMatchObject({ tagName: 'tv' });
  });

  test('gives every element an attributes object and trims text', () => {
    const [tv] = parser(
      '<tv>\n  <channel id="1">\n    <display-name>  Channel 1\n</display-name>\n  </channel>\n</tv>',
    );

    expect(tv).toEqual({
      tagName: 'tv',
      attributes: {},
      children: [
        {
          tagName: 'channel',
          attributes: { id: '1' },
          children: [{ tagName: 'display-name', attributes: {}, children: ['Channel 1'] }],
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
    expect(() => parseXmltv(broken)).toThrowError('Unexpected close tag\nLine: 8\nColumn: 14\nChar: >');
    expect(() => parser(broken)).toThrowError('Unexpected close tag\nLine: 8\nColumn: 14\nChar: >');
  });
});

describe('Writing', () => {
  const header = '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE tv SYSTEM "xmltv.dtd">';

  test('a parsed DOM tree writes the same XML as the parsed object', () => {
    const fromDom = writeXmltv(parseXmltv(example, { asDom: true }), { fromDom: true });
    const fromObject = writeXmltv(parseXmltv(example));

    expect(fromDom).toEqual(fromObject);
  });

  test('adds the XML declaration and doctype when the DOM tree has none', () => {
    expect(writer([{ tagName: 'tv', attributes: {}, children: [] }])).toEqual(`${header}<tv></tv>`);
  });

  test('uses single quotes around attribute values that contain double quotes', () => {
    const xml = writer([{ tagName: 'tv', attributes: { 'source-info-name': 'the "best" guide' }, children: [] }]);

    expect(xml).toEqual(`${header}<tv source-info-name='the "best" guide'></tv>`);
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
