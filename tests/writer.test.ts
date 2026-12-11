import fs from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { parseXmltv, writeXmltv } from '../src/main.ts';
import type { WriteXmltvOptions, XmltvWriteProblem } from '../src/main.ts';
import type { Xmltv, XmltvProgramme } from '../src/types.ts';
import { makeDenseGuide } from './fixtures/denseGuide.ts';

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
      channels: [{ id: 'a<b', displayName: [{ value: '1 < 2 & 3 > 2 "quoted"' }] }],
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
          image: [{ value: 'a.jpg' }],
          new: true,
          date: new Date('2021-06-01T00:00:00Z'),
          desc: [{ value: 'D' }],
          title: [{ value: 'T' }],
          channel: '1',
          stop: new Date('2022-03-31T19:00:00.000Z'),
          start,
        },
      ],
      channels: [{ url: [{ value: 'u' }], displayName: [{ value: 'One' }], id: '1' }],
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
          title: [{ value: 'T' }],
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
    const programme = { start, channel: 'a', title: [{ value: 'T' }] };

    expect(writeXmltv({ programmes: [{ ...programme, premiere: true, lastChance: true }] })).toContain(
      '<premiere></premiere><last-chance></last-chance>',
    );
    expect(
      writeXmltv({
        programmes: [{ ...programme, premiere: { value: 'First', lang: 'en' }, lastChance: { value: 'Last' } }],
      }),
    ).toContain('<premiere lang="en">First</premiere><last-chance>Last</last-chance>');
  });

  test('writes nothing for a flag set to false, and yes or no for video and audio values', () => {
    const xml = writeXmltv({
      programmes: [
        {
          start,
          channel: 'a',
          title: [{ value: 'T' }],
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
      programmes: [{ start, channel: 'a', title: [{ value: 'T' }], episodeNum: [{ value: 'S01E01' }] }],
    });

    expect(xml).toContain('<episode-num system="onscreen">S01E01</episode-num>');
  });

  test('writes credits, ratings, subtitles, reviews and images with their attributes and children', () => {
    const xml = writeXmltv({
      programmes: [
        {
          start,
          channel: 'a',
          title: [{ value: 'T' }],
          credits: {
            guest: [{ value: 'G' }],
            actor: [
              {
                value: 'A',
                role: 'R',
                guest: false,
                image: [{ value: 'a.jpg', type: 'person' }],
                url: [{ value: 'u', system: 's' }],
              },
            ],
          },
          length: { value: 90, units: 'minutes' },
          subtitles: [{ type: 'teletext', language: { value: 'English', lang: 'en' } }, {}],
          rating: [{ value: 'PG', system: 'BBFC', icon: [{ src: 'pg.png' }] }],
          starRating: [{ value: '4/5' }],
          review: [{ value: 'Good', type: 'text', source: 'S', reviewer: 'R', lang: 'en' }],
          image: [{ value: 'p.jpg', type: 'poster', size: 3, orient: 'P', system: 'tvdb' }],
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
          title: [{ value: 'T', extraAttributes }],
          credits: { extraAttributes, director: [{ value: 'D', image: [{ value: 'i', extraAttributes }] }] },
          length: { value: 1, units: 'hours', extraAttributes },
          icon: [{ src: 's', extraAttributes }],
          url: [{ value: 'u', extraAttributes }],
          episodeNum: [{ value: 'e', system: 'onscreen', extraAttributes }],
          previouslyShown: { extraAttributes },
          subtitles: [{ extraAttributes }],
          review: [{ value: 'r', type: 'text', extraAttributes }],
        },
      ],
    };
    const written = writeXmltv(guide);

    expect(written.split(' x="1"').length - 1).toBe(10);
    expect(parseXmltv(written)).toEqual(guide);
    expect(writeXmltv(guide, { extensions: false })).not.toContain(' x="1"');
  });

  test('writes the text and child elements of an unknown element in order', () => {
    const channel = (note: string) =>
      `${header}<tv><channel id="a"><display-name>A</display-name><note>${note}</note></channel></tv>`;

    for (const note of ['before<b/>after', '<b/>after', 'Hello <b>world</b>!', 'a &amp; &lt;b&gt; <i/> c']) {
      expect(writeXmltv(parseXmltv(channel(note)))).toEqual(channel(note));
    }
  });

  test('keeps an unknown element with text and child elements on one line when indented', () => {
    const xml = writeXmltv(
      {
        channels: [
          {
            id: 'a',
            displayName: [{ value: 'A' }],
            extra: [
              { name: 'note', children: ['Hello ', { name: 'b', value: 'world' }, '!'] },
              { name: 'list', children: [{ name: 'item', value: '1' }] },
            ],
          },
        ],
      },
      { indent: ' ' },
    );

    expect(xml).toContain('\n  <note>Hello <b>world</b>!</note>\n  <list>\n   <item>1</item>\n  </list>\n');
  });

  test('skips an unknown element whose text or children have the wrong type', () => {
    const messages = (extra: unknown) => {
      const found: string[] = [];
      writeXmltv({ channels: [{ id: 'a', displayName: [{ value: 'A' }], extra }] } as Xmltv, {
        onInvalid: (problems) => found.push(...problems.map((problem) => problem.message)),
      });
      return found;
    };

    expect(messages([{ name: 'n', value: 5 }])).toEqual([
      'Skipped channels[0]: extra.value must be a string, got number',
    ]);
    expect(messages([{ name: 'n', children: 'x' }])).toEqual([
      'Skipped channels[0]: extra.children must be an array, got string',
    ]);
    expect(messages([{ name: 'n', children: [5] }])).toEqual([
      'Skipped channels[0]: extra.children must be an object, got number',
    ]);
  });

  test('writes role and guest of people other than actors only as extensions', () => {
    const xml =
      `${header}<tv><programme start="20220331180000 +0000" channel="a"><title>T</title>` +
      '<credits><director role="x" guest="special">D</director><actor role="Homer" guest="yes">A</actor></credits>' +
      '</programme></tv>';
    const parsed = parseXmltv(xml);

    expect(writeXmltv(parsed)).toEqual(xml);
    expect(writeXmltv(parsed, { extensions: false })).toContain(
      '<credits><director>D</director><actor role="Homer" guest="yes">A</actor></credits>',
    );
  });

  test('skips a person other than an actor that has role or guest, as version 1 allowed', () => {
    const messages: string[] = [];
    const credits = { director: [{ value: 'D', role: 'x' }], presenter: [{ value: 'P', guest: true }] };

    writeXmltv({ programmes: [{ start, channel: 'a', title: [{ value: 'T' }], credits }] } as Xmltv, {
      onInvalid: (problems) => messages.push(...problems.map((problem) => problem.message)),
    });

    expect(messages).toEqual([
      'Skipped programmes[0]: director cannot have role or guest, which only an actor has. Use extraAttributes instead',
    ]);
  });

  test('accepts names XML allows, including Unicode and namespace prefixes', () => {
    const xml = writeXmltv({
      channels: [
        {
          id: 'a',
          displayName: [{ value: 'A' }],
          extraAttributes: { 'xml:lang': 'en', 'data-ünï': '1', '_x.y-z': '2' },
          extra: [{ name: 'ns:élément', attributes: { é: '3' } }],
        },
      ],
    });

    expect(xml).toContain('<channel id="a" xml:lang="en" data-ünï="1" _x.y-z="2">');
    expect(xml).toContain('<ns:élément é="3"/>');
  });

  test('writes a number in an extra attribute as text', () => {
    expect(
      writeXmltv({
        channels: [{ id: 'a', displayName: [{ value: 'A' }], extraAttributes: { lcn: 5 as unknown as string } }],
      }),
    ).toContain('<channel id="a" lcn="5">');
  });
});

describe('Extensions that would make the XML invalid', () => {
  const problems = (xmltv: unknown) => {
    const messages: string[] = [];
    const xml = writeXmltv(xmltv as Xmltv, {
      onInvalid: (batch) => messages.push(...batch.map((p) => p.message)),
    });
    return { xml, messages };
  };
  const channel = (fields: object) => problems({ channels: [{ id: 'a', displayName: [{ value: 'A' }], ...fields }] });

  test.each([['bad name'], ['1st'], ['-x'], [''], ['a>b']])('skips an extra element named %j', (name) => {
    const { xml, messages } = channel({ extra: [{ name }] });

    expect(messages).toEqual([
      `Skipped channels[0]: the name of an extra element or attribute must be a valid XML name, got ${JSON.stringify(name)}`,
    ]);
    expect(xml).not.toContain('<channel');
  });

  test('skips an extra attribute with a name XML does not allow', () => {
    expect(channel({ extraAttributes: { 'a b': '1' } }).messages).toEqual([
      'Skipped channels[0]: the name of an extra element or attribute must be a valid XML name, got "a b"',
    ]);
    expect(channel({ extra: [{ name: 'x', attributes: { '=': '1' } }] }).messages).toHaveLength(1);
    expect(channel({ extra: [{ attributes: {} }] }).messages).toEqual([
      'Skipped channels[0]: the name of an extra element or attribute must be a valid XML name, got undefined',
    ]);
  });

  test('skips an extra attribute that has the name of an attribute the DTD has on the element', () => {
    expect(channel({ extraAttributes: { id: 'two' } }).messages).toEqual([
      'Skipped channels[0]: extraAttributes cannot have id, because the XMLTV DTD has that attribute on this element',
    ]);
    expect(
      problems({ programmes: [{ start, channel: 'a', title: [{ value: 'T', extraAttributes: { lang: 'en' } }] }] })
        .messages,
    ).toHaveLength(1);
    expect(
      problems({ programmes: [{ start, channel: 'a', title: [{ value: 'T' }], extraAttributes: { stop: 'x' } }] })
        .messages,
    ).toHaveLength(1);
    expect(() => writeXmltv({ extraAttributes: { date: '2022' } } as Xmltv)).toThrow(
      'Cannot write tv: extraAttributes cannot have date',
    );
  });

  test('keeps an extra attribute that the DTD has on other elements', () => {
    const { xml, messages } = channel({ extraAttributes: { lang: 'en' } });

    expect(messages).toEqual([]);
    expect(xml).toContain('<channel id="a" lang="en">');
  });

  test.each([[{}], [null], [undefined], [true], [['x']]])('skips an extra attribute whose value is %j', (value) => {
    expect(channel({ extraAttributes: { priority: value } }).messages).toEqual([
      `Skipped channels[0]: extraAttributes.priority must be a string or a number, got ${value === null ? 'null' : Array.isArray(value) ? 'an array' : typeof value}`,
    ]);
    expect(channel({ extra: [{ name: 'x', attributes: { priority: value } }] }).messages).toEqual([
      `Skipped channels[0]: extra.attributes.priority must be a string or a number, got ${value === null ? 'null' : Array.isArray(value) ? 'an array' : typeof value}`,
    ]);
  });

  test('skips extra that is not an array, and ignores it when extensions is false', () => {
    expect(channel({ extra: {} }).messages).toEqual(['Skipped channels[0]: extra must be an array, got object']);
    expect(() => writeXmltv({ extra: {} } as unknown as Xmltv)).toThrow(
      'Cannot write tv: extra must be an array, got object',
    );
    expect(writeXmltv({ extra: {} } as unknown as Xmltv, { extensions: false })).toContain('<tv></tv>');
    expect(channel({ extra: [] }).messages).toEqual([]);
  });

  test('skips extraAttributes that is not an object', () => {
    expect(channel({ extraAttributes: 'x' }).messages).toEqual([
      'Skipped channels[0]: extraAttributes must be an object, got string',
    ]);
  });

  test('ignores extension data when extensions is false', () => {
    const { xml, messages } = problems({
      channels: [
        {
          id: 'a',
          displayName: [{ value: 'A' }],
          extraAttributes: { 'a b': {}, 'id': 'two' },
          extra: [{ name: 'bad name' }],
        },
      ],
    });
    expect(messages).toHaveLength(1);
    expect(
      writeXmltv(
        {
          channels: [
            {
              id: 'a',
              displayName: [{ value: 'A' }],
              extraAttributes: { 'a b': {} as string, 'id': 'two' },
              extra: [{ name: 'bad name' }],
            },
          ],
        },
        { extensions: false },
      ),
    ).toContain('<channel id="a"><display-name>A</display-name></channel>');
    expect(xml).not.toContain('<channel');
  });
});

describe('Characters that an XML reader would change', () => {
  const channel = (id: string, name: string) => ({ id, displayName: [{ value: name }] });

  test('a tab, line feed or carriage return in an attribute is written as a character reference', () => {
    const xml = writeXmltv({ channels: [channel('a\tb\nc\rd', 'A')] });

    expect(xml).toContain('<channel id="a&#9;b&#10;c&#13;d">');
    expect(parseXmltv(xml).channels?.[0].id).toBe('a\tb\nc\rd');
  });

  test('a carriage return in text is written as a character reference, and tabs and line feeds as they are', () => {
    const xml = writeXmltv({ channels: [channel('a', 'one\ttwo\nthree\r\nfour')] });

    expect(xml).toContain('<display-name>one\ttwo\nthree&#13;\nfour</display-name>');
    expect(parseXmltv(xml).channels?.[0].displayName).toEqual([{ value: 'one\ttwo\nthree\r\nfour' }]);
  });

  test('text read with whitespace at its ends in CDATA or entities reads back the same after writing', () => {
    const parsed = parseXmltv(
      `<tv><programme start="20220331180000 +0000" channel="a"><title><![CDATA[ padded ]]></title>` +
        `<desc>&#32;spaced&#9;</desc></programme></tv>`,
    );

    expect(parsed.programmes?.[0].title).toEqual([{ value: 'padded' }]);
    expect(parseXmltv(writeXmltv(parsed))).toEqual(parsed);
  });

  test('a value with a line break is written the same each time it repeats', () => {
    const programme = { start, channel: 'a', title: [{ value: 'T', lang: 'e\nn' }] };
    const xml = writeXmltv({ programmes: [programme, programme] });

    expect(xml.split('<title lang="e&#10;n">').length - 1).toBe(2);
  });
});

describe('Image orientation', () => {
  test.each([
    ['p', 'P'],
    ['l', 'L'],
    ['P', 'P'],
    ['L', 'L'],
  ] as const)('writes orient %s as %s', (orient, written) => {
    const guide: Xmltv = {
      programmes: [{ start, channel: 'a', title: [{ value: 'T' }], image: [{ value: 'i', orient }] }],
    };

    expect(writeXmltv(guide)).toContain(`<image orient="${written}">i</image>`);
    expect(writeXmltv(guide, { extensions: false })).toContain(`<image orient="${written}">i</image>`);
    expect(
      writeXmltv({
        programmes: [
          {
            start,
            channel: 'a',
            title: [{ value: 'T' }],
            image: [{ value: 'i', orient, extraAttributes: { x: '1' } }],
          },
        ],
      }),
    ).toContain(`<image orient="${written}" x="1">i</image>`);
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
  const programme = (fields: object) =>
    write({ programmes: [{ start, channel: 'a', title: [{ value: 'T' }], ...fields }] });

  test('a string in place of a list of text objects throws', () => {
    expect(programme({ title: 'Plain title' })).toThrow(
      new TypeError('Skipped programmes[0]: title must be an array, got string'),
    );
  });

  test('a single object in place of a list throws', () => {
    expect(programme({ title: { value: 'One object' } })).toThrow(
      'Skipped programmes[0]: title must be an array, got object',
    );
  });

  test('a list of strings in place of a list of text objects throws', () => {
    expect(programme({ title: ['Plain title'] })).toThrow(
      'Skipped programmes[0]: title.value must be a string, got undefined',
    );
  });

  test('text that is not a string throws', () => {
    expect(programme({ desc: [{ value: 5 }] })).toThrow(
      'Skipped programmes[0]: desc.value must be a string, got number',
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
    const good = { id: 'a', displayName: [{ value: 'A' }] };

    expect(write({ channels: [good, { id: 'b', displayName: 'B' }] })).toThrow(
      'Skipped channels[1]: displayName must be an array, got string',
    );
    expect(write({ channels: [good, { id: 7 }] })).toThrow('Skipped channels[1]: id must be a string, got number');
    expect(
      write({
        channels: [good],
        programmes: [
          { start, channel: 'a', title: [{ value: 'T' }] },
          { start, channel: {}, title: [{ value: 'T' }] },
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
    expect(programme({ credits: { actor: [{ value: 'Ryan Lee', guest: 'yes' }] } })).toThrow(
      'guest must be a boolean, got string',
    );
    expect(programme({ length: 60 })).toThrow('length must be an object, got number');
    expect(programme({ length: { value: '60', units: 'minutes' } })).toThrow('length.value must be a number');
    expect(programme({ length: { value: 60 } })).toThrow('length.units must be one of seconds, minutes or hours');
    expect(programme({ icon: { src: 'a.png' } })).toThrow('icon must be an array');
    expect(programme({ icon: [{ src: 'a.png', width: {} }] })).toThrow('width must be a string or a number');
    expect(programme({ url: 'https://example.com' })).toThrow('url must be an array');
    expect(programme({ url: [{ value: 1 }] })).toThrow('url.value must be a string');
    expect(programme({ image: 'a.jpg' })).toThrow('image must be an array');
    expect(programme({ image: [{}] })).toThrow('image.value must be a string');
    expect(programme({ episodeNum: {} })).toThrow('episodeNum must be an array');
    expect(programme({ episodeNum: [{ value: 3 }] })).toThrow('episodeNum.value must be a string');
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
    expect(programme({ review: [{ type: 'text' }] })).toThrow('review.value must be a string');
    expect(programme({ language: 'English' })).toThrow('language.value must be a string');
  });

  test('an object that still uses the version 1 key _value is told about the rename', () => {
    const renamed = 'must be a string, got undefined (_value was renamed to value)';

    expect(programme({ title: [{ _value: 'T' }] })).toThrow(`title.value ${renamed}`);
    expect(programme({ url: [{ _value: 'u' }] })).toThrow(`url.value ${renamed}`);
    expect(programme({ image: [{ _value: 'i' }] })).toThrow(`image.value ${renamed}`);
    expect(programme({ credits: { actor: [{ _value: 'A' }] } })).toThrow(`actor.value ${renamed}`);
    expect(programme({ review: [{ _value: 'r', type: 'text' }] })).toThrow(`review.value ${renamed}`);
    expect(programme({ episodeNum: [{ _value: 'e' }] })).toThrow(`episodeNum.value ${renamed}`);
    expect(programme({ length: { _value: 60, units: 'minutes' } })).toThrow(
      'length.value must be a number, got undefined (_value was renamed to value)',
    );
  });

  test('a channel or programme without a field the DTD requires is skipped', () => {
    const channel = (fields: object) => write({ channels: [{ id: 'a', displayName: [{ value: 'A' }], ...fields }] });

    expect(channel({ id: undefined })).toThrow('Skipped channels[0]: id must be a string, got undefined');
    expect(channel({ displayName: undefined })).toThrow(
      'Skipped channels[0]: displayName must be an array with at least one item, got undefined',
    );
    expect(channel({ displayName: [] })).toThrow(
      'Skipped channels[0]: displayName must be an array with at least one item, got an empty array',
    );
    expect(channel({ icon: [{ width: 10 }] })).toThrow('Skipped channels[0]: icon.src must be a string, got undefined');

    expect(programme({ start: undefined })).toThrow('Skipped programmes[0]: start must be a valid Date, got undefined');
    expect(programme({ channel: undefined })).toThrow(
      'Skipped programmes[0]: channel must be a string or a number, got undefined',
    );
    expect(programme({ channel: undefined, clumpidx: '0/1' })).toThrow('channel must be a string or a number');
    expect(programme({ title: undefined })).toThrow(
      'Skipped programmes[0]: title must be an array with at least one item, got undefined',
    );
    expect(programme({ title: [] })).toThrow(
      'Skipped programmes[0]: title must be an array with at least one item, got an empty array',
    );
    expect(programme({ review: [{ value: 'r' }] })).toThrow(
      'Skipped programmes[0]: review.type must be one of text or url, got undefined',
    );
    expect(programme({ length: { value: 60 } })).toThrow(
      'length.units must be one of seconds, minutes or hours, got undefined',
    );
  });

  test('a value outside the list the DTD gives for an attribute is skipped', () => {
    expect(programme({ length: { value: 1, units: 'fortnights' } })).toThrow(
      'Skipped programmes[0]: length.units must be one of seconds, minutes or hours, got "fortnights"',
    );
    expect(programme({ review: [{ value: 'r', type: 'opinion' }] })).toThrow(
      'review.type must be one of text or url, got "opinion"',
    );
    expect(programme({ subtitles: [{ type: 'closed' }] })).toThrow(
      'subtitles.type must be one of teletext, onscreen or deaf-signed, got "closed"',
    );
    expect(programme({ image: [{ value: 'i', type: 'logo' }] })).toThrow(
      'image.type must be one of poster, backdrop, still, person or character, got "logo"',
    );
    expect(programme({ image: [{ value: 'i', size: 4 }] })).toThrow('image.size must be one of 1, 2 or 3, got 4');
    expect(programme({ image: [{ value: 'i', orient: 'X' }] })).toThrow('image.orient must be one of P or L, got "X"');
  });

  test('every value in the lists the DTD gives is written', () => {
    const xml = writeXmltv({
      programmes: [
        {
          start,
          channel: 'a',
          title: [{ value: 'T' }],
          length: { value: 1, units: 'hours' },
          subtitles: [{ type: 'deaf-signed' }],
          review: [{ value: 'r', type: 'url' }],
          image: [{ value: 'i', type: 'still', size: 2, orient: 'l' }],
        },
      ],
    });

    expect(xml).toContain('<length units="hours">1</length>');
    expect(xml).toContain('<subtitles type="deaf-signed"></subtitles>');
    expect(xml).toContain('<review type="url">r</review>');
    expect(xml).toContain('<image type="still" size="2" orient="L">i</image>');
  });

  test('an episode number may still have no value', () => {
    expect(
      writeXmltv({
        programmes: [{ start, channel: 'a', title: [{ value: 'T' }], episodeNum: [{ system: 'onscreen' }] }],
      }),
    ).toContain('<episode-num system="onscreen"></episode-num>');
  });
});

describe('Skipping channels and programmes that cannot be written', () => {
  const good = (channel: string) => ({ start, channel, title: [{ value: 'T' }] });
  const bad = (channel: string) => ({ start, channel, title: 'Plain title' });
  const guide = (programmes: object[]) =>
    ({ channels: [{ id: 'a', displayName: [{ value: 'A' }] }], programmes }) as Xmltv;

  function collect(xmltv: Xmltv, invalidBatch?: number) {
    const calls: XmltvWriteProblem[][] = [];
    const xml = writeXmltv(xmltv, { invalidBatch, onInvalid: (problems) => calls.push(problems) });

    return { xml, calls };
  }

  test('a parsed item with empty or unreadable optional values is still written', () => {
    const xml =
      '<tv><channel id="a"><display-name>A</display-name><display-name></display-name><icon width="x"/></channel>' +
      '<programme start="20220331180000 +0000" stop="" channel="a"><title>T</title><desc lang="en"/>' +
      '<credits><actor guest="maybe">A</actor><director/></credits><length units="minutes">long</length>' +
      '<video><colour>sometimes</colour></video><rating system="x"></rating></programme></tv>';
    const { xml: written, calls } = collect(parseXmltv(xml));

    expect(calls).toEqual([]);
    expect(written).toContain(
      '<channel id="a"><display-name>A</display-name></channel><programme start="20220331180000 +0000" channel="a">' +
        '<title>T</title><credits><actor>A</actor></credits><video></video></programme>',
    );
  });

  test('an invalid item is left out whole and the rest is written', () => {
    const { xml, calls } = collect(guide([good('one'), { ...good('two'), desc: [{ value: 5 }] }, good('three')]));

    expect(parseXmltv(xml).programmes?.map((programme) => programme.channel)).toEqual(['one', 'three']);
    expect(xml).not.toContain('two');
    expect(calls).toEqual([
      [{ section: 'programmes', index: 1, message: 'Skipped programmes[1]: desc.value must be a string, got number' }],
    ]);
  });

  test('an invalid channel is left out and reported', () => {
    const { xml, calls } = collect({
      channels: [
        { id: 'a', displayName: [{ value: 'A' }] },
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

  test('the programmes of a skipped channel are left out, and each is reported', () => {
    const { xml, calls } = collect({
      channels: [
        { id: 'a', displayName: [{ value: 'A' }] },
        { id: 'b', displayName: [] },
        { id: 7 as never, displayName: [{ value: 'C' }] },
      ],
      programmes: [good('a'), good('b'), good('7'), { ...good('b'), title: 'bad' as never }, good('a')],
    });

    expect(parseXmltv(xml).programmes?.map((programme) => programme.channel)).toEqual(['a', 'a']);
    expect(calls.flat().map((problem) => problem.message)).toEqual([
      'Skipped channels[1]: displayName must be an array with at least one item, got an empty array',
      'Skipped channels[2]: id must be a string, got number',
      'Skipped programmes[1]: its channel "b" was left out',
      'Skipped programmes[2]: its channel "7" was left out',
      'Skipped programmes[3]: its channel "b" was left out',
    ]);
  });

  test('throwing from onInvalid for a programme left out for its channel stops the write', () => {
    const messages: string[] = [];
    const stop = () =>
      writeXmltv(
        { channels: [{ id: 'b', displayName: [] }], programmes: [good('a'), good('b'), good('a')] },
        {
          invalidBatch: 1,
          onInvalid: (problems) => {
            messages.push(problems[0].message);
            if (problems[0].section === 'programmes') {
              throw new Error('stop');
            }
          },
        },
      );

    expect(stop).toThrow('stop');
    expect(messages).toEqual([
      'Skipped channels[0]: displayName must be an array with at least one item, got an empty array',
      'Skipped programmes[1]: its channel "b" was left out',
    ]);
  });

  test('a programme whose channel is not a string or a number is checked as usual when a channel is skipped', () => {
    const throwingChannel = {
      start,
      title: [{ value: 'T' }],
      get channel(): string {
        throw new Error('no channel');
      },
    };
    const { xml, calls } = collect({
      channels: [
        { id: 'undefined', displayName: [] },
        { id: 'null', displayName: [] },
      ],
      programmes: [
        { start, title: [{ value: 'T' }] } as never,
        { ...good('x'), channel: null as never },
        { ...good('x'), channel: { toString: 0 } as never },
        throwingChannel as never,
        good('ok'),
      ],
    });

    expect(parseXmltv(xml).programmes?.map((programme) => programme.channel)).toEqual(['ok']);
    expect(calls.flat().map((problem) => problem.message)).toEqual([
      'Skipped channels[0]: displayName must be an array with at least one item, got an empty array',
      'Skipped channels[1]: displayName must be an array with at least one item, got an empty array',
      'Skipped programmes[0]: channel must be a string or a number, got undefined',
      'Skipped programmes[1]: channel must be a string or a number, got null',
      'Skipped programmes[2]: channel must be a string or a number, got object',
      'Skipped programmes[3]: no channel',
    ]);
  });

  test.each([
    [
      'before',
      [
        { id: 'a', displayName: [] },
        { id: 'a', displayName: [{ value: 'A' }] },
      ],
      'Skipped channels[0]: displayName must be an array with at least one item, got an empty array',
    ],
    [
      'after',
      [
        { id: 'a', displayName: [{ value: 'A' }] },
        { id: 'a', displayName: [] },
      ],
      'Skipped channels[1]: displayName must be an array with at least one item, got an empty array',
    ],
  ])('the programmes stay when a skipped channel comes %s a written channel with the same id', (_, list, message) => {
    const { xml, calls } = collect({ channels: list as never, programmes: [good('a'), good('a')] });

    expect(parseXmltv(xml).channels).toHaveLength(1);
    expect(parseXmltv(xml).programmes).toHaveLength(2);
    expect(calls.flat().map((problem) => problem.message)).toEqual([message]);
  });

  test('the programmes are left out when every channel with their id is skipped', () => {
    const { xml } = collect({
      channels: [
        { id: 'a', displayName: [] },
        { id: 'a', displayName: 'A' as never },
        { id: 'b', displayName: [{ value: 'B' }] },
      ],
      programmes: [good('a'), good('b')],
    });

    expect(parseXmltv(xml).programmes?.map((programme) => programme.channel)).toEqual(['b']);
  });

  describe('includeChannels, includeProgrammes and dropProgrammesWithoutChannels', () => {
    const channels = [
      { id: 'a', displayName: [{ value: 'A' }] },
      { id: 'b', displayName: [] },
    ];
    const programmes = [good('a'), good('b'), good('elsewhere')];
    const written = (options: WriteXmltvOptions) => {
      const xml = writeXmltv({ channels, programmes }, { onInvalid: () => {}, ...options });
      const parsed = parseXmltv(xml);
      return {
        channels: parsed.channels?.map((channel) => channel.id),
        programmes: parsed.programmes?.map((programme) => programme.channel),
      };
    };

    test('by default every valid channel and programme is written, including a programme whose channel is not in the guide', () => {
      expect(written({})).toEqual({ channels: ['a'], programmes: ['a', 'elsewhere'] });
    });

    test('includeChannels: false leaves out the channels without checking them, and keeps every programme', () => {
      const problems: XmltvWriteProblem[] = [];
      const xml = writeXmltv(
        { channels, programmes },
        { includeChannels: false, onInvalid: (batch) => problems.push(...batch) },
      );

      expect(parseXmltv(xml)).toEqual({ programmes: parseXmltv(writeXmltv({ programmes })).programmes });
      expect(problems).toEqual([]);
    });

    test('includeProgrammes: false leaves out the programmes', () => {
      expect(written({ includeProgrammes: false })).toEqual({ channels: ['a'], programmes: undefined });
    });

    test('dropProgrammesWithoutChannels leaves out programmes whose channel is not written, without a report', () => {
      const problems: XmltvWriteProblem[] = [];
      const xml = writeXmltv(
        { channels, programmes },
        { dropProgrammesWithoutChannels: true, onInvalid: (batch) => problems.push(...batch) },
      );

      expect(parseXmltv(xml).programmes?.map((programme) => programme.channel)).toEqual(['a']);
      expect(problems.map((problem) => problem.section)).toEqual(['channels']);
      expect(written({ dropProgrammesWithoutChannels: true, includeProgrammes: false })).toEqual({
        channels: ['a'],
        programmes: undefined,
      });
    });

    test('dropProgrammesWithoutChannels leaves out every programme of a guide with no channels', () => {
      expect(writeXmltv({ programmes }, { dropProgrammesWithoutChannels: true })).not.toContain('<programme');
    });

    test('dropProgrammesWithoutChannels with includeChannels: false throws', () => {
      expect(() => writeXmltv({ programmes }, { includeChannels: false, dropProgrammesWithoutChannels: true })).toThrow(
        new TypeError(
          'Cannot write tv: dropProgrammesWithoutChannels cannot be used with includeChannels: false, because every programme would be left out',
        ),
      );
    });

    test.each(['includeChannels', 'includeProgrammes', 'dropProgrammesWithoutChannels'])(
      '%s that is not a boolean throws',
      (name) => {
        expect(() => writeXmltv({ programmes }, { [name]: 'yes' } as WriteXmltvOptions)).toThrow(
          `Cannot write tv: ${name} must be a boolean, got string`,
        );
      },
    );
  });

  test('a programme for a channel the guide does not have is still written', () => {
    const { xml } = collect({ channels: [], programmes: [good('elsewhere')] });

    expect(parseXmltv(xml).programmes?.map((programme) => programme.channel)).toEqual(['elsewhere']);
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

  // A programme that records when the writer first reads it
  const watched = (channel: string, events: string[]) => {
    let read = false;
    return {
      start,
      get channel() {
        if (!read) {
          events.push(`read ${channel}`);
          read = true;
        }
        return channel;
      },
      title: [{ value: 'T' }],
    };
  };

  test('with a batch size of 1, onInvalid is called before the next item is read', () => {
    const events: string[] = [];

    writeXmltv(guide([bad('1'), watched('2', events), bad('3'), watched('4', events)]), {
      invalidBatch: 1,
      onInvalid: (problems) => events.push(`report ${problems[0].index}`),
    });

    expect(events).toEqual(['report 0', 'read 2', 'report 2', 'read 4']);
  });

  test('throwing from onInvalid stops the write before the next item is read', () => {
    const events: string[] = [];
    const stop = () =>
      writeXmltv(guide([good('1'), bad('2'), watched('3', events)]), {
        invalidBatch: 1,
        onInvalid: () => {
          throw new Error('stop');
        },
      });

    expect(stop).toThrow('stop');
    expect(events).toEqual([]);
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

describe('Timestamps', () => {
  test.each([
    ['2022-03-31T18:00:00.000Z', '20220331180000 +0000'],
    ['2022-03-31T18:07:59.999Z', '20220331180759 +0000'],
    ['2024-02-29T23:59:59.000Z', '20240229235959 +0000'],
    ['2024-03-01T00:00:00.000Z', '20240301000000 +0000'],
    ['1970-01-01T00:00:00.000Z', '19700101000000 +0000'],
    ['1969-12-31T23:59:59.999Z', '19691231235959 +0000'],
    ['1900-01-01T00:00:01.000Z', '19000101000001 +0000'],
    ['1800-01-01T00:00:00.000Z', '18000101000000 +0000'],
    ['9999-12-31T23:59:59.999Z', '99991231235959 +0000'],
  ])('%s is written as %s in an attribute and in <date>', (iso, timestamp) => {
    const date = new Date(iso);
    const xml = writeXmltv({
      date,
      programmes: [
        { start: date, stop: date, channel: 'a', title: [{ value: 'T' }], date, previouslyShown: { start: date } },
      ],
    });

    expect(xml).toEqual(
      `${header}<tv date="${timestamp}"><programme start="${timestamp}" stop="${timestamp}" channel="a">` +
        `<title>T</title><date>${timestamp}</date><previously-shown start="${timestamp}"/></programme></tv>`,
    );
  });

  test.each([
    ['+010000-01-01T00:00:00.000Z', 10000],
    ['+275760-09-13T00:00:00.000Z', 275760],
    ['1799-12-31T23:59:59.999Z', 1799],
    ['0042-02-03T04:05:06.000Z', 42],
    ['-000001-01-01T00:00:00.000Z', -1],
  ])('%s is reported, because its year is not between 1800 and 9999', (iso, year) => {
    const messages: string[] = [];
    const date = new Date(iso);
    writeXmltv(
      {
        programmes: [
          { start: date, channel: 'a', title: [{ value: 'T' }] },
          { start, channel: 'a', title: [{ value: 'T' }], stop: date },
        ],
      },
      { onInvalid: (problems) => messages.push(...problems.map((problem) => problem.message)) },
    );

    expect(messages).toEqual([
      `Skipped programmes[0]: start must be a Date in the years 1800 to 9999, got the year ${year}`,
      `Skipped programmes[1]: stop must be a Date in the years 1800 to 9999, got the year ${year}`,
    ]);
    expect(() => writeXmltv({ date })).toThrow(`Cannot write tv: date must be a Date in the years 1800 to 9999`);
  });

  test.each([
    '2022-03-31T18:07:59.000Z',
    '1969-12-31T23:59:59.000Z',
    '1800-01-01T00:00:00.000Z',
    '9999-12-31T23:59:59.000Z',
  ])('%s is read back as the same time', (iso) => {
    const date = new Date(iso);
    const xml = writeXmltv({ programmes: [{ start: date, channel: 'a', title: [{ value: 'T' }] }] });

    expect(parseXmltv(xml).programmes?.[0].start).toEqual(date);
  });

  test('many days in one guide are each written with their own date', () => {
    const programmes: XmltvProgramme[] = [];
    for (let day = 0; day < 200; day++) {
      programmes.push({ start: new Date(Date.UTC(2020, 0, 1 + day, 6, 30)), channel: 'a', title: [{ value: 'T' }] });
    }
    const xml = writeXmltv({ programmes });

    expect(parseXmltv(xml).programmes?.map((programme) => programme.start)).toEqual(
      programmes.map((programme) => programme.start),
    );
  });
});

describe('Markup that repeats', () => {
  test('is written the same each time, whatever was written between', () => {
    const langs = ['en', 'fr', 'de', 'es', 'it', 'pt', 'en', 'a"b', 'a"b', 'en', 'fr'];
    const xml = writeXmltv({
      programmes: langs.map((lang) => ({
        start,
        channel: 'a',
        title: [
          { value: 'T', lang },
          { value: 'U', lang },
        ],
      })),
    });

    expect(xml).toEqual(
      `${header}<tv>` +
        langs
          .map((lang) => {
            const escaped = lang.replace('"', '&quot;');
            return (
              `<programme start="20220331180000 +0000" channel="a"><title lang="${escaped}">T</title>` +
              `<title lang="${escaped}">U</title></programme>`
            );
          })
          .join('') +
        '</tv>',
    );
  });

  test('elements and attributes that are not in the DTD are written the same each time', () => {
    const names = Array.from({ length: 700 }, (_, index) => `x-${index % 300}`);
    const xml = writeXmltv({
      programmes: names.map((name) => ({
        start,
        channel: 'a',
        extraAttributes: { [name]: 'a<b', id: '1' },
        title: [{ value: 'T', extraAttributes: { [name]: '2' } }],
        extra: [
          { name },
          { name, attributes: { [name]: '"' } },
          { name, value: 'a&b', children: [{ name: 'part', attributes: { n: '1' }, value: 'c' }] },
        ],
      })),
    });

    expect(xml).toEqual(
      `${header}<tv>` +
        names
          .map(
            (name) =>
              `<programme start="20220331180000 +0000" channel="a" ${name}="a&lt;b" id="1">` +
              `<title ${name}="2">T</title><${name}/><${name} ${name}="&quot;"/>` +
              `<${name}>a&amp;b<part n="1">c</part></${name}></programme>`,
          )
          .join('') +
        '</tv>',
    );
  });

  test('a number and a string with the same digits are both written', () => {
    const xml = writeXmltv({
      programmes: [3, '3', 3, 2, '2', 3].map((width) => ({
        start,
        channel: 'a',
        title: [{ value: 'T' }],
        icon: [{ src: 's', width: width as never }],
      })),
    });

    expect(xml.split('<icon src="s" width="3"/>').length - 1).toBe(4);
    expect(xml.split('<icon src="s" width="2"/>').length - 1).toBe(2);
  });

  test('an element with extra attributes does not change how the next one is written', () => {
    const title = { value: 'T', lang: 'en' };
    const xml = writeXmltv({
      programmes: [
        { start, channel: 'a', title: [title] },
        { start, channel: 'a', title: [{ ...title, extraAttributes: { x: '1' } }] },
        { start, channel: 'a', title: [title] },
      ],
    });
    const plain = '<programme start="20220331180000 +0000" channel="a"><title lang="en">T</title></programme>';

    expect(xml).toEqual(`${header}<tv>${plain}${plain.replace('lang="en"', 'lang="en" x="1"')}${plain}</tv>`);
    expect(
      writeXmltv(
        { programmes: [{ start, channel: 'a', title: [{ ...title, extraAttributes: { x: '1' } }] }] },
        { extensions: false },
      ),
    ).toEqual(`${header}<tv>${plain}</tv>`);
  });

  test('a value of the wrong type is reported every time it is written', () => {
    const bad = { start, channel: 'a', title: [{ value: 'T' }], image: [{ value: 'a.jpg', size: {} }] } as never;
    const good = { start, channel: 'a', title: [{ value: 'T' }], image: [{ value: 'a.jpg', size: 3 }] } as never;
    const calls: XmltvWriteProblem[][] = [];
    const xml = writeXmltv({ programmes: [bad, good, bad, good] }, { onInvalid: (problems) => calls.push(problems) });

    expect(calls[0].map((problem) => problem.message)).toEqual([
      'Skipped programmes[0]: image.size must be one of 1, 2 or 3, got object',
      'Skipped programmes[2]: image.size must be one of 1, 2 or 3, got object',
    ]);
    expect(xml.split('<image size="3">a.jpg</image>').length - 1).toBe(2);
  });
});

describe('A guide that is long enough to be written in chunks', () => {
  // About 5.7 million characters
  const large = makeDenseGuide(40, 3, 24);
  const programmes = large.programmes ?? [];
  const open = `${header}<tv>`;
  const close = '</tv>';
  // The text of some programmes, written as a guide that is too short to be written in chunks
  const writeBody = (part: XmltvProgramme[]) => {
    let body = '';
    for (let from = 0; from < part.length; from += 500) {
      body += writeXmltv({ programmes: part.slice(from, from + 500) }).slice(open.length, -close.length);
    }
    return body;
  };

  test('is the same as its parts written one after the other', () => {
    const xml = writeXmltv(large);
    const channels = writeXmltv({ ...large, programmes: [] });

    expect(xml.length).toBeGreaterThan(5_000_000);
    expect(xml === channels.slice(0, -close.length) + writeBody(programmes) + close).toBe(true);
  });

  test('leaves out an invalid programme wherever it is', () => {
    const isBad = (index: number) => index % 97 === 0;
    const damaged = programmes.map((programme, index) =>
      isBad(index) ? { ...programme, title: 'T' as never } : programme,
    );
    const calls: XmltvWriteProblem[][] = [];
    const xml = writeXmltv(
      { programmes: damaged },
      { invalidBatch: 10, onInvalid: (problems) => calls.push(problems) },
    );

    expect(xml === open + writeBody(programmes.filter((_, index) => !isBad(index))) + close).toBe(true);
    expect(calls.flat().map((problem) => problem.index)).toEqual(programmes.map((_, index) => index).filter(isBad));
  });

  test('is not affected by onInvalid writing another long guide', () => {
    const damaged = programmes.map((programme, index) =>
      index === 2000 ? { ...programme, title: 'T' as never } : programme,
    );
    let inner = '';
    const xml = writeXmltv(
      { programmes: damaged },
      {
        invalidBatch: 1,
        onInvalid: () => {
          inner = writeXmltv({ programmes });
        },
      },
    );

    expect(inner === open + writeBody(programmes) + close).toBe(true);
    expect(xml === open + writeBody(programmes.filter((_, index) => index !== 2000)) + close).toBe(true);
  });
});

describe('Writing each element on its own line', () => {
  const indentedHeader = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE tv SYSTEM "xmltv.dtd">\n';
  const document: Xmltv = {
    sourceInfoName: 'test',
    channels: [{ id: 'a', displayName: [{ value: 'A', lang: 'en' }], icon: [{ src: 'a.png' }] }],
    programmes: [
      {
        start,
        channel: 'a',
        title: [{ value: 'News & weather', lang: 'en' }],
        credits: { actor: [{ value: 'Ann', role: 'Host', image: [{ value: 'ann.jpg' }] }] },
        date: start,
        length: { value: 30, units: 'minutes' },
        video: { present: true, aspect: '16:9' },
        audio: { stereo: 'stereo' },
        previouslyShown: { channel: 'b' },
        premiere: true,
        new: true,
        subtitles: [{ type: 'teletext', language: { value: 'English' } }, { type: 'onscreen' }],
        rating: [{ value: 'PG', system: 'BBFC', icon: [{ src: 'pg.png' }] }],
        extra: [
          { name: 'x-list', children: [{ name: 'x-item', value: 'one', children: [{ name: 'x-part' }] }] },
          { name: 'x-empty' },
        ],
      },
    ],
  };

  const lines = [
    '<tv source-info-name="test">',
    '_<channel id="a">',
    '__<display-name lang="en">A</display-name>',
    '__<icon src="a.png"/>',
    '_</channel>',
    '_<programme start="20220331180000 +0000" channel="a">',
    '__<title lang="en">News &amp; weather</title>',
    '__<credits>',
    '___<actor role="Host">Ann<image>ann.jpg</image></actor>',
    '__</credits>',
    '__<date>20220331180000 +0000</date>',
    '__<length units="minutes">30</length>',
    '__<video>',
    '___<present>yes</present>',
    '___<aspect>16:9</aspect>',
    '__</video>',
    '__<audio>',
    '___<stereo>stereo</stereo>',
    '__</audio>',
    '__<previously-shown channel="b"/>',
    '__<premiere></premiere>',
    '__<new/>',
    '__<subtitles type="teletext">',
    '___<language>English</language>',
    '__</subtitles>',
    '__<subtitles type="onscreen"></subtitles>',
    '__<rating system="BBFC">',
    '___<value>PG</value>',
    '___<icon src="pg.png"/>',
    '__</rating>',
    '__<x-list>',
    '___<x-item>one<x-part/></x-item>',
    '__</x-list>',
    '__<x-empty/>',
    '_</programme>',
    '</tv>',
    '',
  ];
  const getExpected = (indent: string) =>
    indentedHeader + lines.map((line) => line.replace(/^_+/, (levels) => indent.repeat(levels.length))).join('\n');

  test.each([
    ['two spaces', '  '],
    ['a tab', '\t'],
    ['an empty string, which only adds the line breaks', ''],
  ])('with %s', (_, indent) => {
    expect(writeXmltv(document, { indent })).toEqual(getExpected(indent));
  });

  test('the indented document parses to the same object as the one on one line', () => {
    for (const guideToWrite of [document, makeDenseGuide(3, 2, 5), parseXmltv(example)]) {
      for (const extensions of [true, false]) {
        const indented = writeXmltv(guideToWrite, { indent: '  ', extensions });

        expect(parseXmltv(indented)).toEqual(parseXmltv(writeXmltv(guideToWrite, { extensions })));
      }
    }
  });

  test('writes with different indents, and with none, do not change each other', () => {
    const onOneLine = writeXmltv(document);

    expect(writeXmltv(document, { indent: '  ' })).toEqual(getExpected('  '));
    expect(writeXmltv(document)).toEqual(onOneLine);
    expect(writeXmltv(document, { indent: '\t' })).toEqual(getExpected('\t'));
    expect(writeXmltv(document, { indent: '  ' })).toEqual(getExpected('  '));
    expect(writeXmltv(document)).toEqual(onOneLine);
  });

  test('<video> and <audio> with extra content are indented the same way', () => {
    const xml = writeXmltv(
      {
        programmes: [
          {
            start,
            channel: 'a',
            title: [{ value: 'T' }],
            video: { present: true, extraAttributes: { x: '1' }, extra: [{ name: 'x-codec', value: 'h264' }] },
            audio: { extra: [{ name: 'x-codec' }] },
          },
        ],
      },
      { indent: ' ' },
    );

    expect(xml).toEqual(
      indentedHeader +
        [
          '<tv>',
          ' <programme start="20220331180000 +0000" channel="a">',
          '  <title>T</title>',
          '  <video x="1">',
          '   <present>yes</present>',
          '   <x-codec>h264</x-codec>',
          '  </video>',
          '  <audio>',
          '   <x-codec/>',
          '  </audio>',
          ' </programme>',
          '</tv>',
          '',
        ].join('\n'),
    );
  });

  test('a skipped item leaves no line behind', () => {
    const programme = (channel: string) => ({ start, channel, title: [{ value: 'T' }] });
    const broken = { start, channel: 'b', title: [{ value: 'T' }], credits: { actor: 'Ann' } } as never;
    const onInvalid = vi.fn();
    const xml = writeXmltv({ programmes: [programme('a'), broken, programme('c')] }, { indent: '  ', onInvalid });

    expect(onInvalid).toHaveBeenCalledOnce();
    expect(xml).toEqual(writeXmltv({ programmes: [programme('a'), programme('c')] }, { indent: '  ' }));
  });

  test('a document where every item is skipped has an empty <tv>', () => {
    const xml = writeXmltv(
      { programmes: [{ start, channel: 'a', title: 'T' } as never] },
      { indent: '  ', onInvalid: () => {} },
    );

    expect(xml).toEqual(`${indentedHeader}<tv></tv>\n`);
  });

  test('onInvalid can write with another indent', () => {
    const programme = (channel: string) => ({ start, channel, title: [{ value: 'T' }], video: { present: true } });
    const guideToWrite = { programmes: [programme('a'), { ...programme('b'), title: 'T' } as never, programme('c')] };
    let inner = '';
    const xml = writeXmltv(guideToWrite, {
      indent: '  ',
      invalidBatch: 1,
      onInvalid: () => {
        inner = writeXmltv({ programmes: [programme('z')] }, { indent: '\t' });
      },
    });

    expect(inner).toEqual(writeXmltv({ programmes: [programme('z')] }, { indent: '\t' }));
    expect(xml).toEqual(writeXmltv({ programmes: [programme('a'), programme('c')] }, { indent: '  ' }));
  });

  test.each([['x'], ['\n'], [' -'], [2], [null]])('an indent of %j is an error', (indent) => {
    expect(() => writeXmltv(document, { indent: indent as never })).toThrow(
      'Cannot write tv: indent must be a string that only has spaces and tabs',
    );
  });
});
