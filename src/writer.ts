import { IMAGE_SIZES, IMAGE_TYPES, LENGTH_UNITS, REVIEW_TYPES, SUBTITLES_TYPES } from './dtdValues.ts';
import type {
  Xmltv,
  XmltvActor,
  XmltvChannel,
  XmltvCreditImage,
  XmltvCredits,
  XmltvExtraAttributes,
  XmltvExtraElement,
  XmltvIcon,
  XmltvImage,
  XmltvPremiere,
  XmltvProgramme,
  XmltvRating,
  XmltvUrl,
} from './types.ts';
import { dateToXmltvUtcTimestamp, END_TIME, FIRST_YEAR, LAST_YEAR } from './utils.ts';

// The orientations the DTD allows, after lower case is written in upper case
const DTD_ORIENTATIONS: readonly string[] = ['P', 'L'];

/**
 * The writer has one function for each kind of element. Each one reads the fields
 * it knows by name and writes them in the order the DTD requires, which is much
 * faster than walking the keys of every object.
 */

export type XmltvWriteProblem = {
  /** Which list the skipped item is in */
  section: 'channels' | 'programmes';
  /** The position of the skipped item in that list */
  index: number;
  /** What is wrong, eg `Skipped programmes[7]: title must be an array, got string` */
  message: string;
};

export type WriteXmltvOptions = {
  /**
   * Write the attributes and elements held in `extraAttributes` and `extra`.
   * Set it to `false` to write a file that only has what the XMLTV DTD allows.
   *
   * @default true
   */
  extensions?: boolean;

  /**
   * Called with the channels and programmes that were left out of the output because
   * a value in them has the wrong type. Throw from it to stop the write.
   *
   * @default Prints one warning with `console.warn` for each call
   */
  onInvalid?: (problems: XmltvWriteProblem[]) => void;

  /**
   * How many skipped items to collect before `onInvalid` is called. With 1 or less it
   * is called for each skipped item as it happens. With `Infinity` it is called once,
   * after the last item, with every skipped item.
   *
   * @default Infinity
   */
  invalidBatch?: number;

  /**
   * Write the channels. With `false` the channels are left out and not checked.
   *
   * @default true
   */
  includeChannels?: boolean;

  /**
   * Write the programmes. With `false` the programmes are left out and not checked.
   *
   * @default true
   */
  includeProgrammes?: boolean;

  /**
   * Leave out every programme whose channel is not written, without reporting it. The
   * XMLTV DTD allows a programme for a channel the guide does not have, so by default
   * such programmes are written. It cannot be used with `includeChannels: false`, because
   * then every programme would be left out.
   *
   * A programme whose channel was left out as invalid is always left out, unless another
   * channel with the same id is written.
   *
   * @default false
   */
  dropProgrammesWithoutChannels?: boolean;

  /**
   * Write each element on its own line, indented by this text once for each level, eg
   * two spaces or a tab. It may only have spaces and tabs. An element that holds text is
   * kept on one line, so no text in the document changes.
   *
   * @default undefined, which writes the whole document on one line
   */
  indent?: string;
};

type WithLang = XmltvPremiere;

// A tab or line break in an attribute, and a carriage return anywhere, is written as a
// character reference, because an XML reader would turn it into a space or a line feed
const replacements: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\t': '&#9;',
  '\n': '&#10;',
  '\r': '&#13;',
};

function createReplacer(special: RegExp) {
  return (text: string): string => {
    special.lastIndex = 0;
    let match = special.exec(text);
    if (match === null) {
      return text;
    }

    let escaped = '';
    let last = 0;

    do {
      escaped += text.substring(last, match.index) + replacements[match[0]];
      last = match.index + 1;
    } while ((match = special.exec(text)) !== null);

    return escaped + text.substring(last);
  };
}

const replaceInText = /* @__PURE__ */ createReplacer(/[&<>\r]/g);
const replaceInAttribute = /* @__PURE__ */ createReplacer(/[&<>"\t\n\r]/g);
const TEXT_SPECIAL = /[&<>\r]/;
const ATTRIBUTE_SPECIAL = /[&<>"\t\n\r]/;

// Most strings have nothing to escape, and a test with a regular expression that keeps
// no position is the fastest way to find that out
function escapeText(text: string): string {
  return typeof text === 'string' && !TEXT_SPECIAL.test(text) ? text : replaceInText(text);
}

function escapeAttribute(text: string): string {
  return typeof text === 'string' && !ATTRIBUTE_SPECIAL.test(text) ? text : replaceInAttribute(text);
}

// The output is built in module variables. Appending to one is faster than returning a
// string from every function and joining them. `out` is the part that is being written,
// and `finished` is everything before it.
let out = '';
let finished = '';
let writeExtensions = true;

/**
 * Markup that comes next in the output and is not in `out` yet, and the number of that
 * text. Most of the markup of a guide repeats: `</title><desc lang="en">` is the same
 * in every programme. So markup is not appended piece by piece. It is collected here,
 * and each place that adds to it first looks for the text it made the last time it
 * followed the same markup. All the markup between two values is then appended as one
 * string that was made once, which leaves far fewer pieces for every later step.
 *
 * Each text has a number, because comparing numbers is much faster than comparing
 * strings. 0 is the number of the empty text.
 */
let pending = '';
let pendingId = 0;
let lastId = 0;

// True while a channel or programme is being written
let insideItem = false;

/**
 * A string made by appending is held by V8 as a tree of its pieces, and the garbage
 * collector has to visit every piece that is still in use. For a large guide that costs
 * more than the write itself. Reading one character makes V8 copy the pieces into one
 * block (flatten), so when a guide is large `out` is flattened and moved to `finished`
 * each time it reaches CHUNK_LENGTH.
 *
 * The tree of a small guide is gone before the collector has much to do with it, and
 * flattening it here only does what the reader of the output does anyway. So a guide
 * that is expected to be shorter than SMALL_GUIDE_LENGTH is returned as it is.
 */
const CHUNK_LENGTH = 131072;
const SMALL_GUIDE_LENGTH = 4194304;

function finishChunk(): void {
  flatten(out);
  finished += out;
  out = '';
}

// Changed by every flatten so that the engine cannot leave out the read
let flattenCheck = 0;

// Makes V8 copy the pieces of a string into one block, which reading a character does
function flatten(text: string): void {
  flattenCheck = (flattenCheck + text.charCodeAt(0)) & 0xffff;
}

function hasOldValueKey(element: unknown): boolean {
  return typeof element === 'object' && element !== null && '_value' in element;
}

/**
 * The writer reads fixed fields and does not look at the shape of each value, so a
 * value of the wrong type would be written as text such as "undefined". These checks
 * stop that. They only run a `typeof` or `Array.isArray` test unless they fail.
 *
 * An error inside a channel or programme is caught by `writeItems`, which leaves that
 * item out. An error anywhere else stops the write.
 *
 * Pass `element` when checking its `value`, so that an object written for version 1,
 * where the key was `_value`, gets a message that names the new key.
 */
function invalid(name: string, expected: string, value: unknown, element?: unknown): never {
  const field = name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase());
  const renamed = value === undefined && hasOldValueKey(element) ? ' (_value was renamed to value)' : '';

  failWrite(`${field} must be ${expected}, got ${describeType(value)}${renamed}`);
}

function describeType(value: unknown): string {
  return value === null
    ? 'null'
    : Array.isArray(value)
      ? 'an array'
      : value instanceof Date
        ? 'an invalid Date'
        : typeof value;
}

function failWrite(problem: string): never {
  throw new TypeError(insideItem ? problem : `Cannot write tv: ${problem}`);
}

// For an attribute the DTD gives a list of values for
function isOneOf(name: string, allowed: readonly (string | number)[], value: unknown): void {
  for (let i = 0; i < allowed.length; i++) {
    if (allowed[i] === value) {
      return;
    }
  }

  const list = allowed.slice(0, -1).join(', ') + ' or ' + allowed[allowed.length - 1];
  const got =
    typeof value === 'string' ? JSON.stringify(value) : typeof value === 'number' ? String(value) : describeType(value);
  failWrite(`${name} must be one of ${list}, got ${got}`);
}

function isList(name: string, list: unknown[]): void {
  if (!Array.isArray(list)) {
    invalid(name, 'an array', list);
  }
}

function isObject(name: string, value: object): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    invalid(name, 'an object', value);
  }
}

// For an element the DTD requires at least one of. A value that is not an array is reported
// by isList where the list is written.
function isRequiredList(name: string, list: unknown[] | undefined): void {
  if (list === undefined || (Array.isArray(list) && list.length === 0)) {
    failWrite(
      `${name} must be an array with at least one item, got ${list === undefined ? 'undefined' : 'an empty array'}`,
    );
  }
}

// How many texts each place remembers. The oldest one is replaced.
const REMEMBERED = 8;

/**
 * State for the `indent` option. `line` is the line break and indent that goes before
 * an element at the current depth. It is undefined when the output is on one line, and
 * inside an element that holds text, where a line break would change the text.
 */
let currentIndent: string | undefined;
let lines: Markup[] = [];
let line: Markup | undefined;
let depth = 0;
// Counts the lines started, so that an element can tell if anything was written inside it
let linesStarted = 0;

function getLine(lineDepth: number): Markup {
  while (lines.length <= lineDepth) {
    lines.push(createMarkup('\n' + (currentIndent ?? '').repeat(lines.length)));
  }

  return lines[lineDepth];
}

/**
 * A line break follows every kind of close tag, which is more kinds than a piece of
 * markup remembers. So it is not joined to the markup before it. That markup is written,
 * and the line break becomes the start of the next piece.
 */
function addLine(lineMarkup: Markup): void {
  out += pending;
  pending = lineMarkup.text;
  pendingId = lineMarkup.id;
}

// Goes before the open tag of every element
function startLine(): void {
  if (line !== undefined) {
    addLine(line);
    linesStarted++;
  }
}

// Goes after the open tag of an element that only holds other elements
function openContainer(): number {
  if (line !== undefined) {
    line = getLine(++depth);
  }

  return linesStarted;
}

// Goes before the close tag, which gets its own line when the element is not empty
function closeContainer(linesBefore: number): void {
  if (line !== undefined) {
    line = getLine(--depth);
    if (linesStarted !== linesBefore) {
      addLine(line);
    }
  }
}

// A line break and indent to put inside markup that is made as one text
function getLineText(lineDepth: number): string {
  return line === undefined ? '' : getLine(lineDepth).text;
}

function formatOnLine(lineText: string, element: string): string {
  return element === '' ? '' : lineText + element;
}

// Appends the pending markup and then a value
function writeValue(value: string | number): void {
  out = out + pending + value;
  pending = '';
  pendingId = 0;
}

/**
 * Appends a text that includes the pending markup. A text that was made for the first
 * time is written this way and not left pending, because the places after it would not
 * know it either, and would each replace a text they know.
 */
function writeNewText(text: string): void {
  out += text;
  pending = '';
  pendingId = 0;
}

/**
 * A value from the parser can be a part of the parsed document that keeps the whole
 * document in memory. A value that is remembered after the write is copied first.
 * Adding a space makes a new string, and cutting it off again leaves a string that
 * only keeps the new string in memory.
 */
function copyValue<Value>(value: Value): Value | string {
  return typeof value === 'string' ? (' ' + value).substring(1) : value;
}

// A fixed piece of markup, with the texts made when it followed other markup
type Markup = {
  text: string;
  id: number;
  // The number of the markup it followed last, and the joined text and its number
  recentBeforeId: number;
  recentText: string;
  recentId: number;
  // The same for the markup it followed before that
  beforeIds: number[];
  texts: string[];
  ids: number[];
  // The position that the next new text replaces
  next: number;
};

function createMarkup(text: string): Markup {
  return {
    text,
    id: ++lastId,
    recentBeforeId: -1,
    recentText: '',
    recentId: 0,
    beforeIds: [],
    texts: [],
    ids: [],
    next: 0,
  };
}

function addMarkup(markup: Markup): void {
  const beforeId = pendingId;

  if (beforeId === 0) {
    pending = markup.text;
    pendingId = markup.id;
  } else if (markup.recentBeforeId === beforeId) {
    pending = markup.recentText;
    pendingId = markup.recentId;
  } else {
    addMarkupAfterOther(markup, beforeId);
  }
}

function addMarkupAfterOther(markup: Markup, beforeId: number): void {
  const beforeIds = markup.beforeIds;

  for (let i = 0; i < beforeIds.length; i++) {
    if (beforeIds[i] === beforeId) {
      markup.recentBeforeId = beforeId;
      pending = markup.recentText = markup.texts[i];
      pendingId = markup.recentId = markup.ids[i];
      return;
    }
  }

  const text = pending + markup.text;
  const position = markup.next;
  markup.next = (position + 1) % REMEMBERED;
  beforeIds[position] = beforeId;
  markup.texts[position] = text;
  markup.ids[position] = ++lastId;
  flatten(text);
  writeNewText(text);
}

// The open tags of an element for the values of its one attribute, such as `<title lang="en">`
type OpenTags = {
  // `<title lang="`
  start: string;
  // `">`
  end: string;
  recentBeforeId: number;
  recentValue: string;
  recentText: string;
  recentId: number;
  beforeIds: number[];
  values: string[];
  texts: string[];
  ids: number[];
  next: number;
};

function createOpenTags(start: string, end: string): OpenTags {
  return {
    start,
    end,
    recentBeforeId: -1,
    recentValue: '',
    recentText: '',
    recentId: 0,
    beforeIds: [],
    values: [],
    texts: [],
    ids: [],
    next: 0,
  };
}

function addOpenTag(tags: OpenTags, value: string): void {
  const beforeId = pendingId;

  if (tags.recentBeforeId === beforeId && tags.recentValue === value) {
    pending = tags.recentText;
    pendingId = tags.recentId;
    return;
  }

  const beforeIds = tags.beforeIds;
  const values = tags.values;

  for (let i = 0; i < beforeIds.length; i++) {
    if (beforeIds[i] === beforeId && values[i] === value) {
      tags.recentBeforeId = beforeId;
      tags.recentValue = value;
      pending = tags.recentText = tags.texts[i];
      pendingId = tags.recentId = tags.ids[i];
      return;
    }
  }

  const text = pending + tags.start + escapeAttribute(value) + tags.end;
  const position = tags.next;
  tags.next = (position + 1) % REMEMBERED;
  beforeIds[position] = beforeId;
  values[position] = copyValue(value);
  tags.texts[position] = text;
  tags.ids[position] = ++lastId;
  flatten(text);
  writeNewText(text);
}

/**
 * Markup that depends on up to four values, such as `<image type="poster" size="3">`.
 * It has too many forms to be left pending, because every place after it would have to
 * remember a text for each form. It is written as one piece with the markup before it.
 */
type ValueMarkupEntry = {
  beforeId: number;
  first: unknown;
  second: unknown;
  third: unknown;
  fourth: unknown;
  text: string;
};
type ValueMarkup = { entries: ValueMarkupEntry[]; recent: ValueMarkupEntry; next: number };

function createValueMarkup(): ValueMarkup {
  const entries: ValueMarkupEntry[] = [];
  for (let i = 0; i < REMEMBERED; i++) {
    // No text has the number -1, so an entry that was never filled never matches
    entries.push({ beforeId: -1, first: 0, second: 0, third: 0, fourth: 0, text: '' });
  }

  return { entries, recent: entries[0], next: 0 };
}

function forgetValueMarkup(markup: ValueMarkup): void {
  for (let i = 0; i < REMEMBERED; i++) {
    markup.entries[i].beforeId = -1;
  }
}

function isSameValueMarkup(
  entry: ValueMarkupEntry,
  first: unknown,
  second: unknown,
  third: unknown,
  fourth: unknown,
): boolean {
  return (
    entry.beforeId === pendingId &&
    entry.first === first &&
    entry.second === second &&
    entry.third === third &&
    entry.fourth === fourth
  );
}

// Writes the markup for these values and returns true, when it is remembered
function writeKnownValueMarkup(
  markup: ValueMarkup,
  first: unknown,
  second: unknown,
  third: unknown,
  fourth: unknown,
): boolean {
  let entry = markup.recent;

  if (!isSameValueMarkup(entry, first, second, third, fourth)) {
    const entries = markup.entries;
    let i = 0;
    while (i < REMEMBERED && !isSameValueMarkup(entries[i], first, second, third, fourth)) {
      i++;
    }
    if (i === REMEMBERED) {
      return false;
    }

    entry = entries[i];
    markup.recent = entry;
  }

  writeNewText(entry.text);
  return true;
}

/**
 * Writes `text`, which is the markup for these values, and remembers it. Only call
 * this with values that were checked, because a later write trusts what is remembered.
 */
function writeValueMarkup(
  markup: ValueMarkup,
  first: unknown,
  second: unknown,
  third: unknown,
  fourth: unknown,
  text: string,
): void {
  const entry = markup.entries[markup.next];
  markup.next = (markup.next + 1) % REMEMBERED;
  entry.beforeId = pendingId;
  entry.first = copyValue(first);
  entry.second = copyValue(second);
  entry.third = copyValue(third);
  entry.fourth = copyValue(fourth);
  entry.text = pending + text;
  flatten(entry.text);
  writeNewText(entry.text);
}

// The pieces of an element that has text and one optional attribute, made once
type Tag = {
  name: string;
  attribute: string;
  // The attributes the DTD has on the element
  dtdAttributes: readonly string[];
  // ` lang="`
  attributePrefix: string;
  // `<title`
  start: string;
  // `<title lang="`
  startWithAttribute: Markup;
  // `<title>`
  open: Markup;
  // `</title>`
  close: Markup;
  // `<title lang="en">`
  opensWithAttribute: OpenTags;
};

// The attributes the DTD has on each element. An extra attribute with one of these names
// would be written twice.
const NO_ATTRIBUTES: readonly string[] = [];
const TV_ATTRIBUTES: readonly string[] = [
  'date',
  'source-info-url',
  'source-info-name',
  'source-data-url',
  'generator-info-name',
  'generator-info-url',
];
const CHANNEL_ATTRIBUTES: readonly string[] = ['id'];
const PROGRAMME_ATTRIBUTES: readonly string[] = [
  'start',
  'stop',
  'pdc-start',
  'vps-start',
  'showview',
  'videoplus',
  'channel',
  'clumpidx',
];
const ACTOR_ATTRIBUTES: readonly string[] = ['role', 'guest'];
const ICON_ATTRIBUTES: readonly string[] = ['src', 'width', 'height'];
const IMAGE_ATTRIBUTES: readonly string[] = ['type', 'size', 'orient', 'system'];
const SYSTEM_ATTRIBUTES: readonly string[] = ['system'];
const LENGTH_ATTRIBUTES: readonly string[] = ['units'];
const PREVIOUSLY_SHOWN_ATTRIBUTES: readonly string[] = ['start', 'channel'];
const SUBTITLES_ATTRIBUTES: readonly string[] = ['type'];
const REVIEW_ATTRIBUTES: readonly string[] = ['type', 'source', 'reviewer', 'lang'];

function createTag(name: string, attribute = 'lang', dtdAttributes: readonly string[] = [attribute]): Tag {
  const start = '<' + name;
  const attributePrefix = ' ' + attribute + '="';

  return {
    name,
    attribute,
    dtdAttributes,
    attributePrefix,
    start,
    startWithAttribute: createMarkup(start + attributePrefix),
    open: createMarkup(start + '>'),
    close: createMarkup('</' + name + '>'),
    opensWithAttribute: createOpenTags(start + attributePrefix, '">'),
  };
}

const DISPLAY_NAME = /* @__PURE__ */ createTag('display-name');
const TITLE = /* @__PURE__ */ createTag('title');
const SUB_TITLE = /* @__PURE__ */ createTag('sub-title');
const DESC = /* @__PURE__ */ createTag('desc');
const CATEGORY = /* @__PURE__ */ createTag('category');
const KEYWORD = /* @__PURE__ */ createTag('keyword');
const LANGUAGE = /* @__PURE__ */ createTag('language');
const ORIG_LANGUAGE = /* @__PURE__ */ createTag('orig-language');
const COUNTRY = /* @__PURE__ */ createTag('country');
const PREMIERE = /* @__PURE__ */ createTag('premiere');
const LAST_CHANCE = /* @__PURE__ */ createTag('last-chance');
const URL = /* @__PURE__ */ createTag('url', 'system');
const DIRECTOR = /* @__PURE__ */ createTag('director', 'role', NO_ATTRIBUTES);
const ACTOR = /* @__PURE__ */ createTag('actor', 'role', ACTOR_ATTRIBUTES);
const WRITER = /* @__PURE__ */ createTag('writer', 'role', NO_ATTRIBUTES);
const ADAPTER = /* @__PURE__ */ createTag('adapter', 'role', NO_ATTRIBUTES);
const PRODUCER = /* @__PURE__ */ createTag('producer', 'role', NO_ATTRIBUTES);
const COMPOSER = /* @__PURE__ */ createTag('composer', 'role', NO_ATTRIBUTES);
const EDITOR = /* @__PURE__ */ createTag('editor', 'role', NO_ATTRIBUTES);
const PRESENTER = /* @__PURE__ */ createTag('presenter', 'role', NO_ATTRIBUTES);
const COMMENTATOR = /* @__PURE__ */ createTag('commentator', 'role', NO_ATTRIBUTES);
const GUEST = /* @__PURE__ */ createTag('guest', 'role', NO_ATTRIBUTES);
const RATING = /* @__PURE__ */ createTag('rating', 'system');
const STAR_RATING = /* @__PURE__ */ createTag('star-rating', 'system');

const TV_CLOSE = /* @__PURE__ */ createMarkup('</tv>');
const CHANNEL_START = /* @__PURE__ */ createMarkup('<channel id="');
const CHANNEL_CLOSE = /* @__PURE__ */ createMarkup('</channel>');
const PROGRAMME_START_WITH_START = /* @__PURE__ */ createMarkup('<programme start="');
const PROGRAMME_CLOSE = /* @__PURE__ */ createMarkup('</programme>');
const STOP = /* @__PURE__ */ createMarkup(' stop="');
const PDC_START = /* @__PURE__ */ createMarkup(' pdc-start="');
const VPS_START = /* @__PURE__ */ createMarkup(' vps-start="');
const TV_DATE = /* @__PURE__ */ createMarkup(' date="');
const CHANNEL_ATTRIBUTE = /* @__PURE__ */ createMarkup(' channel="');
const END_OF_VALUE_AND_TAG = /* @__PURE__ */ createMarkup('">');
const END_OF_VALUE_AND_EMPTY_TAG = /* @__PURE__ */ createMarkup('"/>');
const EMPTY_TAG_END = /* @__PURE__ */ createMarkup('/>');
const TAG_END = /* @__PURE__ */ createMarkup('>');
const QUOTE = /* @__PURE__ */ createMarkup('"');
const GUEST_YES_AFTER_ROLE = /* @__PURE__ */ createMarkup('" guest="yes">');
const GUEST_NO_AFTER_ROLE = /* @__PURE__ */ createMarkup('" guest="no">');
const CREDITS_OPEN = /* @__PURE__ */ createMarkup('<credits>');
const CREDITS_CLOSE = /* @__PURE__ */ createMarkup('</credits>');
const DATE_OPEN = /* @__PURE__ */ createMarkup('<date>');
const DATE_CLOSE = /* @__PURE__ */ createMarkup('</date>');
const LENGTH_CLOSE = /* @__PURE__ */ createMarkup('</length>');
const ICON_START = /* @__PURE__ */ createMarkup('<icon src="');
const EPISODE_NUM_CLOSE = /* @__PURE__ */ createMarkup('</episode-num>');
const PREVIOUSLY_SHOWN_START = /* @__PURE__ */ createMarkup('<previously-shown');
const PREVIOUSLY_SHOWN_START_WITH_START = /* @__PURE__ */ createMarkup('<previously-shown start="');
const NEW = /* @__PURE__ */ createMarkup('<new/>');
const SUBTITLES_OPEN = /* @__PURE__ */ createMarkup('<subtitles>');
const SUBTITLES_CLOSE = /* @__PURE__ */ createMarkup('</subtitles>');
const VALUE_OPEN = /* @__PURE__ */ createMarkup('<value>');
const VALUE_CLOSE = /* @__PURE__ */ createMarkup('</value>');
const REVIEW_CLOSE = /* @__PURE__ */ createMarkup('</review>');
const IMAGE_CLOSE = /* @__PURE__ */ createMarkup('</image>');
// The end of a timestamp on a whole minute, without and with the quote that ends an attribute
const ZERO_SECONDS = /* @__PURE__ */ createMarkup('00 +0000');
const ZERO_SECONDS_QUOTED = /* @__PURE__ */ createMarkup('00 +0000"');

const EPISODE_NUM_OPENS = /* @__PURE__ */ createOpenTags('<episode-num system="', '">');
const SUBTITLES_OPENS = /* @__PURE__ */ createOpenTags('<subtitles type="', '">');
const LENGTH_OPENS = /* @__PURE__ */ createOpenTags('<length units="', '">');
const ICON_ENDS = /* @__PURE__ */ createValueMarkup();
const IMAGE_OPENS = /* @__PURE__ */ createValueMarkup();
const REVIEW_OPENS = /* @__PURE__ */ createValueMarkup();
const VIDEOS = /* @__PURE__ */ createValueMarkup();
const AUDIOS = /* @__PURE__ */ createValueMarkup();

// `prefix` is the name as it is written, for example ` src="`
function formatAttribute(name: string, prefix: string, value: string | number | undefined): string {
  if (value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return prefix + escapeAttribute(value) + '"';
  }
  if (typeof value !== 'number') {
    invalid(name, 'a string or a number', value);
  }
  return prefix + value + '"';
}

// `yes` and `no` are the whole element, for example `<present>yes</present>`
function formatYesOrNo(name: string, yes: string, no: string, value: boolean | undefined): string {
  if (value === undefined) {
    return '';
  }
  if (typeof value !== 'boolean') {
    invalid(name, 'a boolean', value);
  }
  return value ? yes : no;
}

function formatPlainText(name: string, open: string, close: string, value: string | undefined): string {
  if (value === undefined) {
    return '';
  }
  if (typeof value !== 'string') {
    invalid(name, 'a string', value);
  }
  return open + escapeText(value) + close;
}

const DAY_MS = 86_400_000;
// The first time after the year 9999, which is where the year gets a fifth digit
const DAY_CACHE_SIZE = 64;

// The text of each minute of a day as `hhmm`, and of each second of a minute as
// `ss +0000`, with and without the quote that ends an attribute. Filled by the first write.
const hourMinuteTexts: string[] = [];
const secondTexts: string[] = [];
const quotedSecondTexts: string[] = [];

// The `YYYYMMDD` text of the days written last, since a guide only has a few days.
// A day is kept at the position of its number modulo the size of the cache.
const cachedDays: number[] = [];
const cachedDayTexts: string[] = [];

function formatAsTwoDigits(value: number): string {
  return value < 10 ? '0' + value : '' + value;
}

function fillTimeTexts(): void {
  for (let minute = 0; minute < 1440; minute++) {
    hourMinuteTexts.push(formatAsTwoDigits(Math.floor(minute / 60)) + formatAsTwoDigits(minute % 60));
  }
  for (let second = 0; second < 60; second++) {
    secondTexts.push(formatAsTwoDigits(second) + ' +0000');
    quotedSecondTexts.push(formatAsTwoDigits(second) + ' +0000"');
  }
  for (let slot = 0; slot < DAY_CACHE_SIZE; slot++) {
    cachedDays.push(-1);
    cachedDayTexts.push('');
  }
}

/**
 * Writes `prefix` and the timestamp of `value`, followed by a quote when `quoted` is
 * true. The six calls that `dateToXmltvUtcTimestamp` makes on the Date are slow, so the
 * text is put together from the time in milliseconds and the tables above.
 */
function writeTimestamp(name: string, prefix: Markup, value: Date, quoted: boolean): void {
  if (!(value instanceof Date)) {
    invalid(name, 'a valid Date', value);
  }
  const time = value.getTime();

  if (time >= 0 && time < END_TIME) {
    const day = Math.floor(time / DAY_MS);
    const slot = day % DAY_CACHE_SIZE;
    let dayText = cachedDayTexts[slot];

    if (cachedDays[slot] !== day) {
      dayText =
        value.getUTCFullYear() + formatAsTwoDigits(value.getUTCMonth() + 1) + formatAsTwoDigits(value.getUTCDate());
      cachedDays[slot] = day;
      cachedDayTexts[slot] = dayText;
    }

    const secondOfDay = Math.floor((time - day * DAY_MS) / 1000);
    const minute = Math.floor(secondOfDay / 60);
    const second = secondOfDay - minute * 60;

    addMarkup(prefix);
    out = out + pending + dayText + hourMinuteTexts[minute];
    pending = '';
    pendingId = 0;

    // Most programmes start on a whole minute, and then the end of the timestamp is
    // left pending so that it becomes one piece with the markup after it
    if (second === 0) {
      addMarkup(quoted ? ZERO_SECONDS_QUOTED : ZERO_SECONDS);
    } else {
      out += quoted ? quotedSecondTexts[second] : secondTexts[second];
    }
  } else if (time !== time) {
    // An invalid Date has a time of NaN, which is not equal to itself
    invalid(name, 'a valid Date', value);
  } else {
    // A timestamp must be in the years 1800 to 9999, as the parser reads them
    const year = value.getUTCFullYear();
    if (year < FIRST_YEAR || year > LAST_YEAR) {
      failWrite(`${name} must be a Date in the years ${FIRST_YEAR} to ${LAST_YEAR}, got the year ${year}`);
    }
    addMarkup(prefix);
    out = out + pending + dateToXmltvUtcTimestamp(value) + (quoted ? '"' : '');
    pending = '';
    pendingId = 0;
  }
}

function writeDateAttribute(name: string, prefix: Markup, value: Date | undefined): void {
  if (value !== undefined) {
    writeTimestamp(name, prefix, value, true);
  }
}

// The markup of an attribute or an element that is not in the DTD, made the first time its name is seen
type ExtraNames = {
  name: string;
  // ` name="`
  attribute: Markup;
  // `<name`
  start: Markup;
  // `<name>`
  open: Markup;
  // `<name/>`
  empty: Markup;
  // `</name>`
  close: Markup;
};

const REMEMBERED_NAMES = 256;
const extraNamesByName = /* @__PURE__ */ new Map<string, ExtraNames>();
let recentExtraNames: ExtraNames | undefined;

// A name as XML 1.0 defines it
const XML_NAME =
  /^[:A-Z_a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}][-.0-9:A-Z_a-z\u00B7\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u037D\u037F-\u1FFF\u200C\u200D\u203F\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}]*$/u;

// Returns the markup for an extra element or attribute name. A name is checked the first
// time it is seen, and only valid names are remembered.
function getExtraNames(name: string): ExtraNames {
  if (recentExtraNames !== undefined && recentExtraNames.name === name) {
    return recentExtraNames;
  }

  let names = extraNamesByName.get(name);
  if (names === undefined) {
    if (typeof name !== 'string' || !XML_NAME.test(name)) {
      failWrite(
        `the name of an extra element or attribute must be a valid XML name, got ${typeof name === 'string' ? JSON.stringify(name) : describeType(name)}`,
      );
    }
    // The markup is made from the copy, so that it does not keep the parsed document in memory
    const copiedName = copyValue(name);
    names = {
      name: copiedName,
      attribute: createMarkup(' ' + copiedName + '="'),
      start: createMarkup('<' + copiedName),
      open: createMarkup('<' + copiedName + '>'),
      empty: createMarkup('<' + copiedName + '/>'),
      close: createMarkup('</' + copiedName + '>'),
    };
    // A guide with this many different names is not expected, so start again
    if (extraNamesByName.size >= REMEMBERED_NAMES) {
      extraNamesByName.clear();
    }
    extraNamesByName.set(names.name, names);
  }
  recentExtraNames = names;

  return names;
}

/**
 * `extraAttributes` and `extra` are read where each element is written, and not in a
 * function that every element shares. A property read that sees objects of many shapes
 * is several times slower than one that sees the few shapes of one kind of element.
 */
function writeExtraAttributes(
  attributes: Record<string, string> | undefined,
  dtdAttributes: readonly string[] = NO_ATTRIBUTES,
): void {
  if (attributes === undefined || !writeExtensions) {
    return;
  }
  isObject('extraAttributes', attributes);

  for (const name in attributes) {
    // The attribute would be written twice, which makes the XML invalid
    if (dtdAttributes.includes(name)) {
      failWrite(`extraAttributes cannot have ${name}, because the XMLTV DTD has that attribute on this element`);
    }
    addMarkup(getExtraNames(name).attribute);
    writeExtraAttributeValue('extraAttributes', name, attributes[name]);
    addMarkup(QUOTE);
  }
}

function writeExtraAttributeValue(field: string, name: string, value: unknown): void {
  if (typeof value === 'string') {
    writeValue(escapeAttribute(value));
  } else if (typeof value === 'number') {
    writeValue('' + value);
  } else {
    failWrite(`${field}.${name} must be a string or a number, got ${describeType(value)}`);
  }
}

function writeExtraElement(element: XmltvExtraElement): void {
  const names = getExtraNames(element.name);
  const attributes = element.attributes;
  startLine();

  if (attributes !== undefined) {
    isObject('extra.attributes', attributes);
    addMarkup(names.start);
    for (const name in attributes) {
      addMarkup(getExtraNames(name).attribute);
      writeExtraAttributeValue('extra.attributes', name, attributes[name]);
      addMarkup(QUOTE);
    }
  }

  const children = element.children;
  const value = element.value;
  if (value !== undefined && typeof value !== 'string') {
    invalid('extra.value', 'a string', value);
  }
  if (children !== undefined) {
    isList('extra.children', children);
  }
  if (value === undefined && (children === undefined || children.length === 0)) {
    addMarkup(attributes !== undefined ? EMPTY_TAG_END : names.empty);
    return;
  }

  addMarkup(attributes !== undefined ? TAG_END : names.open);
  if (value !== undefined || hasText(children)) {
    // Text and elements together stay on one line, so the text does not change
    const outerLine = line;
    line = undefined;
    if (value !== undefined) {
      writeValue(escapeText(value));
    }
    writeExtraChildren(children);
    line = outerLine;
  } else {
    const linesBefore = openContainer();
    writeExtraChildren(children);
    closeContainer(linesBefore);
  }
  addMarkup(names.close);
}

function hasText(children: (XmltvExtraElement | string)[] | undefined): boolean {
  if (children !== undefined) {
    for (let i = 0; i < children.length; i++) {
      if (typeof children[i] === 'string') {
        return true;
      }
    }
  }
  return false;
}

function writeExtraChildren(children: (XmltvExtraElement | string)[] | undefined): void {
  if (children === undefined) {
    return;
  }
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (typeof child === 'string') {
      writeValue(escapeText(child));
    } else {
      isObject('extra.children', child);
      writeExtraElement(child);
    }
  }
}

function writeExtraElements(list: XmltvExtraElement[] | undefined): void {
  if (list === undefined || !writeExtensions) {
    return;
  }
  isList('extra', list);

  for (let i = 0; i < list.length; i++) {
    writeExtraElement(list[i]);
  }
}

// Writes the open tag and the text of an element, and leaves its close tag pending
function writeTextElement(
  tag: Tag,
  attribute: string | number | undefined,
  element: XmltvExtraAttributes & { value?: string },
): void {
  startLine();
  if (
    (writeExtensions && element.extraAttributes !== undefined) ||
    (attribute !== undefined && typeof attribute !== 'string')
  ) {
    writeValue(tag.start + formatAttribute(tag.attribute, tag.attributePrefix, attribute));
    writeExtraAttributes(element.extraAttributes, tag.dtdAttributes);
    addMarkup(TAG_END);
  } else if (attribute === undefined) {
    addMarkup(tag.open);
  } else {
    addOpenTag(tag.opensWithAttribute, attribute);
  }

  const value = element.value;
  if (typeof value !== 'string') {
    invalid(tag.name + '.value', 'a string', value, element);
  }
  writeValue(escapeText(value));
  addMarkup(tag.close);
}

function writeTextsWithLang(tag: Tag, list: WithLang[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList(tag.name, list);

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    writeTextElement(tag, item.lang, item);
  }
}

// <premiere> and <last-chance> are either `true` or a text with a language
function writeFlag(tag: Tag, value: WithLang | boolean | undefined): void {
  if (value === undefined || value === false) {
    return;
  }

  if (value === true) {
    startLine();
    addMarkup(tag.open);
    addMarkup(tag.close);
  } else if (typeof value === 'object' && value !== null) {
    writeTextElement(tag, value.lang, value);
  } else {
    invalid(tag.name, 'a boolean or an object', value);
  }
}

function writeIcons(list: XmltvIcon[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList('icon', list);

  for (let i = 0; i < list.length; i++) {
    const icon = list[i];
    const src = icon.src;
    startLine();
    const width = icon.width;
    const height = icon.height;

    if (typeof src !== 'string' || (writeExtensions && icon.extraAttributes !== undefined)) {
      if (src === undefined) {
        invalid('icon.src', 'a string', src);
      }
      writeValue(
        '<icon' +
          formatAttribute('src', ' src="', src) +
          formatAttribute('width', ' width="', width) +
          formatAttribute('height', ' height="', height),
      );
      writeExtraAttributes(icon.extraAttributes, ICON_ATTRIBUTES);
      addMarkup(EMPTY_TAG_END);
      continue;
    }

    addMarkup(ICON_START);
    writeValue(escapeAttribute(src));

    // Everything from the quote that ends `src`
    if (!writeKnownValueMarkup(ICON_ENDS, width, height, undefined, undefined)) {
      writeValueMarkup(
        ICON_ENDS,
        width,
        height,
        undefined,
        undefined,
        '"' + formatAttribute('width', ' width="', width) + formatAttribute('height', ' height="', height) + '/>',
      );
    }
  }
}

function writeUrls(list: XmltvUrl[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList('url', list);

  for (let i = 0; i < list.length; i++) {
    const url = list[i];
    writeTextElement(URL, url.system, url);
  }
}

function checkImageAttributes(type: unknown, size: unknown, orient: unknown): void {
  if (type !== undefined) {
    isOneOf('image.type', IMAGE_TYPES, type);
  }
  if (size !== undefined) {
    isOneOf('image.size', IMAGE_SIZES, size);
  }
  if (orient !== undefined) {
    isOneOf('image.orient', DTD_ORIENTATIONS, orient);
  }
}

function writeImages(list: (XmltvImage | XmltvCreditImage)[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList('image', list);

  for (let i = 0; i < list.length; i++) {
    const image = list[i];
    const type = image.type;
    const size = image.size;
    // The type allows lower case, but the DTD only allows P and L
    const orient = image.orient === 'p' ? 'P' : image.orient === 'l' ? 'L' : image.orient;
    const system = image.system;
    startLine();

    // Remembered markup was made from values that were checked, so they are only
    // checked when the markup is made
    if (writeExtensions && image.extraAttributes !== undefined) {
      checkImageAttributes(type, size, orient);
      writeValue(
        '<image' +
          formatAttribute('type', ' type="', type) +
          formatAttribute('size', ' size="', size) +
          formatAttribute('orient', ' orient="', orient) +
          formatAttribute('system', ' system="', system),
      );
      writeExtraAttributes(image.extraAttributes, IMAGE_ATTRIBUTES);
      addMarkup(TAG_END);
    } else if (!writeKnownValueMarkup(IMAGE_OPENS, type, size, orient, system)) {
      checkImageAttributes(type, size, orient);
      writeValueMarkup(
        IMAGE_OPENS,
        type,
        size,
        orient,
        system,
        '<image' +
          formatAttribute('type', ' type="', type) +
          formatAttribute('size', ' size="', size) +
          formatAttribute('orient', ' orient="', orient) +
          formatAttribute('system', ' system="', system) +
          '>',
      );
    }

    const value = image.value;
    if (typeof value !== 'string') {
      invalid('image.value', 'a string', value, image);
    }
    writeValue(escapeText(value));
    addMarkup(IMAGE_CLOSE);
  }
}

function writePeople(tag: Tag, list: XmltvActor[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList(tag.name, list);
  const isActor = tag === ACTOR;

  for (let i = 0; i < list.length; i++) {
    const person = list[i];
    let role: string | undefined;
    let guest: boolean | undefined;
    if (isActor) {
      role = person.role;
      guest = person.guest;
    } else if (person.role !== undefined || person.guest !== undefined) {
      // Version 1 allowed these on every person
      failWrite(`${tag.name} cannot have role or guest, which only an actor has. Use extraAttributes instead`);
    }
    startLine();
    // A person has text, so the images and urls inside stay on the same line
    const outerLine = line;
    line = undefined;

    if ((writeExtensions && person.extraAttributes !== undefined) || (role !== undefined && typeof role !== 'string')) {
      writeValue(
        tag.start +
          formatAttribute('role', ' role="', role) +
          formatYesOrNo('guest', ' guest="yes"', ' guest="no"', guest),
      );
      writeExtraAttributes(person.extraAttributes, tag.dtdAttributes);
      addMarkup(TAG_END);
    } else if (role === undefined) {
      if (guest === undefined) {
        addMarkup(tag.open);
      } else {
        writeValue(tag.start + formatYesOrNo('guest', ' guest="yes">', ' guest="no">', guest));
      }
    } else {
      // A role is a name that seldom repeats, so it is written as a value
      addMarkup(tag.startWithAttribute);
      writeValue(escapeAttribute(role));
      if (guest === undefined) {
        addMarkup(END_OF_VALUE_AND_TAG);
      } else {
        if (typeof guest !== 'boolean') {
          invalid('guest', 'a boolean', guest);
        }
        addMarkup(guest ? GUEST_YES_AFTER_ROLE : GUEST_NO_AFTER_ROLE);
      }
    }

    const value = person.value;
    if (typeof value !== 'string') {
      invalid(tag.name + '.value', 'a string', value, person);
    }
    writeValue(escapeText(value));
    writeImages(person.image);
    writeUrls(person.url);
    writeExtraElements(person.extra);
    line = outerLine;
    addMarkup(tag.close);
  }
}

function writeCredits(value: XmltvCredits): void {
  isObject('credits', value);
  startLine();
  if (writeExtensions && value.extraAttributes !== undefined) {
    writeValue('<credits');
    writeExtraAttributes(value.extraAttributes);
    addMarkup(TAG_END);
  } else {
    addMarkup(CREDITS_OPEN);
  }
  const linesBefore = openContainer();
  writePeople(DIRECTOR, value.director);
  writePeople(ACTOR, value.actor);
  writePeople(WRITER, value.writer);
  writePeople(ADAPTER, value.adapter);
  writePeople(PRODUCER, value.producer);
  writePeople(COMPOSER, value.composer);
  writePeople(EDITOR, value.editor);
  writePeople(PRESENTER, value.presenter);
  writePeople(COMMENTATOR, value.commentator);
  writePeople(GUEST, value.guest);
  writeExtraElements(value.extra);
  closeContainer(linesBefore);
  addMarkup(CREDITS_CLOSE);
}

function writeRatings(tag: Tag, list: XmltvRating[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList(tag.name, list);

  for (let i = 0; i < list.length; i++) {
    const rating = list[i];
    const system = rating.system;
    startLine();

    if (
      (writeExtensions && rating.extraAttributes !== undefined) ||
      (system !== undefined && typeof system !== 'string')
    ) {
      writeValue(tag.start + formatAttribute('system', ' system="', system));
      writeExtraAttributes(rating.extraAttributes, SYSTEM_ATTRIBUTES);
      addMarkup(TAG_END);
    } else if (system === undefined) {
      addMarkup(tag.open);
    } else {
      addOpenTag(tag.opensWithAttribute, system);
    }
    const linesBefore = openContainer();
    startLine();
    addMarkup(VALUE_OPEN);

    const value = rating.value;
    if (typeof value !== 'string') {
      invalid(tag.name + '.value', 'a string', value);
    }
    writeValue(escapeText(value));
    addMarkup(VALUE_CLOSE);
    writeIcons(rating.icon);
    writeExtraElements(rating.extra);
    closeContainer(linesBefore);
    addMarkup(tag.close);
  }
}

function writeChannel(value: XmltvChannel): void {
  isObject('channel', value);
  const id = value.id;
  if (typeof id !== 'string') {
    invalid('id', 'a string', id);
  }
  startLine();
  addMarkup(CHANNEL_START);
  writeValue(escapeAttribute(id));
  if (writeExtensions && value.extraAttributes !== undefined) {
    addMarkup(QUOTE);
    writeExtraAttributes(value.extraAttributes, CHANNEL_ATTRIBUTES);
    addMarkup(TAG_END);
  } else {
    addMarkup(END_OF_VALUE_AND_TAG);
  }
  const displayName = value.displayName;
  isRequiredList('displayName', displayName);
  const linesBefore = openContainer();
  writeTextsWithLang(DISPLAY_NAME, displayName);
  writeIcons(value.icon);
  writeUrls(value.url);
  writeExtraElements(value.extra);
  closeContainer(linesBefore);
  addMarkup(CHANNEL_CLOSE);
}

function writeVideo(video: NonNullable<XmltvProgramme['video']>): void {
  isObject('video', video);
  const present = video.present;
  const colour = video.colour;
  const aspect = video.aspect;
  const quality = video.quality;
  startLine();

  if (writeExtensions && (video.extraAttributes !== undefined || video.extra !== undefined)) {
    writeValue('<video');
    writeExtraAttributes(video.extraAttributes);
    addMarkup(TAG_END);
    const linesBefore = openContainer();
    const inner = getLineText(depth);
    const elements =
      formatOnLine(inner, formatYesOrNo('present', '<present>yes</present>', '<present>no</present>', present)) +
      formatOnLine(inner, formatYesOrNo('colour', '<colour>yes</colour>', '<colour>no</colour>', colour)) +
      formatOnLine(inner, formatPlainText('aspect', '<aspect>', '</aspect>', aspect)) +
      formatOnLine(inner, formatPlainText('quality', '<quality>', '</quality>', quality));
    if (elements !== '') {
      linesStarted++;
    }
    writeValue(elements);
    writeExtraElements(video.extra);
    closeContainer(linesBefore);
    writeValue('</video>');
  } else if (!writeKnownValueMarkup(VIDEOS, present, colour, aspect, quality)) {
    const inner = getLineText(depth + 1);
    const elements =
      formatOnLine(inner, formatYesOrNo('present', '<present>yes</present>', '<present>no</present>', present)) +
      formatOnLine(inner, formatYesOrNo('colour', '<colour>yes</colour>', '<colour>no</colour>', colour)) +
      formatOnLine(inner, formatPlainText('aspect', '<aspect>', '</aspect>', aspect)) +
      formatOnLine(inner, formatPlainText('quality', '<quality>', '</quality>', quality));

    writeValueMarkup(
      VIDEOS,
      present,
      colour,
      aspect,
      quality,
      '<video>' + elements + (elements === '' ? '' : getLineText(depth)) + '</video>',
    );
  }
}

function writeAudio(audio: NonNullable<XmltvProgramme['audio']>): void {
  isObject('audio', audio);
  const present = audio.present;
  const stereo = audio.stereo;
  startLine();

  if (writeExtensions && (audio.extraAttributes !== undefined || audio.extra !== undefined)) {
    writeValue('<audio');
    writeExtraAttributes(audio.extraAttributes);
    addMarkup(TAG_END);
    const linesBefore = openContainer();
    const inner = getLineText(depth);
    const elements =
      formatOnLine(inner, formatYesOrNo('present', '<present>yes</present>', '<present>no</present>', present)) +
      formatOnLine(inner, formatPlainText('stereo', '<stereo>', '</stereo>', stereo));
    if (elements !== '') {
      linesStarted++;
    }
    writeValue(elements);
    writeExtraElements(audio.extra);
    closeContainer(linesBefore);
    writeValue('</audio>');
  } else if (!writeKnownValueMarkup(AUDIOS, present, stereo, undefined, undefined)) {
    const inner = getLineText(depth + 1);
    const elements =
      formatOnLine(inner, formatYesOrNo('present', '<present>yes</present>', '<present>no</present>', present)) +
      formatOnLine(inner, formatPlainText('stereo', '<stereo>', '</stereo>', stereo));

    writeValueMarkup(
      AUDIOS,
      present,
      stereo,
      undefined,
      undefined,
      '<audio>' + elements + (elements === '' ? '' : getLineText(depth)) + '</audio>',
    );
  }
}

function writeProgramme(value: XmltvProgramme): void {
  isObject('programme', value);
  startLine();
  writeTimestamp('start', PROGRAMME_START_WITH_START, value.start, true);
  writeDateAttribute('stop', STOP, value.stop);
  writeDateAttribute('pdc-start', PDC_START, value.pdcStart);
  writeDateAttribute('vps-start', VPS_START, value.vpsStart);

  const showview = value.showview;
  const videoplus = value.videoplus;
  const channel = value.channel;
  const clumpidx = value.clumpidx;

  if (typeof channel === 'string' && showview === undefined && videoplus === undefined && clumpidx === undefined) {
    // A guide has many channels, so the channel is written as a value and not remembered
    addMarkup(CHANNEL_ATTRIBUTE);
    writeValue(escapeAttribute(channel));
    if (writeExtensions && value.extraAttributes !== undefined) {
      addMarkup(QUOTE);
      writeExtraAttributes(value.extraAttributes, PROGRAMME_ATTRIBUTES);
      addMarkup(TAG_END);
    } else {
      addMarkup(END_OF_VALUE_AND_TAG);
    }
  } else {
    if (channel === undefined) {
      invalid('channel', 'a string or a number', channel);
    }
    writeValue(
      formatAttribute('showview', ' showview="', showview) +
        formatAttribute('videoplus', ' videoplus="', videoplus) +
        formatAttribute('channel', ' channel="', channel) +
        formatAttribute('clumpidx', ' clumpidx="', clumpidx),
    );
    writeExtraAttributes(value.extraAttributes, PROGRAMME_ATTRIBUTES);
    addMarkup(TAG_END);
  }

  const title = value.title;
  isRequiredList('title', title);
  const linesBefore = openContainer();
  writeTextsWithLang(TITLE, title);
  writeTextsWithLang(SUB_TITLE, value.subTitle);
  writeTextsWithLang(DESC, value.desc);
  if (value.credits !== undefined) {
    writeCredits(value.credits);
  }
  if (value.date !== undefined) {
    startLine();
    writeTimestamp('date', DATE_OPEN, value.date, false);
    addMarkup(DATE_CLOSE);
  }
  writeTextsWithLang(CATEGORY, value.category);
  writeTextsWithLang(KEYWORD, value.keyword);
  const language = value.language;
  if (language !== undefined) {
    writeTextElement(LANGUAGE, language.lang, language);
  }
  const origLanguage = value.origLanguage;
  if (origLanguage !== undefined) {
    writeTextElement(ORIG_LANGUAGE, origLanguage.lang, origLanguage);
  }

  const length = value.length;
  if (length !== undefined) {
    isObject('length', length);
    const units = length.units;
    const amount = length.value;
    isOneOf('length.units', LENGTH_UNITS, units);
    if (typeof amount !== 'number') {
      invalid('length.value', 'a number', amount, length);
    }
    startLine();
    if (writeExtensions && length.extraAttributes !== undefined) {
      writeValue('<length units="' + escapeAttribute(units) + '"');
      writeExtraAttributes(length.extraAttributes, LENGTH_ATTRIBUTES);
      addMarkup(TAG_END);
    } else {
      addOpenTag(LENGTH_OPENS, units);
    }
    writeValue(amount);
    addMarkup(LENGTH_CLOSE);
  }

  writeIcons(value.icon);
  writeUrls(value.url);
  writeTextsWithLang(COUNTRY, value.country);

  const episodes = value.episodeNum;
  if (episodes !== undefined) {
    isList('episode-num', episodes);

    for (let i = 0; i < episodes.length; i++) {
      const episode = episodes[i];
      // The DTD gives <episode-num> a default system
      const system = episode.system ?? 'onscreen';
      startLine();

      if (typeof system !== 'string' || (writeExtensions && episode.extraAttributes !== undefined)) {
        writeValue('<episode-num' + formatAttribute('system', ' system="', system));
        writeExtraAttributes(episode.extraAttributes, SYSTEM_ATTRIBUTES);
        addMarkup(TAG_END);
      } else {
        addOpenTag(EPISODE_NUM_OPENS, system);
      }

      let episodeValue = episode.value;
      if (typeof episodeValue !== 'string') {
        if (episodeValue !== undefined || hasOldValueKey(episode)) {
          invalid('episode-num.value', 'a string', episodeValue, episode);
        }
        episodeValue = '';
      }
      writeValue(escapeText(episodeValue));
      addMarkup(EPISODE_NUM_CLOSE);
    }
  }

  if (value.video !== undefined) {
    writeVideo(value.video);
  }
  if (value.audio !== undefined) {
    writeAudio(value.audio);
  }

  const previouslyShown = value.previouslyShown;
  if (previouslyShown !== undefined) {
    isObject('previously-shown', previouslyShown);
    startLine();
    if (previouslyShown.start !== undefined) {
      writeTimestamp('start', PREVIOUSLY_SHOWN_START_WITH_START, previouslyShown.start, true);
    } else {
      addMarkup(PREVIOUSLY_SHOWN_START);
    }

    const shownChannel = previouslyShown.channel;
    if (writeExtensions && previouslyShown.extraAttributes !== undefined) {
      writeValue(formatAttribute('channel', ' channel="', shownChannel));
      writeExtraAttributes(previouslyShown.extraAttributes, PREVIOUSLY_SHOWN_ATTRIBUTES);
      addMarkup(EMPTY_TAG_END);
    } else if (shownChannel === undefined) {
      addMarkup(EMPTY_TAG_END);
    } else if (typeof shownChannel === 'string') {
      addMarkup(CHANNEL_ATTRIBUTE);
      writeValue(escapeAttribute(shownChannel));
      addMarkup(END_OF_VALUE_AND_EMPTY_TAG);
    } else {
      writeValue(formatAttribute('channel', ' channel="', shownChannel) + '/>');
    }
  }

  writeFlag(PREMIERE, value.premiere);
  writeFlag(LAST_CHANCE, value.lastChance);
  const isNew = value.new;
  if (isNew !== undefined) {
    if (typeof isNew !== 'boolean') {
      invalid('new', 'a boolean', isNew);
    }
    if (isNew) {
      startLine();
      addMarkup(NEW);
    }
  }

  const subtitles = value.subtitles;
  if (subtitles !== undefined) {
    isList('subtitles', subtitles);

    for (let i = 0; i < subtitles.length; i++) {
      const subtitle = subtitles[i];
      const type = subtitle.type;
      if (type !== undefined) {
        isOneOf('subtitles.type', SUBTITLES_TYPES, type);
      }
      startLine();

      if (
        (writeExtensions && subtitle.extraAttributes !== undefined) ||
        (type !== undefined && typeof type !== 'string')
      ) {
        writeValue('<subtitles' + formatAttribute('type', ' type="', type));
        writeExtraAttributes(subtitle.extraAttributes, SUBTITLES_ATTRIBUTES);
        addMarkup(TAG_END);
      } else if (type === undefined) {
        addMarkup(SUBTITLES_OPEN);
      } else {
        addOpenTag(SUBTITLES_OPENS, type);
      }

      const linesInSubtitles = openContainer();
      const subtitleLanguage = subtitle.language;
      if (subtitleLanguage !== undefined) {
        writeTextElement(LANGUAGE, subtitleLanguage.lang, subtitleLanguage);
      }
      writeExtraElements(subtitle.extra);
      closeContainer(linesInSubtitles);
      addMarkup(SUBTITLES_CLOSE);
    }
  }

  writeRatings(RATING, value.rating);
  writeRatings(STAR_RATING, value.starRating);

  const reviews = value.review;
  if (reviews !== undefined) {
    isList('review', reviews);

    for (let i = 0; i < reviews.length; i++) {
      const review = reviews[i];
      const type = review.type;
      const source = review.source;
      const reviewer = review.reviewer;
      const lang = review.lang;
      startLine();

      // Remembered markup was made from a type that was checked
      if (writeExtensions && review.extraAttributes !== undefined) {
        isOneOf('review.type', REVIEW_TYPES, type);
        writeValue(
          '<review' +
            formatAttribute('type', ' type="', type) +
            formatAttribute('source', ' source="', source) +
            formatAttribute('reviewer', ' reviewer="', reviewer) +
            formatAttribute('lang', ' lang="', lang),
        );
        writeExtraAttributes(review.extraAttributes, REVIEW_ATTRIBUTES);
        addMarkup(TAG_END);
      } else if (!writeKnownValueMarkup(REVIEW_OPENS, type, source, reviewer, lang)) {
        isOneOf('review.type', REVIEW_TYPES, type);
        writeValueMarkup(
          REVIEW_OPENS,
          type,
          source,
          reviewer,
          lang,
          '<review' +
            formatAttribute('type', ' type="', type) +
            formatAttribute('source', ' source="', source) +
            formatAttribute('reviewer', ' reviewer="', reviewer) +
            formatAttribute('lang', ' lang="', lang) +
            '>',
        );
      }

      const reviewValue = review.value;
      if (typeof reviewValue !== 'string') {
        invalid('review.value', 'a string', reviewValue, review);
      }
      writeValue(escapeText(reviewValue));
      addMarkup(REVIEW_CLOSE);
    }
  }

  writeImages(value.image);
  writeExtraElements(value.extra);
  closeContainer(linesBefore);
  addMarkup(PROGRAMME_CLOSE);
}

const SHOWN_PROBLEMS = 5;

function warn(problems: XmltvWriteProblem[]): void {
  const shown = problems.slice(0, SHOWN_PROBLEMS).map((problem) => problem.message);
  if (problems.length > SHOWN_PROBLEMS) {
    shown.push(`and ${problems.length - SHOWN_PROBLEMS} more`);
  }

  console.warn(`@iptv/xmltv left ${problems.length} invalid item(s) out of the output:\n  ${shown.join('\n  ')}`);
}

// The remembered markup of <video> and <audio> has line breaks in it, so it is only right for one indent
function setIndent(indent: string | undefined): void {
  currentIndent = indent;
  lines = [];
  forgetValueMarkup(VIDEOS);
  forgetValueMarkup(AUDIOS);
}

// Collects skipped items and passes them to `onInvalid` in batches
function reporter(options: WriteXmltvOptions | undefined) {
  const onInvalid = options?.onInvalid ?? warn;
  const batch = options?.invalidBatch ?? Infinity;
  let problems: XmltvWriteProblem[] = [];

  function flush(): void {
    if (problems.length === 0) {
      return;
    }

    const batchOfProblems = problems;
    problems = [];

    // `onInvalid` may call `write` itself, which would replace the module state
    const savedOut = out;
    const savedFinished = finished;
    const savedPending = pending;
    const savedPendingId = pendingId;
    const savedExtensions = writeExtensions;
    const savedIndent = currentIndent;
    const savedLine = line;
    const savedDepth = depth;
    const savedLinesStarted = linesStarted;

    try {
      onInvalid(batchOfProblems);
    } finally {
      out = savedOut;
      finished = savedFinished;
      pending = savedPending;
      pendingId = savedPendingId;
      writeExtensions = savedExtensions;
      if (currentIndent !== savedIndent) {
        setIndent(savedIndent);
      }
      depth = savedDepth;
      linesStarted = savedLinesStarted;
      line = savedLine === undefined ? undefined : getLine(savedDepth);
    }
  }

  function add(problem: XmltvWriteProblem): void {
    problems.push(problem);
    // Written this way so that NaN reports every item
    if (!(problems.length < batch)) {
      flush();
    }
  }

  return { add, flush };
}

// The id of a channel, when it has one that a programme can refer to
function readBooleanOption(
  options: WriteXmltvOptions | undefined,
  name: 'includeChannels' | 'includeProgrammes' | 'dropProgrammesWithoutChannels',
  defaultValue: boolean,
): boolean {
  const value = options?.[name];
  if (value === undefined) {
    return defaultValue;
  }
  if (typeof value !== 'boolean') {
    throw new TypeError(`Cannot write tv: ${name} must be a boolean, got ${describeType(value)}`);
  }
  return value;
}

function readChannelId(channel: unknown): string | undefined {
  if (typeof channel !== 'object' || channel === null || !('id' in channel)) {
    return undefined;
  }
  const id = channel.id;
  return typeof id === 'string' || typeof id === 'number' ? String(id) : undefined;
}

// The channel a programme refers to, when it is a string or a number. Any other value is
// left to the checks in writeProgramme, which report it.
function readProgrammeChannel(programme: unknown): string | undefined {
  if (typeof programme !== 'object' || programme === null || !('channel' in programme)) {
    return undefined;
  }
  const channel = programme.channel;
  return typeof channel === 'string' ? channel : typeof channel === 'number' ? String(channel) : undefined;
}

function writeItems<T>(
  section: XmltvWriteProblem['section'],
  list: T[],
  writeItem: (item: T) => void,
  report: (problem: XmltvWriteProblem) => void,
  // Returns false to write the item, true to leave it out without a report, or the reason
  // to report for leaving it out
  checkLeftOut?: (item: T) => boolean | string,
): void {
  const lengthBefore = finished.length + out.length;
  const lineBefore = line;
  const depthBefore = depth;
  let isLargeGuide = false;

  for (let index = 0; index < list.length; index++) {
    // Strings cannot change, so keeping the old ones is enough to undo a partly written item
    const before = out;
    const pendingBefore = pending;
    const pendingIdBefore = pendingId;
    const linesStartedBefore = linesStarted;
    insideItem = true;
    let leftOut: boolean | string = false;

    try {
      // Inside the try, so that a getter that throws is reported for this item
      if (checkLeftOut !== undefined) {
        leftOut = checkLeftOut(list[index]);
      }
      if (leftOut !== false) {
        insideItem = false;
      } else {
        writeItem(list[index]);
        insideItem = false;
      }

      if (out.length >= CHUNK_LENGTH) {
        if (!isLargeGuide) {
          // The length the output will have if the rest of the list is like the items so far
          const lengthPerItem = (finished.length + out.length - lengthBefore) / (index + 1);
          isLargeGuide = lengthBefore + lengthPerItem * list.length >= SMALL_GUIDE_LENGTH;
        }
        if (isLargeGuide) {
          finishChunk();
        }
      }
    } catch (error) {
      insideItem = false;
      out = before;
      pending = pendingBefore;
      pendingId = pendingIdBefore;
      line = lineBefore;
      depth = depthBefore;
      linesStarted = linesStartedBefore;
      const reason = error instanceof Error ? error.message : String(error);
      report({ section, index, message: `Skipped ${section}[${index}]: ${reason}` });
      continue;
    }

    // Outside the try, so that throwing from onInvalid stops the write
    if (typeof leftOut === 'string') {
      report({ section, index, message: `Skipped ${section}[${index}]: ${leftOut}` });
    }
  }
}

/**
 * Writes an `Xmltv` object to an XMLTV string
 *
 * Elements are written in the order the XMLTV DTD requires, whatever order the
 * keys of the object are in.
 *
 * @param xmltv The `Xmltv` object
 * @param options Options to write the XMLTV file
 * @param options.extensions Set to `false` to leave out `extraAttributes` and `extra`
 * @param options.indent Spaces or tabs to indent each level with, one element to a line
 */
export function write(xmltv: Xmltv, options?: WriteXmltvOptions): string {
  writeExtensions = options?.extensions ?? true;
  insideItem = false;
  isObject('xmltv', xmltv);
  const indent = options?.indent;
  if (indent !== undefined && (typeof indent !== 'string' || !/^[ \t]*$/.test(indent))) {
    throw new TypeError('Cannot write tv: indent must be a string that only has spaces and tabs');
  }
  if (indent !== currentIndent) {
    setIndent(indent);
  }
  const includeChannels = readBooleanOption(options, 'includeChannels', true);
  const includeProgrammes = readBooleanOption(options, 'includeProgrammes', true);
  const dropProgrammesWithoutChannels = readBooleanOption(options, 'dropProgrammesWithoutChannels', false);
  if (dropProgrammesWithoutChannels && !includeChannels) {
    throw new TypeError(
      'Cannot write tv: dropProgrammesWithoutChannels cannot be used with includeChannels: false, because every programme would be left out',
    );
  }
  const problems = reporter(options);
  if (hourMinuteTexts.length === 0) {
    fillTimeTexts();
  }
  finished = '';
  pending = '';
  pendingId = 0;
  depth = 0;
  linesStarted = 0;
  if (indent === undefined) {
    line = undefined;
    out = '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE tv SYSTEM "xmltv.dtd"><tv';
  } else {
    line = getLine(0);
    out = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE tv SYSTEM "xmltv.dtd">\n<tv';
  }

  try {
    writeDateAttribute('date', TV_DATE, xmltv.date);
    writeValue(
      formatAttribute('source-info-url', ' source-info-url="', xmltv.sourceInfoUrl) +
        formatAttribute('source-info-name', ' source-info-name="', xmltv.sourceInfoName) +
        formatAttribute('source-data-url', ' source-data-url="', xmltv.sourceDataUrl) +
        formatAttribute('generator-info-name', ' generator-info-name="', xmltv.generatorInfoName) +
        formatAttribute('generator-info-url', ' generator-info-url="', xmltv.generatorInfoUrl),
    );
    writeExtraAttributes(xmltv.extraAttributes, TV_ATTRIBUTES);
    addMarkup(TAG_END);
    const linesBefore = openContainer();

    // The ids of the channels that were written, and of those that were left out as invalid
    const writtenChannelIds = new Set<string>();
    const skippedChannelIds = new Set<string>();

    const channels = xmltv.channels;
    if (channels !== undefined && includeChannels) {
      isList('channels', channels);
      writeItems(
        'channels',
        channels,
        (channel) => {
          writeChannel(channel);
          // writeChannel has checked that the id is a string
          writtenChannelIds.add(channel.id);
        },
        (problem) => {
          const id = readChannelId(channels[problem.index]);
          if (id !== undefined) {
            skippedChannelIds.add(id);
          }
          problems.add(problem);
        },
      );
    }

    const programmes = xmltv.programmes;
    if (programmes !== undefined && includeProgrammes) {
      isList('programmes', programmes);
      if (dropProgrammesWithoutChannels) {
        writeItems('programmes', programmes, writeProgramme, problems.add, (programme) => {
          const channel = readProgrammeChannel(programme);
          return channel !== undefined && !writtenChannelIds.has(channel);
        });
      } else if (skippedChannelIds.size !== 0) {
        // The programmes of a channel that was left out are left out too, so that no
        // programme refers to a channel the guide had and lost. Each one is reported.
        writeItems('programmes', programmes, writeProgramme, problems.add, (programme) => {
          const channel = readProgrammeChannel(programme);
          return channel !== undefined && skippedChannelIds.has(channel) && !writtenChannelIds.has(channel)
            ? `its channel ${JSON.stringify(channel)} was left out`
            : false;
        });
      } else {
        writeItems('programmes', programmes, writeProgramme, problems.add);
      }
    }

    writeExtraElements(xmltv.extra);
    closeContainer(linesBefore);
    addMarkup(TV_CLOSE);
    problems.flush();

    return finished + out + pending + (indent === undefined ? '' : '\n');
  } finally {
    // Do not keep the output alive after the write
    out = '';
    finished = '';
    pending = '';
    pendingId = 0;
    insideItem = false;
    line = undefined;
  }
}
