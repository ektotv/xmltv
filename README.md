<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./logo-dark.svg">
    <img alt="XMLTV. TypeScript tools for working with EPG data." src="./logo.svg">
  </picture>

# @iptv/xmltv

An extremely fast XMLTV parser and generator for Node and the browser. <br>Lightweight and easy to use.

---

[![npm](https://img.shields.io/npm/v/@iptv/xmltv?style=flat-square)](https://www.npmjs.com/package/@iptv/xmltv)
[![GitHub Workflow Status](https://img.shields.io/github/actions/workflow/status/ektotv/xmltv/ci.yml?branch=main&style=flat-square)](https://github.com/ektotv/xmltv/actions/workflows/ci.yml)
[![Coverage](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/evoactivity/4b433bda8a479155a5a36b1a8341b97c/raw/iptv_xmltv_coverage.json&style=flat-square)](https://github.com/ektotv/xmltv/tree/main/tests)
[![GitHub](https://img.shields.io/github/license/ektotv/xmltv?style=flat-square)](LICENSE.md)

</div>

---

The average XMLTV file is pretty large, smaller ones around 20MB and larger ones exceeding hundreds of megabytes. The purpose of this library is to facilitate rapid parsing and creation of these files.

---

## ✨ Features

- **Extremely** fast XMLTV parser and generator
- Lightweight (15 kB gzipped, or 6 kB for an application that only writes)
- No dependencies
- ESM and CommonJS support
- Supports Node and the browser
- Types that define an Xmltv interface, which implements the [XMLTV DTD](https://github.com/XMLTV/xmltv/blob/master/xmltv.dtd) as closely as possible
- Supports **all** XMLTV elements and attributes
- Did I mention [it's fast](#-performance)?

---

## 📥 Installation

To install this library, use the following command:

```bash
# pnpm
pnpm add @iptv/xmltv

# npm
npm install @iptv/xmltv

# yarn
yarn add @iptv/xmltv
```

---

## 🔧 Usage

To use this library in your project, first import the functions you need:

```typescript
import { parseXmltv, writeXmltv } from '@iptv/xmltv';
```

Then, you can parse an XMLTV file and receive back an `Xmltv` object:

<details>
  <summary>Example XMLTV File</summary>

Examples will be based on this XMLTV file, it can be found in the [tests/fixtures](tests/fixtures) directory.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE tv SYSTEM "xmltv.dtd">

<tv date="20220401000000 +0000" source-info-name="example" source-info-url="example.com" source-data-url="example.com/a" generator-info-name="Example Generator"
  generator-info-url="example generator url">
  <channel id="channel_one">
    <display-name lang="en">Channel One</display-name>
    <icon src="https://example.com/channel_one_icon.jpg" width="100" height="100" />
    <url system="example">https://example.com/channel_one</url>
    <url system="other_system">https://example.com/channel_one_alternate</url>
  </channel>
  <channel id="channel_two">
    <display-name>Channel Two: Minimum valid channel</display-name>
  </channel>
  <programme start="20220331180000 +0000" stop="20220331190000 +0000" channel="channel_one"
    pdc-start="20220331180000 +0000" vps-start="20220331180000 +0000" showview="12345"
    videoplus="67890" clumpidx="0/1">
    <title lang="en">Programme One</title>
    <sub-title lang="en">Pilot</sub-title>
    <desc lang="en">This programme entry showcases all possible features of the DTD</desc>
    <credits>
      <director>Samuel Jones</director>
      <actor role="Walter Johnson">David Thompson</actor>
      <actor role="Karl James" guest="yes"> Ryan Lee <image type="person">https://www.example.com/xxx.jpg</image>
        <url system="moviedb">https://www.example.com/person/204</url>
      </actor>
      <writer>Samuel Jones</writer>
      <adapter>William Brown</adapter>
      <producer>Emily Davis</producer>
      <composer>Max Wright</composer>
      <editor>Nora Peterson</editor>
      <presenter>Amanda Johnson</presenter>
      <commentator>James Wilson</commentator>
      <guest>Lucas Martin</guest>
      <guest>Emily Parker</guest>
      <guest>Oliver Nelson</guest>
    </credits>
    <date>20220401000000 +0000</date>
    <category lang="en">Crime</category>
    <category lang="en">Drama</category>
    <keyword lang="en">methamphetamine</keyword>
    <keyword lang="en">cancer</keyword>
    <language>English</language>
    <orig-language lang="en">French</orig-language>
    <length units="minutes">60</length>
    <icon src="https://example.com/programme_one_icon.jpg" width="100" height="100" />
    <url system="tvdb">https://example.com/programme_one</url>
    <url> https://example.com/programme_one_2</url>
    <country>US</country>
    <episode-num system="onscreen">S01E01</episode-num>
    <episode-num system="xmltv_ns">1.1.</episode-num>
    <video>
      <present>yes</present>
      <colour>no</colour>
      <aspect>16:9</aspect>
      <quality>HDTV</quality>
    </video>
    <audio>
      <present>yes</present>
      <stereo>Dolby Digital</stereo>
    </audio>
    <previously-shown start="20220331180000 +0000" channel="channel_two" />
    <premiere>First time on British TV</premiere>
    <last-chance lang="en">Last time on this channel</last-chance>
    <new />
    <subtitles type="teletext">
      <language>English</language>
    </subtitles>
    <subtitles type="onscreen">
      <language lang="en">Spanish</language>
    </subtitles>
    <rating system="BBFC">
      <value>15</value>
      <icon src="15_symbol.png" />
    </rating>
    <star-rating system="TV Guide">
      <value> 4/5</value>
      <icon src="stars.png" />
    </star-rating>
    <review type="text" source="Rotten Tomatoes" reviewer="Joe Bloggs" lang="en">This is a fantastic show!</review>
    <review type="url" source="Rotten Tomatoes" reviewer="Joe Bloggs" lang="en">https://example.com/programme_one_review</review>
    <image type="poster" size="1" orient="P" system="tvdb">https://tvdb.com/programme_one_poster_1.jpg</image>
    <image type="backdrop" size="3" orient="L" system="tvdb"> https://tvdb.com/programme_one_backdrop_3.jpg</image>
  </programme>
  <programme start="20220331180000 +0000"
    channel="channel_one">
    <title>Programme Two: The minimum valid programme</title>
  </programme>
</tv>
```

</details>

```typescript
const xml = `...`; // XMLTV file contents
const xmltv: Xmltv = parseXmltv(xml);
const programmes: XmltvProgramme[] = xmltv.programmes;
const channels: XmltvChannel[] = xmltv.channels;
```

<details>
  <summary>Example output of `parseXmltv()`</summary>

```typescript
{
  channels: [
    {
      displayName: [
        {
          value: "Channel One",
          lang: "en",
        },
      ],
      icon: [
        {
          height: 100,
          src: "https://example.com/channel_one_icon.jpg",
          width: 100,
        },
      ],
      id: "channel_one",
      url: [
        {
          value: "https://example.com/channel_one",
          system: "example",
        },
        {
          value: "https://example.com/channel_one_alternate",
          system: "other_system",
        },
      ],
    },
    {
      displayName: [
        {
          value: "Channel Two: Minimum valid channel",
        },
      ],
      id: "channel_two",
    },
  ],
  date: new Date("2022-04-01T00:00:00.000Z"),
  generatorInfoName: "Example Generator",
  generatorInfoUrl: "example generator url",
  programmes: [
    {
      audio: {
        present: true,
        stereo: "Dolby Digital",
      },
      category: [
        {
          value: "Crime",
          lang: "en",
        },
        {
          value: "Drama",
          lang: "en",
        },
      ],
      channel: "channel_one",
      clumpidx: "0/1",
      country: [
        {
          value: "US",
        },
      ],
      credits: {
        actor: [
          {
            value: "David Thompson",
            role: "Walter Johnson",
          },
          {
            value: "Ryan Lee",
            guest: true,
            image: [
              {
                value: "https://www.example.com/xxx.jpg",
                type: "person",
              },
            ],
            role: "Karl James",
            url: [
              {
                value: "https://www.example.com/person/204",
                system: "moviedb",
              },
            ],
          },
        ],
        adapter: [
          {
            value: "William Brown",
          },
        ],
        commentator: [
          {
            value: "James Wilson",
          },
        ],
        composer: [
          {
            value: "Max Wright",
          },
        ],
        director: [
          {
            value: "Samuel Jones",
          },
        ],
        editor: [
          {
            value: "Nora Peterson",
          },
        ],
        guest: [
          {
            value: "Lucas Martin",
          },
          {
            value: "Emily Parker",
          },
          {
            value: "Oliver Nelson",
          },
        ],
        presenter: [
          {
            value: "Amanda Johnson",
          },
        ],
        producer: [
          {
            value: "Emily Davis",
          },
        ],
        writer: [
          {
            value: "Samuel Jones",
          },
        ],
      },
      date: new Date("2022-04-01T00:00:00.000Z"),
      desc: [
        {
          value:
            "This programme entry showcases all possible features of the DTD",
          lang: "en",
        },
      ],
      episodeNum: [
        {
          value: "S01E01",
          system: "onscreen",
        },
        {
          value: "1.1.",
          system: "xmltv_ns",
        },
      ],
      icon: [
        {
          height: 100,
          src: "https://example.com/programme_one_icon.jpg",
          width: 100,
        },
      ],
      image: [
        {
          value: "https://tvdb.com/programme_one_poster_1.jpg",
          orient: "P",
          size: 1,
          system: "tvdb",
          type: "poster",
        },
        {
          value: "https://tvdb.com/programme_one_backdrop_3.jpg",
          orient: "L",
          size: 3,
          system: "tvdb",
          type: "backdrop",
        },
      ],
      keyword: [
        {
          value: "methamphetamine",
          lang: "en",
        },
        {
          value: "cancer",
          lang: "en",
        },
      ],
      language: {
        value: "English",
      },
      lastChance: {
        value: "Last time on this channel",
        lang: "en",
      },
      length: {
        value: 60,
        units: "minutes",
      },
      new: true,
      origLanguage: {
        value: "French",
        lang: "en",
      },
      pdcStart: new Date("2022-03-31T18:00:00.000Z"),
      premiere: {
        value: "First time on British TV",
      },
      previouslyShown: {
        channel: "channel_two",
        start: new Date("2022-03-31T18:00:00.000Z"),
      },
      rating: [
        {
          icon: [
            {
              src: "15_symbol.png",
            },
          ],
          system: "BBFC",
          value: "15",
        },
      ],
      review: [
        {
          value: "This is a fantastic show!",
          lang: "en",
          reviewer: "Joe Bloggs",
          source: "Rotten Tomatoes",
          type: "text",
        },
        {
          value: "https://example.com/programme_one_review",
          lang: "en",
          reviewer: "Joe Bloggs",
          source: "Rotten Tomatoes",
          type: "url",
        },
      ],
      showview: "12345",
      starRating: [
        {
          icon: [
            {
              src: "stars.png",
            },
          ],
          system: "TV Guide",
          value: "4/5",
        },
      ],
      start: new Date("2022-03-31T18:00:00.000Z"),
      stop: new Date("2022-03-31T19:00:00.000Z"),
      subTitle: [
        {
          value: "Pilot",
          lang: "en",
        },
      ],
      subtitles: [
        {
          language: {
            value: "English",
          },
          type: "teletext",
        },
        {
          language: {
            value: "Spanish",
            lang: "en",
          },
          type: "onscreen",
        },
      ],
      title: [
        {
          value: "Programme One",
          lang: "en",
        },
      ],
      url: [
        {
          value: "https://example.com/programme_one",
          system: "tvdb",
        },
        {
          value: "https://example.com/programme_one_2",
        },
      ],
      video: {
        aspect: "16:9",
        colour: false,
        present: true,
        quality: "HDTV",
      },
      videoplus: "67890",
      vpsStart: new Date("2022-03-31T18:00:00.000Z"),
    },
    {
      channel: "channel_one",
      start: new Date("2022-03-31T18:00:00.000Z"),
      title: [
        {
          value: "Programme Two: The minimum valid programme",
        },
      ],
    },
  ],
  sourceDataUrl: "example.com/a",
  sourceInfoName: "example",
  sourceInfoUrl: "example.com",
};

```

</details>

You can also generate an XMLTV file from an `Xmltv` tree:

```typescript
const xml = writeXmltv(xmltvObject);
console.log(xml); // <tv>...</tv>
```

Elements are always written in the order the XMLTV DTD requires, whatever order the keys of your object are in.

### Content that is not in the XMLTV DTD

Many guides add their own attributes and elements, such as a channel number in `<lcn>`. These are kept when parsing and written back when writing:

- Attributes the DTD does not have are stored in `extraAttributes` on the element they were found on.
- Child elements the DTD does not have are stored in `extra`, in the order they appear.

```typescript
const guide = parseXmltv(
  '<tv><channel id="one" uniqueID="u1"><display-name>One</display-name><lcn>5</lcn></channel></tv>',
);

console.log(guide.channels[0].extraAttributes); // { uniqueID: 'u1' }
console.log(guide.channels[0].extra); // [{ name: 'lcn', value: '5' }]
```

An extra element can have `attributes`. An element that holds only text has it in `value`. An element that holds other elements has `children`, which lists the child elements and the text between them in the order they appear:

```typescript
// <note>Hello <b>world</b>!</note>
{ name: 'note', children: ['Hello ', { name: 'b', value: 'world' }, '!'] }
```

Whitespace between child elements, such as indentation, is left out.

`extra` is kept on `tv`, `channel`, `programme`, `credits`, the people in the credits, `video`, `audio`, `subtitles`, `rating` and `star-rating`. Unknown children of other elements are dropped.

To write a file that only has what the DTD allows, turn extensions off:

```typescript
const xml = writeXmltv(guide, { extensions: false });
```

### Indented output

`writeXmltv` writes the whole document on one line. Pass `indent` to write each element on its own line. The value is the text that each level is indented with, and it may only have spaces and tabs.

```typescript
const xml = writeXmltv(guide, { indent: '  ' });
```

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE tv SYSTEM "xmltv.dtd">
<tv>
  <programme start="20220331180000 +0000" channel="one">
    <title lang="en">News</title>
    <credits>
      <presenter>Ann<image>ann.jpg</image></presenter>
    </credits>
  </programme>
</tv>
```

An element that holds text is kept on one line, together with any elements inside it, so the text is the same when the file is parsed again. Indented output takes about half as long again to write as output on one line.

### Writing only channels or only programmes

`includeChannels` and `includeProgrammes` leave out all the channels or all the programmes. What is left out is not checked.

```typescript
const channelsOnly = writeXmltv(guide, { includeProgrammes: false });
const programmesOnly = writeXmltv(guide, { includeChannels: false });
```

The XMLTV DTD allows a programme whose channel is not in the guide, so such programmes are written by default. Pass `dropProgrammesWithoutChannels: true` to leave out every programme whose channel is not written. It cannot be used with `includeChannels: false`, because every programme would then be left out, and `writeXmltv` throws a `TypeError` instead.

| Option                          | Default |
| ------------------------------- | ------- |
| `includeChannels`               | `true`  |
| `includeProgrammes`             | `true`  |
| `dropProgrammesWithoutChannels` | `false` |

### Errors

`parseXmltv` throws when a tag is closed by the wrong close tag, or when the file ends inside an element. The message has the line and column.

```typescript
parseXmltv('<tv><channel></tv>');
// Error: Unexpected close tag </tv> (expected </channel>) at line 1, column 18
```

`parseXmltv` does not throw for a value it cannot read. It leaves the value out or changes it, so that every object it returns can be written and reads back the same:

- An element that needs text or an attribute and does not have it is left out, such as an empty `<title/>`, a person with no name or an `<icon>` with no `src`.
- A channel with no `id` or display name, or a programme with no `start`, `channel` or title, is left out, because the DTD requires them. The programmes of a channel that is left out are left out too, unless another channel with the same id is kept.
- An attribute or `<length>` that is not a number, or a timestamp that is not a date, is left out.
- A timestamp must be in the years 1800 to 9999 in UTC, so its year has four digits and starts with at least 18. Any other timestamp is left out. A guide covers the near past and future, and the oldest dates it needs are when a film was made.
- An attribute with a value outside the list the DTD gives for it, such as `units="fortnights"`, is left out.
- Whitespace at the start and end of text is removed, including whitespace inside a CDATA section or written as a character reference such as `&#32;`.
- Yes and no are read in any case. Any other word in `guest`, `<present>` or `<colour>` is left out.

Parsing stops at `</tv>`. Anything after it other than whitespace, comments and processing instructions is ignored, and `parseXmltv` prints a warning with `console.warn` that gives its line and column.

`writeXmltv` leaves out a channel or programme when a value in it does not have the type the `Xmltv` type gives it, such as a string where a list is expected. The rest of the document is written. TypeScript reports these values when you build the object in code, so this is for JavaScript callers and for objects that come from JSON.

It also leaves out a channel or programme that breaks one of these rules from the XMLTV DTD:

- A channel needs an `id` and at least one `displayName`.
- A programme needs a `start`, a `channel` and at least one `title`.
- An `icon` needs a `src`, a `length` needs `units` and a `review` needs a `type`.
- Every date must be in the years 1800 to 9999 in UTC.
- These attributes must have a value from the list the DTD gives: `units` on `length`, `type` on `review`, `subtitles` and `image`, and `size` and `orient` on `image`.

These rules cover what the `Xmltv` type cannot express. They are not a full check against the DTD. With `extensions: false`, everything else the writer writes follows the DTD, with one exception: the writer does not check for characters that XML does not allow, such as control characters, because the check would slow every write. Elements and attributes in `extra` and `extraAttributes` are not in the DTD, so a file written with them does not follow it.

When a channel is left out and no other channel with its id is written, the programmes for it are left out too, so that no programme refers to a channel the guide had and lost. Each of those programmes is reported, for example `Skipped programmes[5]: its channel "a" was left out`.

By default one warning is printed with `console.warn` after the write, with the number of items left out and the first five problems. Pass `onInvalid` to receive the problems yourself. The messages can include values from the guide, such as a channel id, so pass `onInvalid` if those values should not reach your logs.

```typescript
const xml = writeXmltv(guide, {
  onInvalid: (problems) => {
    console.log(problems);
    // [{ section: 'programmes', index: 7, message: 'Skipped programmes[7]: title must be an array, got string' }]
  },
});
```

`invalidBatch` sets how many skipped items are collected before `onInvalid` is called.

| `invalidBatch`       | When `onInvalid` is called                                      |
| -------------------- | --------------------------------------------------------------- |
| `Infinity` (default) | Once, after the last item, with every skipped item              |
| A number above 1     | Each time that many items have been skipped, then with the rest |
| 1 or less            | For each skipped item, as it happens                            |

Throw from `onInvalid` to stop the write. With `invalidBatch: 1` this stops at the first invalid item.

`writeXmltv` throws a `TypeError` when the problem is outside a channel or programme, for example when `programmes` is not an array.

---

## ⚡ Performance

This library has been optimized for parsing and generating XMLTV files quickly and efficiently. In my benchmarks, it performs better than [epg-parser](https://www.npmjs.com/package/epg-parser), [xmltv](https://www.npmjs.com/package/xmltv) and [fast-xml-parser](https://www.npmjs.com/package/fast-xml-parser). Against [epg-tools](https://www.npmjs.com/package/epg-tools) it parses about three times faster and writes two to three times faster.

The parser reads the XML once and builds the `Xmltv` object as it goes, without building a tree of generic XML nodes first. It has a reader for the usual way each element is written, and a general reader for everything else. The writer has a function for each kind of element, and it reuses the markup that repeats from one programme to the next. The scanning approach comes from [tXml](https://www.npmjs.com/package/txml) and [Eksml](https://github.com/evoactivity/eksml). To learn more about the optimisations made by tXml please read [this blog post](https://tnickel.de/2020/08/30/2020-08-how-the-fastest-xml-parser-is-build/) by [@TobiasNickel](https://github.com/TobiasNickel).

### Benchmarks

<picture>
  <img src="ludicrous.gif" />
</picture>

#### Parsing a small XMLTV file (example.xml, 5 KiB)

<table>
  <thead>
    <tr>
      <th align="left"></th>
      <th align="left">Library</th>
      <th align="left">Ops/sec</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <th>🟢</th>
      <th align="left">@iptv/xmltv</th>
      <td align="right">134,574</td>
    </tr>
    <tr>
      <th></th>
      <th align="left">epg-tools</th>
      <td align="right">43,114</td>
    </tr>
    <tr>
      <th></th>
      <th align="left">fast-xml-parser</th>
      <td align="right">5,884</td>
    </tr>
    <tr>
      <th></th>
      <th align="left">epg-parser</th>
      <td align="right">3,774</td>
    </tr>
    <tr>
      <th>🔴</th>
      <th align="left">xmltv</th>
      <td align="right">3,366</td>
    </tr>
  </tbody>
</table>

#### Parsing a large XMLTV file (dense guide, 2,778 KiB)

<table>
  <thead>
    <tr>
      <th align="left"></th>
      <th align="left">Library</th>
      <th align="left">Ops/sec</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <th>🟢</th>
      <th align="left">@iptv/xmltv</th>
      <td align="right">189.3</td>
    </tr>
    <tr>
      <th></th>
      <th align="left">epg-tools</th>
      <td align="right">50.8</td>
    </tr>
    <tr>
      <th></th>
      <th align="left">fast-xml-parser</th>
      <td align="right">7.8</td>
    </tr>
    <tr>
      <th></th>
      <th align="left">xmltv</th>
      <td align="right">4.8</td>
    </tr>
    <tr>
      <th>🔴</th>
      <th align="left">epg-parser</th>
      <td align="right">3.9</td>
    </tr>
  </tbody>
</table>

#### Writing a small XMLTV file (example.xml, 5 KiB)

<table>
  <thead>
    <tr>
      <th align="left"></th>
      <th align="left">Library</th>
      <th align="left">Ops/sec</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <th>🟢</th>
      <th align="left">@iptv/xmltv</th>
      <td align="right">192,603</td>
    </tr>
    <tr>
      <th></th>
      <th align="left">epg-tools</th>
      <td align="right">60,512</td>
    </tr>
    <tr>
      <th>🔴</th>
      <th align="left">fast-xml-parser</th>
      <td align="right">11,745</td>
    </tr>
  </tbody>
</table>

#### Writing a large XMLTV file (dense guide, 2,778 KiB)

<table>
  <thead>
    <tr>
      <th align="left"></th>
      <th align="left">Library</th>
      <th align="left">Ops/sec</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <th>🟢</th>
      <th align="left">@iptv/xmltv</th>
      <td align="right">168.6</td>
    </tr>
    <tr>
      <th></th>
      <th align="left">epg-tools</th>
      <td align="right">70.2</td>
    </tr>
    <tr>
      <th>🔴</th>
      <th align="left">fast-xml-parser</th>
      <td align="right">14.2</td>
    </tr>
  </tbody>
</table>

#### Time spent parsing different XMLTV files

<table>
  <thead>
    <tr>
      <th align="left"></th>
      <th align="left">Channels</th>
      <th align="right">1</th>
      <th align="right">100</th>
      <th align="right">100</th>
      <th align="right">100</th>
      <th align="right">100</th>
      <th align="right">100</th>
      <th align="right">1</th>
    </tr>
    <tr>
      <th align="left"></th>
      <th align="left">Programmes</th>
      <th align="right">0</th>
      <th align="right">100</th>
      <th align="right">10,000</th>
      <th align="right">100,000</th>
      <th align="right">250,000</th>
      <th align="right">500,000</th>
      <th align="right">1,000,000</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <th align="left">🟢</th>
      <th align="left">@iptv/xmltv</th>
      <td align="right">~1 μs</td>
      <td align="right">~41 μs</td>
      <td align="right">~3 ms</td>
      <td align="right">~48 ms</td>
      <td align="right">~126 ms</td>
      <td align="right">~236 ms</td>
      <td align="right">~475 ms</td>
    </tr>
    <tr>
      <th align="left">🔴</th>
      <th align="left">epg-parser</th>
      <td align="right">~15 μs</td>
      <td align="right">~1.98 ms</td>
      <td align="right">~183 ms</td>
      <td align="right">~1.84 s</td>
      <td align="right">~4.59 s</td>
      <td align="right">~10 s</td>
      <td align="right">~23 s</td>
    </tr>
  </tbody>
</table>

<p><sup>The ops/sec tables come from <code>pnpm run benchmark</code>. The dense guide is generated by <code>tests/fixtures/denseGuide.ts</code> and has 20 channels and 1,440 programmes, where every programme uses most of the elements in the DTD. The file timings are the median time of repeated <code>parseXmltv</code> calls in one Node process. Both use the built <code>dist/xmltv.js</code> on Node 26. The xmltv library is event based, so it is not included in the file parsing timings.</sup></p>

<p><sup>These benchmarks were run on a 2021 MacBook Pro M1 Max (10 cores) with 64 GB of RAM.</sup></p>

---

## 🎯 Future Goals

### Worker Support

Even though it's fast and it won't block for long, this will block your main thread whilst it runs. I'd like to add support for running the parser in a worker so it doesn't block at all.

### Streaming Support

A streaming parser that reads a file in chunks and gives you one channel or programme at a time, so that a large guide never has to be held in memory. This is planned and not built yet.

### CLI Module

A command line program that can be piped around to convert files from one format to another.

## 🚫 Non-Goals

### Generic XML Parsing

This library is designed to parse and generate XMLTV files only. It is not designed to be a generic XML parser or generator. If you need to parse generic XML files, you should use [Eksml](https://github.com/evoactivity/eksml) or [tXml](https://github.com/TobiasNickel/txml) instead.

### Altering the Shape of the Data

The shape of the `Xmltv` type is designed to match the [XMLTV DTD](https://raw.githubusercontent.com/XMLTV/xmltv/master/xmltv.dtd) as closely as possible. If you need a different object you can convert the `Xmltv` object to your desired shape.

---

## 🤝 Contributing

Contributions are welcome! Even better if they align with the [future goals](#-future-goals).

The Node version is set in `.prototools` for [proto](https://moonrepo.dev/proto), and the pnpm version is set by `packageManager` in `package.json`.

You'll need to be able to run the tests and benchmarks. To do so, you will need to run the `./create-fixtures.sh` script in the `tools` directory to generate the necessary fixture files.

To be accepted your PR must pass all tests and not negatively impact the benchmarks. Some commands to help you:

- `pnpm run test` - Run the vitest suite
- `pnpm run benny` - Run additional benchmarks
- `pnpm run benchmark` - Run the benchmarks with vitest
- `pnpm run nanobench` - Run additional benchmarks

This project uses [release-plan](https://github.com/embroider-build/release-plan) to manage releases. The changelog is built from pull request titles and labels, so give your PR a title that makes sense to users of the library. See [RELEASE.md](./RELEASE.md) for the labels and the release steps.

## 📄 License & Credit

This library is licensed under the [MIT License](https://github.com/ektotv/xmltv/LICENSE.md) and is free to use in both open source and commercial projects.

The parser builds on the approach of [Eksml](https://github.com/evoactivity/eksml) and the [tXml](https://github.com/TobiasNickel/txml) library by [@TobiasNickel](https://github.com/TobiasNickel). The XML entity decoder is copied from Eksml.
