import fs from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { parseXmltv, writeXmltv } from '../src/main.ts';
import { xmltvTimestampToUtcDate } from '../src/utils.ts';

const read = (file: string) => fs.readFileSync(`./tests/fixtures/${file}`, { encoding: 'utf-8' });

const programme = (inner: string, attributes = '') =>
  `<tv><programme start="20220331180000 +0000" channel="a"${attributes}><title>T</title>${inner}</programme></tv>`;

describe('Reading XML', () => {
  test('leaves out comments', () => {
    expect(parseXmltv(read('comments.xml')).programmes).toEqual([
      {
        title: [{ value: 'Breaking Bad' }],
        start: new Date('2022-03-31T15:00:00.000Z'),
        stop: new Date('2022-03-31T16:00:00.000Z'),
        channel: 'channel_one',
      },
    ]);
  });

  test('skips the XML declaration, the doctype and processing instructions', () => {
    const xml =
      '<?xml version="1.0"?><!DOCTYPE tv SYSTEM "xmltv.dtd"><?style a?><tv><?note b?><channel id="1"><display-name>One</display-name></channel></tv>';

    expect(parseXmltv(xml)).toEqual({ channels: [{ id: '1', displayName: [{ value: 'One' }] }] });
  });

  test.each([
    ['a comment', '<!DOCTYPE tv [<!-- > <tv/> -->]>'],
    ['an entity value', '<!DOCTYPE tv [<!ENTITY x "<foo/><tv/>">]>'],
    ['a single-quoted entity value', "<!DOCTYPE tv [<!ENTITY x '>]><tv/>'>]>"],
    ['a processing instruction', '<!DOCTYPE tv [<?pi > <tv/> ?>]>'],
    ['a quoted system identifier', '<!DOCTYPE tv SYSTEM "a>b.dtd">'],
    [
      'element and attribute declarations',
      '<!DOCTYPE tv SYSTEM "xmltv.dtd" [<!ELEMENT tv ANY><!ATTLIST tv a CDATA "x">]>',
    ],
  ])('skips a doctype that has a > inside %s', (_label, doctype) => {
    expect(parseXmltv(`<?xml version="1.0"?>${doctype}<tv source-info-name="Guide"/>`)).toEqual({
      sourceInfoName: 'Guide',
    });
  });

  test('returns an empty object when there is no tv element', () => {
    expect(parseXmltv('')).toEqual({});
    expect(parseXmltv('</tv><tv></tv>')).toEqual({});
    expect(parseXmltv('just text')).toEqual({});
    expect(parseXmltv('<guide><channel id="1"></channel></guide>')).toEqual({});
  });

  test('ignores content after </tv> and warns about it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      expect(parseXmltv('<tv source-info-name="x"></tv>\n<foo></bar>')).toEqual({ sourceInfoName: 'x' });
      expect(parseXmltv('<tv/><tv source-info-name="second"/>')).toEqual({});
      expect(parseXmltv('<tv/>\n<!-- unfinished')).toEqual({});
      expect(parseXmltv('<tv/><!-- a --><?pi unfinished')).toEqual({});
      expect(warn.mock.calls).toEqual([
        ['parseXmltv ignored the content after </tv> at line 2, column 1'],
        ['parseXmltv ignored the content after </tv> at line 1, column 6'],
        ['parseXmltv ignored the content after </tv> at line 2, column 1'],
        ['parseXmltv ignored the content after </tv> at line 1, column 16'],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  test('does not warn about whitespace, comments or processing instructions after </tv>', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      expect(parseXmltv('<tv/>\n<!-- end -->\n<?pi x?>\r\n')).toEqual({});
      expect(parseXmltv('<tv></tv>')).toEqual({});
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  test('trims text and ignores whitespace between elements', () => {
    const xml = '<tv>\n  <channel id="1">\n    <display-name>  Channel 1\n</display-name>\n  </channel>\n</tv>';

    expect(parseXmltv(xml)).toEqual({ channels: [{ id: '1', displayName: [{ value: 'Channel 1' }] }] });
  });

  test('decodes entities in text and attribute values', () => {
    const parsed = parseXmltv(
      '<tv><programme start="20220331180000 +0000" channel="a&amp;b"><title>Tom &amp; Jerry &lt;3 &#169;</title></programme></tv>',
    );

    expect(parsed.programmes?.[0].channel).toEqual('a&b');
    expect(parsed.programmes?.[0].title[0].value).toEqual('Tom & Jerry <3 ©');
  });

  test('keeps the text of a CDATA section as written', () => {
    const parsed = parseXmltv(programme('<desc><![CDATA[1 < 2 &amp; <b>bold</b>]]></desc>'));

    expect(parsed.programmes?.[0].desc).toEqual([{ value: '1 < 2 &amp; <b>bold</b>' }]);
  });

  test('reads attributes in double quotes, single quotes and without quotes', () => {
    const parsed = parseXmltv(
      `<tv><channel id='one'><display-name>D</display-name><icon src="a.png" width=10 height = "20" /></channel></tv>`,
    );

    expect(parsed.channels).toEqual([
      { id: 'one', displayName: [{ value: 'D' }], icon: [{ src: 'a.png', width: 10, height: 20 }] },
    ]);
  });

  test('reads elements that close themselves', () => {
    const parsed = parseXmltv(programme('<previously-shown start="20220330180000 +0000"/><new/>'));

    expect(parsed.programmes?.[0].previouslyShown).toEqual({ start: new Date('2022-03-30T18:00:00.000Z') });
    expect(parsed.programmes?.[0].new).toBe(true);
  });

  test('reads elements in any order, since many real files do not follow the order of the DTD', () => {
    const parsed = parseXmltv(
      '<tv><programme channel="a" start="20220331180000 +0000"><new/><image>p.jpg</image>' +
        '<rating><icon src="pg.png"/><value>PG</value></rating><desc>D</desc><title>T</title><date>2021</date></programme>' +
        '<channel id="a"><url>u</url><display-name>A</display-name></channel></tv>',
    );

    expect(parsed).toEqual({
      programmes: [
        {
          channel: 'a',
          start: new Date('2022-03-31T18:00:00.000Z'),
          new: true,
          image: [{ value: 'p.jpg' }],
          rating: [{ value: 'PG', icon: [{ src: 'pg.png' }] }],
          desc: [{ value: 'D' }],
          title: [{ value: 'T' }],
          date: new Date('2021-01-01T00:00:00.000Z'),
        },
      ],
      channels: [{ id: 'a', url: [{ value: 'u' }], displayName: [{ value: 'A' }] }],
    });
  });

  test('converts timestamps, numbers and yes or no values', () => {
    const parsed = parseXmltv(
      programme(
        '<credits><actor role="Karl" guest="yes">Ryan Lee</actor></credits><date>2021</date>' +
          '<length units="minutes">60</length><video><present>yes</present><colour>no</colour><aspect>16:9</aspect></video>' +
          '<image size="3">a.jpg</image>',
      ),
    );

    expect(parsed.programmes?.[0]).toMatchObject({
      credits: { actor: [{ value: 'Ryan Lee', role: 'Karl', guest: true }] },
      date: new Date('2021-01-01T00:00:00.000Z'),
      length: { value: 60, units: 'minutes' },
      video: { present: true, colour: false, aspect: '16:9' },
      image: [{ value: 'a.jpg', size: 3 }],
    });
  });

  test('leaves out an element that is stored as its text when it has no text', () => {
    const parsed = parseXmltv(programme('<date></date><video><present/><aspect>4:3</aspect></video>'));

    expect(parsed.programmes?.[0]).not.toHaveProperty('date');
    expect(parsed.programmes?.[0].video).toEqual({ aspect: '4:3' });
  });
});

describe('Malformed XML', () => {
  test('throws on a close tag that closes a different element', () => {
    expect(() => parseXmltv(read('broken.xml'))).toThrowError(
      'Unexpected close tag </programme> (expected </title>) at line 9, column 14',
    );
    expect(() => parseXmltv('<tv><channel></tv>')).toThrowError(
      'Unexpected close tag </tv> (expected </channel>) at line 1, column 18',
    );
    expect(() => parseXmltv('<tv><channel id="1"></channels></tv>')).toThrowError(
      'Unexpected close tag </channels> (expected </channel>)',
    );
  });

  test('accepts whitespace before the end of a close tag', () => {
    expect(parseXmltv('<tv><channel id="1"><display-name>D</display-name></channel\n></tv >')).toEqual({
      channels: [{ id: '1', displayName: [{ value: 'D' }] }],
    });
  });

  test.each([
    [
      '<tv><channel id="1"><display-name>One',
      'Unexpected end of input (expected </display-name>) at line 1, column 38',
    ],
    ['<tv><channel id="1"', 'Unexpected end of input (expected </channel>)'],
    ['<tv><channel id="1"><lcn>5', 'Unexpected end of input (expected </lcn>)'],
    ['<tv><channel id="1"><lcn a="1"', 'Unexpected end of input (expected </lcn>)'],
    ['<tv>', 'Unexpected end of input (expected </tv>)'],
    ['<tv><channel id="1"></channel', 'Unexpected end of input (expected </channel>)'],
    ['<tv></', 'Unexpected end of input (expected </tv>)'],
    ['<tv><channel id="1"><', 'Unexpected end of input (expected </channel>)'],
    ['<tv><channel id="1"><lcn>5<', 'Unexpected end of input (expected </lcn>)'],
    ['<tv><channel id="1"><displ', 'Unexpected end of input (expected </channel>)'],
    ['<', 'Unexpected end of input'],
    ['<tv/', 'Unexpected end of input (expected </tv>)'],
    ['<tv source-info-name="x" /', 'Unexpected end of input (expected </tv>)'],
    ['<tv><channel id="1"><lcn/', 'Unexpected end of input (expected </lcn>)'],
  ])('throws when the input ends inside an element: %s', (xml, message) => {
    expect(() => parseXmltv(xml)).toThrowError(message);
  });

  test('reads an unclosed comment, CDATA section or quoted value to the end of the input', () => {
    expect(() => parseXmltv('<tv><!-- never closed')).toThrowError('Unexpected end of input (expected </tv>)');
    expect(() => parseXmltv('<tv><channel id="1><display-name>One')).toThrowError('Unexpected end of input');
    expect(() => parseXmltv(programme('<desc><![CDATA[never closed'))).toThrowError('Unexpected end of input');
  });

  test('throws when unknown elements are nested very deeply', () => {
    expect(() => parseXmltv(`<tv>${'<a>'.repeat(100_000)}`)).toThrowError('Elements are nested more than 256 deep');
  });

  test.each([
    ['< repeated', '<'.repeat(200_000)],
    ['<tv> then < repeated', `<tv>${'<'.repeat(200_000)}`],
    ['<tv> then <a repeated', `<tv>${'<a '.repeat(100_000)}`],
    ['<tv> then & repeated', `<tv><channel id="${'&'.repeat(200_000)}">`],
    ['<tv> then unclosed quotes', `<tv>${'<a b="'.repeat(50_000)}`],
    ['<tv> then unclosed comments', `<tv>${'<!--'.repeat(100_000)}`],
    ['<tv> then many unknown elements', `<tv>${'<a></a>'.repeat(50_000)}`],
    ['<tv> then unclosed quotes in programmes', `<tv>${'<programme start="'.repeat(50_000)}`],
    ['<tv> then unclosed titles', `<tv><programme>${'<title>'.repeat(100_000)}`],
    [
      'channels and programmes that alternate',
      `<tv>${'<channel id="1"><display-name>D</display-name></channel><programme start="20220331180000 +0000" channel="1"><title>T</title></programme>'.repeat(20_000)}</tv>`,
    ],
    ['children that are out of order', programme('<desc>d</desc><title>t</title>'.repeat(20_000))],
    ['comments between children', programme('<!-- c --><desc>d</desc>'.repeat(20_000))],
    ['empty elements that are left out', programme('<desc/><title></title>'.repeat(20_000))],
    [
      'a timestamp of minuses followed by spaces',
      `<tv><programme start="${'-'.repeat(40_000)}${' '.repeat(40_000)}" channel="a"></programme></tv>`,
    ],
  ])('takes linear time on %s', (_label, xml) => {
    const start = performance.now();

    try {
      parseXmltv(xml);
    } catch {
      // Most of these inputs are not valid, and only the time taken matters here
    }

    // A quadratic scan takes several seconds on these inputs
    expect(performance.now() - start).toBeLessThan(250);
  });

  test('reads every item of the valid inputs above', () => {
    const alternating = parseXmltv(
      `<tv>${'<channel id="1"><display-name>D</display-name></channel><programme start="20220331180000 +0000" channel="1"><title>T</title></programme>'.repeat(20_000)}</tv>`,
    );
    expect(alternating.channels).toHaveLength(20_000);
    expect(alternating.programmes).toHaveLength(20_000);

    const outOfOrder = parseXmltv(programme('<desc>d</desc><title>t</title>'.repeat(20_000))).programmes?.[0];
    expect(outOfOrder?.desc).toHaveLength(20_000);
    expect(outOfOrder?.title).toHaveLength(20_001);

    expect(parseXmltv(programme('<!-- c --><desc>d</desc>'.repeat(20_000))).programmes?.[0].desc).toHaveLength(20_000);

    const empty = parseXmltv(programme('<desc/><title></title>'.repeat(20_000))).programmes?.[0];
    expect(empty?.title).toEqual([{ value: 'T' }]);
    expect(empty?.desc).toBeUndefined();
  });
});

describe('Elements that differ from a plain text element', () => {
  test('keeps every country of a programme', () => {
    const parsed = parseXmltv(programme('<country lang="en">US</country><country>GB</country>'));

    expect(parsed.programmes?.[0].country).toEqual([{ value: 'US', lang: 'en' }, { value: 'GB' }]);
  });

  test('reads an empty premiere or last-chance as true', () => {
    const parsed = parseXmltv(programme('<premiere/><last-chance></last-chance>'));

    expect(parsed.programmes?.[0].premiere).toBe(true);
    expect(parsed.programmes?.[0].lastChance).toBe(true);
  });

  test('keeps the attributes of an empty premiere or last-chance, with empty text so it can be written', () => {
    const xml = programme('<premiere lang="en"/><last-chance x="1"></last-chance>');
    const parsed = parseXmltv(xml);

    expect(parsed.programmes?.[0].premiere).toEqual({ lang: 'en', value: '' });
    expect(parsed.programmes?.[0].lastChance).toEqual({ extraAttributes: { x: '1' }, value: '' });
    expect(writeXmltv(parsed)).toContain('<premiere lang="en"></premiere><last-chance x="1"></last-chance>');
  });

  test('keeps the text and language of a premiere or last-chance', () => {
    const parsed = parseXmltv(
      programme('<premiere lang="en">First showing</premiere><last-chance>Last showing</last-chance>'),
    );

    expect(parsed.programmes?.[0].premiere).toEqual({ value: 'First showing', lang: 'en' });
    expect(parsed.programmes?.[0].lastChance).toEqual({ value: 'Last showing' });
  });

  test('gives an episode-num without a system the DTD default of onscreen', () => {
    const parsed = parseXmltv(
      programme('<episode-num>S01E01</episode-num><episode-num system="xmltv_ns">0.0.</episode-num>'),
    );

    expect(parsed.programmes?.[0].episodeNum).toEqual([
      { value: 'S01E01', system: 'onscreen' },
      { value: '0.0.', system: 'xmltv_ns' },
    ]);
  });
});

describe('Content that is not in the XMLTV DTD', () => {
  test('keeps role and guest on people other than actors in extraAttributes', () => {
    const credits = parseXmltv(
      programme(
        '<credits><director guest="special" role="x">D</director><actor role="Homer" guest="yes">A</actor>' +
          '<presenter role="host">P</presenter></credits>',
      ),
    ).programmes?.[0].credits;

    expect(credits).toEqual({
      director: [{ value: 'D', extraAttributes: { guest: 'special', role: 'x' } }],
      actor: [{ value: 'A', role: 'Homer', guest: true }],
      presenter: [{ value: 'P', extraAttributes: { role: 'host' } }],
    });
  });

  test('keeps unknown attributes in extraAttributes', () => {
    const parsed = parseXmltv(
      '<tv region="uk"><channel id="1" uniqueID="u1"><display-name eit="2">One</display-name></channel></tv>',
    );

    expect(parsed).toEqual({
      extraAttributes: { region: 'uk' },
      channels: [
        {
          id: '1',
          extraAttributes: { uniqueID: 'u1' },
          displayName: [{ value: 'One', extraAttributes: { eit: '2' } }],
        },
      ],
    });
  });

  test('keeps unknown elements in extra, with their attributes, text and children', () => {
    const parsed = parseXmltv(
      '<tv><channel id="1"><display-name>D</display-name><lcn>5</lcn><crid type="series">abc<part n="1">one &amp; two</part><live/></crid></channel><source/></tv>',
    );

    expect(parsed).toEqual({
      channels: [
        {
          id: '1',
          displayName: [{ value: 'D' }],
          extra: [
            { name: 'lcn', value: '5' },
            {
              name: 'crid',
              attributes: { type: 'series' },
              children: ['abc', { name: 'part', attributes: { n: '1' }, value: 'one & two' }, { name: 'live' }],
            },
          ],
        },
      ],
      extra: [{ name: 'source' }],
    });
  });

  test('keeps the text and child elements of an unknown element in order', () => {
    const extra = (inner: string) =>
      parseXmltv(`<tv><channel id="1"><display-name>D</display-name><note>${inner}</note></channel></tv>`).channels?.[0]
        .extra?.[0];

    expect(extra('before<b/>after')).toEqual({ name: 'note', children: ['before', { name: 'b' }, 'after'] });
    expect(extra('<b/>after')).toEqual({ name: 'note', children: [{ name: 'b' }, 'after'] });
    expect(extra('Hello <b>world</b>!')).toEqual({
      name: 'note',
      children: ['Hello ', { name: 'b', value: 'world' }, '!'],
    });
    expect(extra('a &amp; <!-- c --><![CDATA[<b>]]> <i/> c')).toEqual({
      name: 'note',
      children: ['a & <b> ', { name: 'i' }, ' c'],
    });
    expect(extra(' <![CDATA[a]]><b/>')).toEqual({ name: 'note', children: [' a', { name: 'b' }] });
    expect(extra('\n  <![CDATA[]]>\n  <b/>')).toEqual({ name: 'note', children: [{ name: 'b' }] });
    expect(extra('<![CDATA[ ]]><b/><![CDATA[\t]]>')).toEqual({ name: 'note', children: [{ name: 'b' }] });
    expect(extra('a<![CDATA[ ]]><b/>')).toEqual({ name: 'note', children: ['a ', { name: 'b' }] });
  });

  test('leaves out the whitespace between the child elements of an unknown element', () => {
    expect(
      parseXmltv(
        '<tv><channel id="1"><display-name>D</display-name>\n  <note>\n    <a>1</a>\n    <b>2</b>\n  </note>\n</channel></tv>',
      ).channels?.[0].extra,
    ).toEqual([
      {
        name: 'note',
        children: [
          { name: 'a', value: '1' },
          { name: 'b', value: '2' },
        ],
      },
    ]);
    expect(
      parseXmltv('<tv><channel id="1"><display-name>D</display-name><note>  x  </note></channel></tv>').channels?.[0]
        .extra,
    ).toEqual([{ name: 'note', value: 'x' }]);
    expect(
      parseXmltv('<tv><channel id="1"><display-name>D</display-name><note><![CDATA[ x ]]>&#32;</note></channel></tv>')
        .channels?.[0].extra,
    ).toEqual([{ name: 'note', value: 'x' }]);
  });

  test('skips comments and keeps CDATA text inside an unknown element', () => {
    const parsed = parseXmltv(
      '<tv><channel id="1"><display-name>D</display-name><note><!-- hidden --><![CDATA[a < b]]><?pi x?></note></channel></tv>',
    );

    expect(parsed.channels?.[0].extra).toEqual([{ name: 'note', value: 'a < b' }]);
  });

  test('treats a DTD element under a parent the DTD does not give it as unknown', () => {
    const parsed = parseXmltv(programme('<value>5</value><display-name lang="en">One</display-name>'));

    expect(parsed.programmes?.[0].extra).toEqual([
      { name: 'value', value: '5' },
      { name: 'display-name', attributes: { lang: 'en' }, value: 'One' },
    ]);
  });

  test('treats a DTD attribute on an element the DTD does not allow it on as unknown', () => {
    const parsed = parseXmltv(
      '<tv><channel id="1" start="20220101000000 +0000"><display-name>D</display-name></channel></tv>',
    );

    expect(parsed.channels).toEqual([
      { id: '1', displayName: [{ value: 'D' }], extraAttributes: { start: '20220101000000 +0000' } },
    ]);
  });

  test('drops unknown children of an element that only holds text or attributes', () => {
    const parsed = parseXmltv(programme('<desc>Text<b>bold</b></desc><icon src="a.png"><size>1</size></icon>'));

    expect(parsed.programmes?.[0].desc).toEqual([{ value: 'Text' }]);
    expect(parsed.programmes?.[0].icon).toEqual([{ src: 'a.png' }]);
  });

  test('drops unknown attributes of an element that is stored as its text', () => {
    const parsed = parseXmltv(programme('<date precision="year">2021</date><new reason="x"/>'));

    expect(parsed.programmes?.[0].date).toEqual(new Date('2021-01-01T00:00:00.000Z'));
    expect(parsed.programmes?.[0].new).toBe(true);
  });

  test('stores an unknown attribute that has no value as an empty string', () => {
    expect(parseXmltv('<tv><channel id="1" hidden><display-name>D</display-name></channel></tv>').channels).toEqual([
      { id: '1', displayName: [{ value: 'D' }], extraAttributes: { hidden: '' } },
    ]);
  });

  test('keeps names such as __proto__ as ordinary keys and leaves Object.prototype alone', () => {
    const parsed = parseXmltv(
      '<tv><channel id="1" __proto__="a" constructor="b"><display-name>D</display-name><__proto__ __proto__="c">d</__proto__></channel></tv>',
    );
    const channel = parsed.channels?.[0];

    expect(Object.keys(channel?.extraAttributes ?? {})).toEqual(['__proto__', 'constructor']);
    expect(Object.getOwnPropertyDescriptor(channel?.extraAttributes, '__proto__')?.value).toBe('a');
    expect(channel?.extra?.[0].name).toBe('__proto__');
    expect(Object.getOwnPropertyDescriptor(channel?.extra?.[0].attributes, '__proto__')?.value).toBe('c');
    expect(Object.getPrototypeOf(channel)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).a).toBeUndefined();
  });
});

describe('Elements that are not written the usual way', () => {
  test('reads children that are not in the order the DTD gives', () => {
    const parsed = parseXmltv(
      programme(
        '<desc>D</desc><category>A</category><title>U</title><category>B</category><date>2020</date><date>2021</date>',
      ),
    );

    expect(parsed.programmes?.[0]).toEqual({
      start: new Date('2022-03-31T18:00:00.000Z'),
      channel: 'a',
      title: [{ value: 'T' }, { value: 'U' }],
      desc: [{ value: 'D' }],
      category: [{ value: 'A' }, { value: 'B' }],
      date: new Date('2021-01-01T00:00:00.000Z'),
    });
  });

  test('reads channels and programmes that alternate', () => {
    const parsed = parseXmltv(
      '<tv><channel id="1"><display-name>D</display-name></channel><programme start="2022" channel="1"><title>A</title></programme><channel id="2"><display-name>D</display-name></channel><programme start="2022" channel="2"><title>B</title></programme></tv>',
    );

    expect(parsed.channels).toEqual([
      { id: '1', displayName: [{ value: 'D' }] },
      { id: '2', displayName: [{ value: 'D' }] },
    ]);
    expect(parsed.programmes?.map((item) => item.channel)).toEqual(['1', '2']);
  });

  test('reads a long list of the same element', () => {
    const parsed = parseXmltv(
      programme('<keyword>a</keyword><keyword>b</keyword><keyword>c</keyword><keyword>d</keyword>'),
    );

    expect(parsed.programmes?.[0].keyword).toEqual([{ value: 'a' }, { value: 'b' }, { value: 'c' }, { value: 'd' }]);
  });

  test('reads known attributes that come after an unknown attribute', () => {
    const parsed = parseXmltv(
      '<tv><programme uniqueID="x" start="20220331180000 +0000" channel="a"><title lang="en">T</title><desc>D</desc></programme></tv>',
    );

    expect(parsed.programmes).toEqual([
      {
        extraAttributes: { uniqueID: 'x' },
        start: new Date('2022-03-31T18:00:00.000Z'),
        channel: 'a',
        title: [{ value: 'T', lang: 'en' }],
        desc: [{ value: 'D' }],
      },
    ]);
  });

  test('reads comments, processing instructions and unknown elements between children', () => {
    const parsed = parseXmltv(programme('<!-- c --><desc>D</desc><?pi?><lcn>5</lcn><category>A</category>'));

    expect(parsed.programmes?.[0]).toMatchObject({
      desc: [{ value: 'D' }],
      category: [{ value: 'A' }],
      extra: [{ name: 'lcn', value: '5' }],
    });
  });

  test('drops text from an element the DTD allows no text in', () => {
    expect(parseXmltv(programme('first<desc>D</desc>second')).programmes?.[0]).not.toHaveProperty('value');
    expect(parseXmltv(programme('<desc>D</desc><![CDATA[a < b]]>')).programmes?.[0]).not.toHaveProperty('value');
    expect(parseXmltv(programme('<icon src="a.png">text</icon>')).programmes?.[0].icon).toEqual([{ src: 'a.png' }]);
  });

  test('keeps the text of a person on both sides of an image', () => {
    expect(
      parseXmltv(programme('<credits><actor>Ann <image>a.jpg</image>Smith</actor></credits>')).programmes?.[0].credits,
    ).toEqual({ actor: [{ value: 'Ann Smith', image: [{ value: 'a.jpg' }] }] });
  });

  test('reads attributes with spaces, single quotes, no quotes and line breaks', () => {
    const parsed = parseXmltv(
      `<tv><channel id = 'one'\n><display-name lang='en' >One</display-name><icon src="a" /><icon\tsrc="b"/><url system=s>u</url></channel></tv>`,
    );

    expect(parsed.channels).toEqual([
      {
        id: 'one',
        displayName: [{ value: 'One', lang: 'en' }],
        icon: [{ src: 'a' }, { src: 'b' }],
        url: [{ value: 'u', system: 's' }],
      },
    ]);
  });

  test('reads an element whose name is followed by a tab or a line break', () => {
    const parsed = parseXmltv(programme('<date\n>2021</date><length\tunits="minutes">5</length><desc\n>D</desc>'));

    expect(parsed.programmes?.[0]).toMatchObject({
      date: new Date('2021-01-01T00:00:00.000Z'),
      length: { value: 5, units: 'minutes' },
      desc: [{ value: 'D' }],
    });
  });

  test('reads single quoted attributes of every kind', () => {
    const parsed = parseXmltv(
      "<tv><programme start='20220331180000 +0000' stop='2022' channel='a'><title lang='en'>T</title><icon src='a' width='10' /><video><present>yes</present><colour>no</colour></video></programme></tv>",
    );

    expect(parsed.programmes).toEqual([
      {
        start: new Date('2022-03-31T18:00:00.000Z'),
        stop: new Date('2022-01-01T00:00:00.000Z'),
        channel: 'a',
        title: [{ value: 'T', lang: 'en' }],
        icon: [{ src: 'a', width: 10 }],
        video: { present: true, colour: false },
      },
    ]);
  });

  test('reads yes and no with whitespace, other words and entities', () => {
    const parsed = parseXmltv(
      programme(
        '<video><present> yes </present><colour>maybe</colour></video><audio><present>&#121;es</present></audio>',
      ),
    );

    expect(parsed.programmes?.[0].video).toEqual({ present: true });
    expect(parsed.programmes?.[0].audio).toEqual({ present: true });
    expect(
      parseXmltv(programme('<video><present>No</present><colour>YES</colour></video>')).programmes?.[0].video,
    ).toEqual({ present: false, colour: true });
  });

  test('leaves out empty elements that need text or an attribute, and reads close tags with whitespace', () => {
    const parsed = parseXmltv(
      programme(
        '<title/><title></title ><title>U</title ><desc lang="en"/><url></url><icon/><length units="minutes"/>' +
          '<review type="text"></review><review>r</review><rating system="x"></rating><image type="poster"/>' +
          '<credits><actor role="R"/><director></director></credits>',
      ),
    );

    expect(parsed.programmes?.[0]).toEqual({
      start: new Date('2022-03-31T18:00:00.000Z'),
      channel: 'a',
      title: [{ value: 'T' }, { value: 'U' }],
      credits: {},
    });
  });

  test.each([
    ['2022', new Date('2022-01-01T00:00:00.000Z')],
    ['20220331180000 +0100', new Date('2022-03-31T17:00:00.000Z')],
    ['20220331180000 -0130', new Date('2022-03-31T19:30:00.000Z')],
    ['20221331180000 +0000', undefined],
    ['20220230180000 +0000', undefined],
    ['20220331240000 +0000', undefined],
    ['20220300180000 +0000', new Date('2022-03-01T18:00:00.000Z')],
    ['20220331180000 &#43;0100', new Date('2022-03-31T17:00:00.000Z')],
    ['', undefined],
    ['soon', undefined],
  ])('reads the timestamp "%s"', (timestamp, expected) => {
    const read = (start: string) =>
      parseXmltv(
        `<tv><programme start="${start}" stop="${timestamp}" channel="a"><title>T</title><date>${timestamp}</date></programme></tv>`,
      ).programmes?.[0];
    const withStart = read(timestamp);
    const withUsualStart = read('20220331170000 +0000');

    if (expected === undefined) {
      // A programme needs a start, so one without a start it can read is left out
      expect(withStart).toBeUndefined();
      expect(withUsualStart).not.toHaveProperty('stop');
      expect(withUsualStart).not.toHaveProperty('date');
    } else {
      expect(withStart?.start).toEqual(expected);
      expect(withUsualStart?.stop).toEqual(expected);
      expect(withUsualStart?.date).toEqual(expected);
    }
  });

  test('converts numbers and yes or no however they are written', () => {
    const parsed = parseXmltv(
      programme(
        '<credits><actor guest="yes">A</actor><actor guest="no">B</actor><actor guest="&#121;es">C</actor><actor guest="">D</actor><actor guest="yes ">E</actor></credits>' +
          '<icon width="0640" height="6e2"/><icon width="" height="1234567890"/><image size="x">i</image>',
      ),
    );

    expect(parsed.programmes?.[0].credits?.actor).toEqual([
      { value: 'A', guest: true },
      { value: 'B', guest: false },
      { value: 'C', guest: true },
      { value: 'D' },
      { value: 'E', guest: true },
    ]);
    // Without a src the icons are left out, so the widths are checked on icons that have one
    expect(parsed.programmes?.[0].icon).toBeUndefined();
    expect(parsed.programmes?.[0].image).toEqual([{ value: 'i' }]);
    expect(
      parseXmltv(programme('<icon src="a" width="0640" height="6e2"/><icon src="b" width="" height="1234567890"/>'))
        .programmes?.[0].icon,
    ).toEqual([
      { src: 'a', width: 640, height: 600 },
      { src: 'b', height: 1234567890 },
    ]);
  });

  test('reads people with attributes, children and in any order', () => {
    const parsed = parseXmltv(
      programme(
        '<credits><actor role="R" guest="yes">A<image type="person">i</image></actor><director>D</director><actor>B</actor><actor></actor></credits>',
      ),
    );

    expect(parsed.programmes?.[0].credits).toEqual({
      actor: [{ value: 'A', role: 'R', guest: true, image: [{ value: 'i', type: 'person' }] }, { value: 'B' }],
      director: [{ value: 'D' }],
    });
  });

  test('throws the same errors from inside the usual elements', () => {
    expect(() => parseXmltv('<tv><programme start="20220331180000 +0000" channel="a"><title>T')).toThrowError(
      'Unexpected end of input (expected </title>)',
    );
    expect(() => parseXmltv(programme('<desc>D</title>'))).toThrowError(
      'Unexpected close tag </title> (expected </desc>)',
    );
    expect(() => parseXmltv(programme('<credits><actor>A</credits>'))).toThrowError(
      'Unexpected close tag </credits> (expected </actor>)',
    );
    expect(() => parseXmltv(programme('<video><present>yes</video>'))).toThrowError(
      'Unexpected close tag </video> (expected </present>)',
    );
    expect(() => parseXmltv(programme('<desc>D</desc>') + '<')).not.toThrowError();
    expect(() => parseXmltv('<tv><programme start="20220331180000 +0000"')).toThrowError(
      'Unexpected end of input (expected </programme>)',
    );
    expect(() => parseXmltv('<tv><programme><')).toThrowError('Unexpected end of input (expected </programme>)');
  });

  test('gives the same result when there is no Buffer to copy the input with', async () => {
    const documents = [read('example.xml'), programme('<desc lang="fr">Émission spéciale 日本</desc>')];
    const expected = documents.map((xml) => parseXmltv(xml));

    vi.resetModules();
    vi.stubGlobal('Buffer', undefined);
    const withoutBuffer = await import('../src/main.ts');
    vi.unstubAllGlobals();

    expect(documents.map((xml) => withoutBuffer.parseXmltv(xml))).toEqual(expected);
  });
});

describe('Values that are converted in place', () => {
  const icon = (attributes: string) => parseXmltv(programme(`<icon src="a.png" ${attributes}/>`)).programmes?.[0].icon;

  const starts = (...values: string[]) =>
    parseXmltv(
      `<tv>${values.map((value) => `<programme start="${value}" channel="a"><title>T</title></programme>`).join('')}</tv>`,
    ).programmes?.map((item) => item.start.toISOString());

  test.each([
    ['640', 640],
    ['007', 7],
    ['1234567890', 1234567890],
    [' 12', 12],
    ['1e3', 1000],
    ['0x10', 16],
    ['-5', -5],
    ['1.5', 1.5],
    ['&#49;2', 12],
  ])('reads width="%s" as a number', (width, expected) => {
    expect(icon(`width="${width}"`)).toEqual([{ src: 'a.png', width: expected }]);
  });

  test('leaves out a channel with no display name and a programme with no title', () => {
    const parsed = parseXmltv(
      '<tv><channel id="a"><display-name/></channel><channel id="b"/><channel id="c"><icon src="c.png"/></channel>' +
        '<channel id="d"><display-name/><display-name>D</display-name></channel>' +
        '<programme start="20220331180000 +0000" channel="a"><title/><desc>d</desc></programme>' +
        '<programme start="20220331180000 +0000" channel="a"/>' +
        '<programme start="20220331180000 +0000" channel="d"><title></title><title>T</title></programme></tv>',
    );

    expect(parsed).toEqual({
      channels: [{ id: 'd', displayName: [{ value: 'D' }] }],
      programmes: [{ start: new Date('2022-03-31T18:00:00.000Z'), channel: 'd', title: [{ value: 'T' }] }],
    });
  });

  test('leaves out a channel with no id and a programme with no start or channel it can read', () => {
    const parsed = parseXmltv(
      '<tv><channel><display-name>A</display-name></channel><channel id=""><display-name>B</display-name></channel>' +
        '<channel\nid="c"><display-name>C</display-name></channel>' +
        '<programme channel="c"><title>T</title></programme>' +
        '<programme start="soon" channel="c"><title>T</title></programme>' +
        '<programme start="20220331180000 +0000"><title>T</title></programme>' +
        '<programme\nstart="20221331180000 +0000"\nchannel="c"><title>T</title></programme>' +
        '<programme\nstart="20220331180000 +0000"\nchannel="c"><title>Kept</title></programme></tv>',
    );

    expect(parsed).toEqual({
      channels: [
        { id: '', displayName: [{ value: 'B' }] },
        { id: 'c', displayName: [{ value: 'C' }] },
      ],
      programmes: [{ start: new Date('2022-03-31T18:00:00.000Z'), channel: 'c', title: [{ value: 'Kept' }] }],
    });
  });

  test('leaves out the programmes of a channel it leaves out, unless another channel with that id is kept', () => {
    const programmes = (channels: string, programmesFirst = false) => {
      const list =
        '<programme start="2022" channel="a"><title>A</title></programme>' +
        '<programme start="2022" channel="b"><title>B</title></programme>' +
        '<programme start="2022" channel="elsewhere"><title>E</title></programme>';
      return parseXmltv(`<tv>${programmesFirst ? list + channels : channels + list}</tv>`).programmes?.map(
        (programme) => programme.channel,
      );
    };

    expect(
      programmes('<channel id="a"><display-name/></channel><channel id="b"><display-name>B</display-name></channel>'),
    ).toEqual(['b', 'elsewhere']);
    expect(programmes('<channel id="a"/>', true)).toEqual(['b', 'elsewhere']);
    expect(programmes('<channel\nid="a"><icon src="x"/></channel>')).toEqual(['b', 'elsewhere']);
    expect(
      programmes('<channel id="a"><display-name/></channel><channel id="a"><display-name>A</display-name></channel>'),
    ).toEqual(['a', 'b', 'elsewhere']);
    expect(programmes('<channel><display-name>No id</display-name></channel>')).toEqual(['a', 'b', 'elsewhere']);
    expect(programmes('<channel id="a"/><channel id="b"/>')).toEqual(['elsewhere']);
    expect(
      parseXmltv('<tv><channel id="a"/><programme start="2022" channel="a"><title>A</title></programme></tv>'),
    ).toEqual({});
  });

  test('leaves out a value outside the list the DTD gives for an attribute', () => {
    const read = parseXmltv(
      programme(
        '<length units="fortnights">1</length><review type="opinion">r</review><review type="text">s</review>' +
          '<subtitles type="closed"/><image type="logo" size="4" orient="X">i</image>' +
          '<image type="person" size="1" orient="p">j</image>',
      ),
    ).programmes?.[0];

    expect(read?.length).toBeUndefined();
    expect(read?.review).toEqual([{ type: 'text', value: 's' }]);
    expect(read?.subtitles).toEqual([{}]);
    expect(read?.image).toEqual([{ value: 'i' }, { type: 'person', size: 1, orient: 'p', value: 'j' }]);
  });

  test('leaves out a value outside the list the DTD gives, when the element is read by the general reader', () => {
    const read = parseXmltv(
      programme(
        '<length\nunits="fortnights">1</length><image\ntype="logo"\nsize="9">i</image><subtitles\ntype="closed"/>',
      ),
    ).programmes?.[0];

    expect(read?.length).toBeUndefined();
    expect(read?.image).toEqual([{ value: 'i' }]);
    expect(read?.subtitles).toEqual([{}]);
  });

  test('leaves out a width that is empty or not a number', () => {
    expect(icon('width="12px"')).toEqual([{ src: 'a.png' }]);
    expect(icon('width=""')).toEqual([{ src: 'a.png' }]);
    expect(icon('width=" "')).toEqual([{ src: 'a.png' }]);
  });

  test('leaves out a length that is not a number', () => {
    expect(
      parseXmltv(programme('<length units="minutes">about an hour</length>')).programmes?.[0].length,
    ).toBeUndefined();
    expect(parseXmltv(programme('<length units="minutes"> 60 </length>')).programmes?.[0].length).toEqual({
      units: 'minutes',
      value: 60,
    });
  });

  test('reads a number in single quotes, without quotes and after a line break', () => {
    expect(icon(`width='7' height=8 `)).toEqual([{ src: 'a.png', width: 7, height: 8 }]);
    expect(icon(`\n width="640"\n height="0360"`)).toEqual([{ src: 'a.png', width: 640, height: 360 }]);
  });

  test.each([
    ['Yes', true],
    [' NO ', false],
    ['yess', undefined],
    ['y', undefined],
  ])('reads guest="%s" on a person as %s', (guest, expected) => {
    const parsed = parseXmltv(programme(`<credits><actor guest="${guest}">A</actor></credits>`));

    expect(parsed.programmes?.[0].credits?.actor).toStrictEqual([
      expected === undefined ? { value: 'A' } : { guest: expected, value: 'A' },
    ]);
  });

  test('reads guest after a line break, where the usual reader does not apply', () => {
    const parsed = parseXmltv(
      programme(`<credits><actor\n guest="yes">A</actor><actor\n guest="&#121;es">B</actor></credits>`),
    );

    expect(parsed.programmes?.[0].credits?.actor).toEqual([
      { guest: true, value: 'A' },
      { guest: true, value: 'B' },
    ]);
  });

  test.each([
    ['="20220331180000 +0100"', '2022-03-31T17:00:00Z'],
    ["='20220331180000 +0100'", '2022-03-31T17:00:00Z'],
    [' = "20220331180000 +0100"', '2022-03-31T17:00:00Z'],
    ['="2022-03-31T00:00:00Z"', '2022-03-31T00:00:00Z'],
    ['="20220331180000 &#43;0100"', '2022-03-31T17:00:00Z'],
    ['="202203311800 +0100" ', '2022-03-31T17:00:00Z'],
  ])('reads the timestamp attribute stop%s', (stop, expected) => {
    const parsed = parseXmltv(
      `<tv><programme start="20220331170000 +0000" stop${stop} channel="a"><title>T</title></programme></tv>`,
    );

    expect(parsed.programmes?.[0].stop).toEqual(new Date(expected));
    expect(parsed.programmes?.[0].channel).toBe('a');
  });

  test('reads timestamps in different months, with time zones, one after the other', () => {
    expect(
      starts('20250131233000 +0000', '20250201003000 +0100', '20241231230000 -0130', '20250131233000 +0000'),
    ).toEqual([
      '2025-01-31T23:30:00.000Z',
      '2025-01-31T23:30:00.000Z',
      '2025-01-01T00:30:00.000Z',
      '2025-01-31T23:30:00.000Z',
    ]);
  });

  test('reads a timestamp with a month of 00 as January', () => {
    expect(starts('20250001000000 +0000')).toEqual(['2025-01-01T00:00:00.000Z']);
  });

  test('leaves out a programme whose start is before 1800', () => {
    expect(starts('17991231235959 +0000', '00500101000000 +0000', '18000101003000 +0100')).toBeUndefined();
    expect(starts('18000101000000 +0000', '18000101013000 +0100', '17991231233000 -0100')).toEqual([
      '1800-01-01T00:00:00.000Z',
      '1800-01-01T00:30:00.000Z',
      '1800-01-01T00:30:00.000Z',
    ]);
  });

  test('leaves out a date that a timezone moves outside the years 1800 to 9999', () => {
    const read = parseXmltv(
      programme('<date>99991231235959 -0100</date><previously-shown start="99991231235959 -0100"/>'),
    ).programmes?.[0];

    expect(read).not.toHaveProperty('date');
    expect(read?.previouslyShown).toEqual({});
    expect(writeXmltv(parseXmltv(programme('<date>99991231235959 -0100</date>')))).toContain('<title>T</title>');
  });

  test('keeps the timezone of a timestamp that has whitespace after it', () => {
    expect(starts('20220331180000 +0100 ', '20220331180000 +0100\n', '202203311800 -0130 ')).toEqual([
      '2022-03-31T17:00:00.000Z',
      '2022-03-31T17:00:00.000Z',
      '2022-03-31T19:30:00.000Z',
    ]);
    expect(parseXmltv(programme('<date>20220101000000 +0100&#32;</date>')).programmes?.[0].date).toEqual(
      new Date('2021-12-31T23:00:00Z'),
    );
  });

  test('gives each programme its own Date object', () => {
    const programmes = parseXmltv(
      '<tv><programme start="20220331180000 +0000" channel="a"><title>T</title></programme><programme start="20220331180000 +0000" channel="a"><title>T</title></programme></tv>',
    ).programmes;

    expect(programmes?.[0].start).toEqual(programmes?.[1].start);
    expect(programmes?.[0].start).not.toBe(programmes?.[1].start);
  });

  test('reads a <date> element with whitespace around the usual format', () => {
    expect(parseXmltv(programme('<date> 20210605000000 +0200 </date>')).programmes?.[0].date).toEqual(
      new Date('2021-06-04T22:00:00Z'),
    );
  });
});

describe('Timestamps in every place the DTD has one', () => {
  // Each way of writing the document sends the timestamps through different code
  const documents: [string, (timestamp: string) => string][] = [
    [
      'written the usual way',
      (timestamp) =>
        `<tv date="${timestamp}"><programme start="${timestamp}" stop="${timestamp}" pdc-start="${timestamp}" vps-start="${timestamp}" channel="a"><title>T</title><date>${timestamp}</date><previously-shown start="${timestamp}"/></programme></tv>`,
    ],
    [
      'with an unknown attribute first',
      (timestamp) =>
        `<tv x="1" date="${timestamp}"><programme x="1" start="${timestamp}" stop="${timestamp}" pdc-start="${timestamp}" vps-start="${timestamp}" channel="a"><title>T</title><date x="1">${timestamp}</date><previously-shown x="1" start="${timestamp}"/></programme></tv>`,
    ],
    [
      'with line breaks and single quotes',
      (timestamp) =>
        `<tv\n date='${timestamp}'>\n<programme\n start='${timestamp}'\n stop = "${timestamp}"\n pdc-start='${timestamp}'\n vps-start='${timestamp}'\n channel="a">\n<title>T</title>\n<date>\n${timestamp}\n</date>\n<previously-shown\n start='${timestamp}'/>\n</programme>\n</tv>`,
    ],
  ];

  describe.each(documents)('in a document %s', (_, write) => {
    test.each([
      ['1990', '1990-01-01T00:00:00Z'],
      ['199007', '1990-07-01T00:00:00Z'],
      ['19900715', '1990-07-15T00:00:00Z'],
      ['1990071512', '1990-07-15T12:00:00Z'],
      ['199007151230', '1990-07-15T12:30:00Z'],
      ['19900715123045', '1990-07-15T12:30:45Z'],
      ['1990 +0100', '1989-12-31T23:00:00Z'],
      ['199007151230 -0530', '1990-07-15T18:00:00Z'],
      ['19900715123045 UTC', '1990-07-15T12:30:45Z'],
      ['19900715123045 +0100', '1990-07-15T11:30:45Z'],
      ['19900715123045 +01:00', '1990-07-15T11:30:45Z'],
      ['1990-07-15T12:30:45-04:00', '1990-07-15T16:30:45Z'],
      // 20 characters that are not the usual form
      ['1990-07-15T12:30:45Z', '1990-07-15T12:30:45Z'],
      ['199007151230450 +100', '1990-07-15T12:30:45Z'],
    ])('reads %s', (timestamp, expected) => {
      const parsed = parseXmltv(write(timestamp));
      const date = new Date(expected);

      expect(xmltvTimestampToUtcDate(timestamp)).toEqual(date);
      expect(parsed.date).toEqual(date);
      expect(parsed.programmes?.[0].start).toEqual(date);
      expect(parsed.programmes?.[0].stop).toEqual(date);
      expect(parsed.programmes?.[0].pdcStart).toEqual(date);
      expect(parsed.programmes?.[0].vpsStart).toEqual(date);
      expect(parsed.programmes?.[0].date).toEqual(date);
      expect(parsed.programmes?.[0].previouslyShown?.start).toEqual(date);
    });
  });
});

describe('The shape of the result', () => {
  test('stores repeated children in one array, whether or not they follow each other', () => {
    const parsed = parseXmltv(
      programme(
        '<category>a</category><category>b</category><category>c</category><keyword>k</keyword><category>d</category><keyword>l</keyword>',
      ),
    );

    expect(parsed.programmes?.[0].category).toEqual([{ value: 'a' }, { value: 'b' }, { value: 'c' }, { value: 'd' }]);
    expect(parsed.programmes?.[0].keyword).toEqual([{ value: 'k' }, { value: 'l' }]);
  });

  test('stores one, two, three and more repeated elements as arrays of that length', () => {
    for (const count of [1, 2, 3, 4, 40]) {
      const parsed = parseXmltv(programme('<keyword>k</keyword>'.repeat(count)));

      expect(parsed.programmes?.[0].keyword).toEqual(new Array(count).fill({ value: 'k' }));
    }
  });

  test('keeps the keys in the order of the document', () => {
    const parsed = parseXmltv(
      programme('<desc>D</desc><category>a</category><x/><category>b</category><date>2021</date>'),
    );

    expect(Object.keys(parsed.programmes?.[0] ?? {})).toEqual([
      'start',
      'channel',
      'title',
      'desc',
      'category',
      'extra',
      'date',
    ]);
  });

  test('keeps the keys in the order of the input when the same element comes back later', () => {
    const parsed = parseXmltv(
      programme(
        '<keyword>a</keyword><keyword>b</keyword><country>GB</country><keyword>c</keyword><lcn/><keyword>d</keyword>',
      ),
    );

    expect(Object.keys(parsed.programmes?.[0] ?? {})).toEqual([
      'start',
      'channel',
      'title',
      'keyword',
      'country',
      'extra',
    ]);
    expect(parsed.programmes?.[0].keyword).toEqual([{ value: 'a' }, { value: 'b' }, { value: 'c' }, { value: 'd' }]);
  });

  test('puts the default system of an episode-num after its text', () => {
    const parsed = parseXmltv(programme('<episode-num>S1E2</episode-num><episode-num system="x">1</episode-num>'));

    expect(JSON.stringify(parsed.programmes?.[0].episodeNum)).toBe(
      '[{"value":"S1E2","system":"onscreen"},{"system":"x","value":"1"}]',
    );
  });

  test('returns ordinary objects and arrays', () => {
    const parsed = parseXmltv(
      programme('<desc lang="en">D</desc><length units="minutes">5</length><url system="s">u</url><lcn><part/></lcn>'),
    );
    const title = parsed.programmes?.[0].title;
    const url = parsed.programmes?.[0].url;
    const extra = parsed.programmes?.[0].extra;

    expect(Array.isArray(title)).toBe(true);
    expect(title).toStrictEqual([{ value: 'T' }]);
    expect(Object.getPrototypeOf(title?.[0])).toBe(Object.prototype);
    expect(title?.[0].constructor).toBe(Object);
    expect(url).toStrictEqual([{ system: 's', value: 'u' }]);
    expect(Object.getPrototypeOf(url?.[0])).toBe(Object.prototype);
    expect(extra).toStrictEqual([{ name: 'lcn', children: [{ name: 'part' }] }]);
    expect(Object.getPrototypeOf(extra?.[0])).toBe(Object.prototype);
    expect(parsed.programmes?.[0].length).toStrictEqual({ units: 'minutes', value: 5 });
    expect(JSON.stringify(parsed.programmes?.[0].desc)).toBe('[{"lang":"en","value":"D"}]');
  });

  test('reads a text element that holds more than text', () => {
    const titles = (inner: string) =>
      parseXmltv(`<tv><programme start="2022" channel="a"><title>${inner}</title></programme></tv>`).programmes?.[0]
        .title;

    expect(titles('  spaced  ')).toEqual([{ value: 'spaced' }]);
    expect(titles('a<!-- note -->b')).toEqual([{ value: 'ab' }]);
    expect(titles(' News <![CDATA[& Weather]]> Tonight ')).toEqual([{ value: 'News & Weather Tonight' }]);
    expect(titles('<![CDATA[ padded ]]>')).toEqual([{ value: 'padded' }]);
    expect(titles('&#32;encoded&#9;')).toEqual([{ value: 'encoded' }]);
    expect(titles('&#32;<!-- c -->a&#160;')).toEqual([{ value: 'a\u00a0' }]);
    expect(titles('&#32;')).toBeUndefined();
    expect(titles('<![CDATA[ ]]>')).toBeUndefined();
    expect(titles('<![CDATA[]]>')).toBeUndefined();
    expect(titles('a<![CDATA[]]>b')).toEqual([{ value: 'ab' }]);
    expect(titles(' <!-- a --> a &amp; <?pi?> b <!-- b --> ')).toEqual([{ value: 'a &  b' }]);
    expect(titles('<![CDATA[<raw>]]>')).toEqual([{ value: '<raw>' }]);
    expect(titles('a<b>c</b>')).toEqual([{ value: 'a' }]);
    expect(titles('a long title that is more than a few characters &amp; has an entity')).toEqual([
      { value: 'a long title that is more than a few characters & has an entity' },
    ]);
    expect(titles('')).toBeUndefined();
    expect(
      parseXmltv('<tv><programme start="2022" channel="a"><title>a</title ></programme></tv>').programmes?.[0].title,
    ).toEqual([{ value: 'a' }]);
  });
});

describe('Characters and the end of the input', () => {
  test('throws wherever the input stops', () => {
    const xml =
      '<tv><programme start="20220331180000 +0000" channel="a"><title lang="en">T</title><icon width="1"/></programme></tv>';

    for (let length = 4; length < xml.length - 5; length++) {
      expect(() => parseXmltv(xml.slice(0, length)), xml.slice(0, length)).toThrow(
        /^Unexpected (end of input|close tag) .* at line 1, column \d+$/,
      );
    }
  });

  test('reads characters outside ASCII, pairs of surrogates and a surrogate without its pair', () => {
    const xml = '<tv><channel id="\ud800x"><display-name lang="м">é \u{1f600} \udfff</display-name></channel></tv>';

    expect(parseXmltv(xml)).toEqual({
      channels: [{ id: '\ud800x', displayName: [{ lang: 'м', value: 'é \u{1f600} \udfff' }] }],
    });
  });

  test('does not read a character above U+00FF as the markup character with the same low byte', () => {
    // U+013C, U+0122 and U+0126 end in the bytes of `<`, `"` and `&`
    const parsed = parseXmltv('<tv><channel id="aĢb"><display-name>xļyĦz \u{1F4FA}</display-name></channel></tv>');

    expect(parsed.channels).toEqual([{ id: 'aĢb', displayName: [{ value: 'xļyĦz \u{1F4FA}' }] }]);
  });
});

describe('Attributes the DTD does not have, when they repeat', () => {
  test('keeps each name and value when many elements have the same unknown attributes', () => {
    const parsed = parseXmltv(
      `<tv>${'<channel id="1" x-id="7" y-id="8"><display-name>D</display-name></channel><channel a="1" id="2" x-id="9"><display-name>D</display-name><lcn x-id="3" abcd="4"/></channel>'.repeat(3)}</tv>`,
    );

    expect(parsed.channels?.slice(0, 2)).toEqual([
      { id: '1', displayName: [{ value: 'D' }], extraAttributes: { 'x-id': '7', 'y-id': '8' } },
      {
        id: '2',
        displayName: [{ value: 'D' }],
        extraAttributes: { 'a': '1', 'x-id': '9' },
        extra: [{ name: 'lcn', attributes: { 'x-id': '3', 'abcd': '4' } }],
      },
    ]);
    expect(parsed.channels?.slice(2, 4)).toEqual(parsed.channels?.slice(0, 2));
    expect(parsed.channels).toHaveLength(6);
  });

  test('tells apart unknown attribute names of the same length and first letter', () => {
    const parsed = parseXmltv(
      '<tv><channel xa="1" xb="2" xa2="3" id="c"><display-name>D</display-name></channel><channel xb="4" xa="5" id="d"><display-name>D</display-name></channel></tv>',
    );

    expect(parsed.channels).toEqual([
      { id: 'c', displayName: [{ value: 'D' }], extraAttributes: { xa: '1', xb: '2', xa2: '3' } },
      { id: 'd', displayName: [{ value: 'D' }], extraAttributes: { xb: '4', xa: '5' } },
    ]);
  });

  test('does not carry an unknown attribute name over to the next parse', () => {
    expect(
      parseXmltv('<tv><channel __proto__="a" id="1"><display-name>D</display-name></channel></tv>').channels?.[0].id,
    ).toBe('1');

    const channel = parseXmltv('<tv><channel __proto_x="b" id="1"><display-name>D</display-name></channel></tv>')
      .channels?.[0];

    expect(Object.keys(channel?.extraAttributes ?? {})).toEqual(['__proto_x']);
    expect(({} as Record<string, unknown>).a).toBeUndefined();
  });
});
