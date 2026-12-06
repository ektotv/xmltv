import fs from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { parseXmltv, writeXmltv } from '../src/main.ts';
import type { XmltvWriteProblem } from '../src/main.ts';
import type { Xmltv } from '../src/types.ts';

const example = fs.readFileSync(`./tests/fixtures/example.xml`, { encoding: 'utf-8' });
const header = '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE tv SYSTEM "xmltv.dtd">';
const start = new Date('2022-03-31T18:00:00.000Z');

describe('Writing', () => {
  test('writes the XML declaration and the doctype', () => {
    expect(writeXmltv({})).toEqual(`${header}<tv></tv>`);
  });

  test('an object written and parsed again is unchanged', () => {
    const parsed = parseXmltv(example);

    expect(parseXmltv(writeXmltv(parsed))).toEqual(parsed);
  });

  test('encodes reserved characters in text and attribute values', () => {
    const xml = writeXmltv({
      sourceInfoName: 'the "best" guide & more',
      channels: [{ id: 'a<b', displayName: [{ _value: '1 < 2 & 3 > 2 "quoted"' }] }],
    });

    expect(xml).toEqual(
      `${header}<tv source-info-name="the &quot;best&quot; guide &amp; more">` +
        '<channel id="a&lt;b"><display-name>1 &lt; 2 &amp; 3 &gt; 2 "quoted"</display-name></channel></tv>',
    );
  });

  test('decodes entities when parsing and encodes them again when writing', () => {
    const xml = `${header}<tv><programme start="20220331180000 +0000" channel="a&amp;b"><title>Tom &amp; Jerry &lt;3</title></programme></tv>`;

    expect(writeXmltv(parseXmltv(xml))).toEqual(xml);
  });

  test('writes elements in the order of the DTD, whatever the order of the keys', () => {
    const xml = writeXmltv({
      programmes: [
        {
          image: [{ _value: 'a.jpg' }],
          new: true,
          date: new Date('2021-06-01T00:00:00Z'),
          desc: [{ _value: 'D' }],
          title: [{ _value: 'T' }],
          channel: '1',
          stop: new Date('2022-03-31T19:00:00.000Z'),
          start,
        },
      ],
      channels: [{ url: [{ _value: 'u' }], displayName: [{ _value: 'One' }], id: '1' }],
      generatorInfoName: 'g',
    });

    expect(xml).toEqual(
      `${header}<tv generator-info-name="g">` +
        '<channel id="1"><display-name>One</display-name><url>u</url></channel>' +
        '<programme start="20220331180000 +0000" stop="20220331190000 +0000" channel="1">' +
        '<title>T</title><desc>D</desc><date>20210601000000 +0000</date><new/><image>a.jpg</image>' +
        '</programme></tv>',
    );
  });

  test('writes icon, previously-shown and new as elements that close themselves', () => {
    const xml = writeXmltv({
      programmes: [
        {
          start,
          channel: 'a',
          title: [{ _value: 'T' }],
          icon: [{ src: 'a.png', width: 10 }],
          previouslyShown: { start, channel: 'b' },
          new: true,
        },
      ],
    });

    expect(xml).toContain(
      '<icon src="a.png" width="10"/><previously-shown start="20220331180000 +0000" channel="b"/><new/>',
    );
  });

  test('writes true as an empty premiere or last-chance, and a text with its language', () => {
    const programme = { start, channel: 'a', title: [{ _value: 'T' }] };

    expect(writeXmltv({ programmes: [{ ...programme, premiere: true, lastChance: true }] })).toContain(
      '<premiere></premiere><last-chance></last-chance>',
    );
    expect(
      writeXmltv({
        programmes: [{ ...programme, premiere: { _value: 'First', lang: 'en' }, lastChance: { _value: 'Last' } }],
      }),
    ).toContain('<premiere lang="en">First</premiere><last-chance>Last</last-chance>');
  });

  test('writes nothing for a flag set to false, and yes or no for video and audio values', () => {
    const xml = writeXmltv({
      programmes: [
        {
          start,
          channel: 'a',
          title: [{ _value: 'T' }],
          video: { present: true, colour: false, aspect: '16:9' },
          audio: { present: false, stereo: 'stereo' },
          premiere: false,
          lastChance: false,
          new: false,
        },
      ],
    });

    expect(xml).toContain(
      '<video><present>yes</present><colour>no</colour><aspect>16:9</aspect></video>' +
        '<audio><present>no</present><stereo>stereo</stereo></audio>',
    );
    expect(xml).not.toContain('premiere');
    expect(xml).not.toContain('last-chance');
    expect(xml).not.toContain('<new');
  });

  test('gives an episode-num without a system the DTD default of onscreen', () => {
    const xml = writeXmltv({
      programmes: [{ start, channel: 'a', title: [{ _value: 'T' }], episodeNum: [{ _value: 'S01E01' }] }],
    });

    expect(xml).toContain('<episode-num system="onscreen">S01E01</episode-num>');
  });

  test('writes credits, ratings, subtitles, reviews and images with their attributes and children', () => {
    const xml = writeXmltv({
      programmes: [
        {
          start,
          channel: 'a',
          title: [{ _value: 'T' }],
          credits: {
            guest: [{ _value: 'G' }],
            actor: [
              {
                _value: 'A',
                role: 'R',
                guest: false,
                image: [{ _value: 'a.jpg', type: 'person' }],
                url: [{ _value: 'u', system: 's' }],
              },
            ],
          },
          length: { _value: 90, units: 'minutes' },
          subtitles: [{ type: 'teletext', language: { _value: 'English', lang: 'en' } }, {}],
          rating: [{ value: 'PG', system: 'BBFC', icon: [{ src: 'pg.png' }] }],
          starRating: [{ value: '4/5' }],
          review: [{ _value: 'Good', type: 'text', source: 'S', reviewer: 'R', lang: 'en' }],
          image: [{ _value: 'p.jpg', type: 'poster', size: 3, orient: 'P', system: 'tvdb' }],
        },
      ],
    });

    expect(xml).toContain(
      '<credits><actor role="R" guest="no">A<image type="person">a.jpg</image><url system="s">u</url></actor><guest>G</guest></credits>' +
        '<length units="minutes">90</length>' +
        '<subtitles type="teletext"><language lang="en">English</language></subtitles><subtitles></subtitles>' +
        '<rating system="BBFC"><value>PG</value><icon src="pg.png"/></rating>' +
        '<star-rating><value>4/5</value></star-rating>' +
        '<review type="text" source="S" reviewer="R" lang="en">Good</review>' +
        '<image type="poster" size="3" orient="P" system="tvdb">p.jpg</image>',
    );
  });
});

describe('Content that is not in the XMLTV DTD', () => {
  const xml =
    `${header}<tv region="uk"><channel id="1" uniqueID="u1"><display-name eit="2">One</display-name>` +
    '<lcn>5</lcn><crid type="a &amp; b">abc<part n="1">one &lt; two</part><live/></crid></channel>' +
    '<programme start="20220331180000 +0000" channel="1" tvg="x"><title>T</title>' +
    '<credits><actor ref="9">A<bio>B</bio></actor><studio>S</studio></credits>' +
    '<video scan="p"><present>yes</present><hdr/></video><audio><present>yes</present><codec>aac</codec></audio>' +
    '<subtitles><captions/></subtitles><rating><value>PG</value><reason>r</reason></rating>' +
    '<star-rating votes="3"><value>4/5</value></star-rating><live/></programme><source/></tv>';

  test('is written back exactly as it was read', () => {
    expect(writeXmltv(parseXmltv(xml))).toEqual(xml);
  });

  test('is left out when extensions is false', () => {
    expect(writeXmltv(parseXmltv(xml), { extensions: false })).toEqual(
      `${header}<tv><channel id="1"><display-name>One</display-name></channel>` +
        '<programme start="20220331180000 +0000" channel="1"><title>T</title>' +
        '<credits><actor>A</actor></credits>' +
        '<video><present>yes</present></video><audio><present>yes</present></audio>' +
        '<subtitles></subtitles><rating><value>PG</value></rating>' +
        '<star-rating><value>4/5</value></star-rating></programme></tv>',
    );
  });

  test('writes the extra attributes of every element that can have them', () => {
    const extraAttributes = { x: '1' };
    const guide: Xmltv = {
      programmes: [
        {
          start,
          channel: 'a',
          title: [{ _value: 'T', extraAttributes }],
          credits: { extraAttributes, director: [{ _value: 'D', image: [{ _value: 'i', extraAttributes }] }] },
          length: { _value: 1, units: 'hours', extraAttributes },
          icon: [{ src: 's', extraAttributes }],
          url: [{ _value: 'u', extraAttributes }],
          episodeNum: [{ _value: 'e', system: 'onscreen', extraAttributes }],
          previouslyShown: { extraAttributes },
          subtitles: [{ extraAttributes }],
          review: [{ _value: 'r', type: 'text', extraAttributes }],
        },
      ],
    };
    const written = writeXmltv(guide);

    expect(written.split(' x="1"').length - 1).toBe(10);
    expect(parseXmltv(written)).toEqual(guide);
    expect(writeXmltv(guide, { extensions: false })).not.toContain(' x="1"');
  });
});

describe('Values of the wrong type', () => {
  // These shapes do not match the types, which is what a JavaScript caller or parsed JSON can pass.
  // A skipped item is turned into an error here so that each case is one line.
  const write = (xmltv: unknown) => () =>
    writeXmltv(xmltv as Xmltv, {
      onInvalid: (problems) => {
        throw new TypeError(problems[0].message);
      },
    });
  const programme = (fields: object) => write({ programmes: [{ start, channel: 'a', ...fields }] });

  test('a string in place of a list of text objects throws', () => {
    expect(programme({ title: 'Plain title' })).toThrow(
      new TypeError('Skipped programmes[0]: title must be an array, got string'),
    );
  });

  test('a single object in place of a list throws', () => {
    expect(programme({ title: { _value: 'One object' } })).toThrow(
      'Skipped programmes[0]: title must be an array, got object',
    );
  });

  test('a list of strings in place of a list of text objects throws', () => {
    expect(programme({ title: ['Plain title'] })).toThrow(
      'Skipped programmes[0]: title._value must be a string, got undefined',
    );
  });

  test('text that is not a string throws', () => {
    expect(programme({ desc: [{ _value: 5 }] })).toThrow(
      'Skipped programmes[0]: desc._value must be a string, got number',
    );
  });

  test('a date given as a string throws', () => {
    expect(write({ programmes: [{ start: '20220331180000 +0000', channel: 'a' }] })).toThrow(
      'Skipped programmes[0]: start must be a valid Date, got string',
    );
  });

  test('an invalid Date throws', () => {
    expect(programme({ stop: new Date('never') })).toThrow(
      'Skipped programmes[0]: stop must be a valid Date, got an invalid Date',
    );
    expect(programme({ date: new Date('never') })).toThrow('date must be a valid Date');
  });

  test('the error names the channel or programme by its position', () => {
    const good = { id: 'a', displayName: [{ _value: 'A' }] };

    expect(write({ channels: [good, { id: 'b', displayName: 'B' }] })).toThrow(
      'Skipped channels[1]: displayName must be an array, got string',
    );
    expect(write({ channels: [good, { id: 7 }] })).toThrow('Skipped channels[1]: id must be a string, got number');
    expect(
      write({
        channels: [good],
        programmes: [
          { start, channel: 'a' },
          { start, channel: {} },
        ],
      }),
    ).toThrow('Skipped programmes[1]: channel must be a string or a number, got object');
  });

  test('channels, programmes and the document itself must have the right type', () => {
    expect(write({ channels: {} })).toThrow('Cannot write tv: channels must be an array, got object');
    expect(write({ programmes: 'none' })).toThrow('Cannot write tv: programmes must be an array, got string');
    expect(write({ programmes: [null] })).toThrow('Skipped programmes[0]: programme must be an object, got null');
    expect(write({ channels: [['a']] })).toThrow('Skipped channels[0]: channel must be an object, got an array');
    expect(write('<tv/>')).toThrow('Cannot write tv: xmltv must be an object, got string');
    expect(write({ sourceInfoName: {} })).toThrow('Cannot write tv: sourceInfoName must be a string or a number');
  });

  test('nested values of the wrong type throw', () => {
    expect(programme({ credits: [] })).toThrow('credits must be an object, got an array');
    expect(programme({ credits: { actor: 'Ryan Lee' } })).toThrow('actor must be an array, got string');
    expect(programme({ credits: { actor: [{ _value: 'Ryan Lee', guest: 'yes' }] } })).toThrow(
      'guest must be a boolean, got string',
    );
    expect(programme({ length: 60 })).toThrow('length must be an object, got number');
    expect(programme({ length: { _value: '60', units: 'minutes' } })).toThrow('length._value must be a number');
    expect(programme({ length: { _value: 60 } })).toThrow('length.units must be a string, got undefined');
    expect(programme({ icon: { src: 'a.png' } })).toThrow('icon must be an array');
    expect(programme({ icon: [{ src: 'a.png', width: {} }] })).toThrow('width must be a string or a number');
    expect(programme({ url: 'https://example.com' })).toThrow('url must be an array');
    expect(programme({ url: [{ _value: 1 }] })).toThrow('url._value must be a string');
    expect(programme({ image: 'a.jpg' })).toThrow('image must be an array');
    expect(programme({ image: [{}] })).toThrow('image._value must be a string');
    expect(programme({ episodeNum: {} })).toThrow('episodeNum must be an array');
    expect(programme({ episodeNum: [{ _value: 3 }] })).toThrow('episodeNum._value must be a string');
    expect(programme({ video: true })).toThrow('video must be an object, got boolean');
    expect(programme({ video: { present: 'yes' } })).toThrow('present must be a boolean, got string');
    expect(programme({ audio: 'stereo' })).toThrow('audio must be an object');
    expect(programme({ audio: { stereo: 2 } })).toThrow('stereo must be a string, got number');
    expect(programme({ previouslyShown: true })).toThrow('previouslyShown must be an object');
    expect(programme({ premiere: 'yes' })).toThrow('premiere must be a boolean or an object, got string');
    expect(programme({ new: 'yes' })).toThrow('new must be a boolean, got string');
    expect(programme({ subtitles: {} })).toThrow('subtitles must be an array');
    expect(programme({ rating: { value: 'PG' } })).toThrow('rating must be an array');
    expect(programme({ rating: [{ value: 12 }] })).toThrow('rating.value must be a string, got number');
    expect(programme({ review: 'Good' })).toThrow('review must be an array');
    expect(programme({ review: [{ type: 'text' }] })).toThrow('review._value must be a string');
    expect(programme({ language: 'English' })).toThrow('language._value must be a string');
  });
});

describe('Skipping channels and programmes that cannot be written', () => {
  const good = (channel: string) => ({ start, channel, title: [{ _value: 'T' }] });
  const bad = (channel: string) => ({ start, channel, title: 'Plain title' });
  const guide = (programmes: object[]) =>
    ({ channels: [{ id: 'a', displayName: [{ _value: 'A' }] }], programmes }) as Xmltv;

  function collect(xmltv: Xmltv, invalidBatch?: number) {
    const calls: XmltvWriteProblem[][] = [];
    const xml = writeXmltv(xmltv, { invalidBatch, onInvalid: (problems) => calls.push(problems) });

    return { xml, calls };
  }

  test('an invalid item is left out whole and the rest is written', () => {
    const { xml, calls } = collect(guide([good('one'), { ...good('two'), desc: [{ _value: 5 }] }, good('three')]));

    expect(parseXmltv(xml).programmes?.map((programme) => programme.channel)).toEqual(['one', 'three']);
    expect(xml).not.toContain('two');
    expect(calls).toEqual([
      [{ section: 'programmes', index: 1, message: 'Skipped programmes[1]: desc._value must be a string, got number' }],
    ]);
  });

  test('an invalid channel is left out and reported', () => {
    const { xml, calls } = collect({
      channels: [
        { id: 'a', displayName: [{ _value: 'A' }] },
        { id: 'b' as never, displayName: 'B' as never },
      ],
    });

    expect(xml).toContain('<tv><channel id="a"><display-name>A</display-name></channel></tv>');
    expect(calls[0][0]).toEqual({
      section: 'channels',
      index: 1,
      message: 'Skipped channels[1]: displayName must be an array, got string',
    });
  });

  test('onInvalid is not called when every item is valid', () => {
    expect(collect(guide([good('one')])).calls).toEqual([]);
  });

  test('by default every skipped item is reported in one call after the last item', () => {
    const { calls } = collect(guide([bad('1'), good('2'), bad('3'), bad('4')]));

    expect(calls.map((problems) => problems.map((problem) => problem.index))).toEqual([[0, 2, 3]]);
  });

  test('a batch size reports that many skipped items at a time, then the rest', () => {
    const { calls } = collect(guide([bad('1'), bad('2'), good('3'), bad('4'), bad('5'), bad('6')]), 2);

    expect(calls.map((problems) => problems.map((problem) => problem.index))).toEqual([[0, 1], [3, 4], [5]]);
  });

  test.each([1, 0, -5, NaN])('a batch size of %s reports each skipped item as it happens', (invalidBatch) => {
    const seen: string[] = [];
    const xmltv = guide([bad('1'), good('2'), bad('3')]);

    writeXmltv(xmltv, { invalidBatch, onInvalid: (problems) => seen.push(problems.map((p) => p.index).join()) });

    expect(seen).toEqual(['0', '2']);
  });

  test('throwing from onInvalid stops the write', () => {
    let calls = 0;
    const stop = () =>
      writeXmltv(guide([good('1'), bad('2'), bad('3')]), {
        invalidBatch: 1,
        onInvalid: (problems) => {
          calls++;
          throw new Error(problems[0].message);
        },
      });

    expect(stop).toThrow('Skipped programmes[1]: title must be an array, got string');
    expect(calls).toBe(1);
  });

  test('an error that is not a type check also skips the item', () => {
    const { xml, calls } = collect(guide([good('1'), { ...good('2'), title: [null] }]));

    expect(parseXmltv(xml).programmes).toHaveLength(1);
    expect(calls[0][0].message).toMatch(/^Skipped programmes\[1\]: /);
  });

  test('onInvalid can write another document without affecting this one', () => {
    let inner = '';
    const xml = writeXmltv(guide([bad('1'), good('2')]), {
      invalidBatch: 1,
      onInvalid: () => {
        inner = writeXmltv({ generatorInfoName: 'inner' }, { extensions: false });
      },
    });

    expect(inner).toContain('<tv generator-info-name="inner"></tv>');
    expect(parseXmltv(xml).programmes?.map((programme) => programme.channel)).toEqual(['2']);
    expect(xml).not.toContain('inner');
  });

  test('without onInvalid, one warning is printed with the count and the first five problems', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      writeXmltv(guide([bad('1'), bad('2'), bad('3'), bad('4'), bad('5'), bad('6'), bad('7')]));
      writeXmltv(guide([bad('1')]));

      expect(warn.mock.calls).toEqual([
        [
          '@iptv/xmltv left 7 invalid item(s) out of the output:\n' +
            [0, 1, 2, 3, 4].map((i) => `  Skipped programmes[${i}]: title must be an array, got string\n`).join('') +
            '  and 2 more',
        ],
        [
          '@iptv/xmltv left 1 invalid item(s) out of the output:\n  Skipped programmes[0]: title must be an array, got string',
        ],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  test('a write that stopped does not affect the next one', () => {
    expect(() => writeXmltv({ channels: 'none' } as never)).toThrow(TypeError);
    expect(writeXmltv(guide([]))).toContain('<tv><channel id="a"><display-name>A</display-name></channel></tv>');
  });
});
