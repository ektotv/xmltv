import {
  IMAGE_ORIENTATIONS,
  IMAGE_SIZES,
  IMAGE_TYPES,
  LENGTH_UNITS,
  REVIEW_TYPES,
  SUBTITLES_TYPES,
} from './dtdValues.ts';
import { decodeXmlEntities } from './entities.ts';
import {
  AMPERSAND,
  CLOSE_BRACKET,
  DIGIT_0,
  DOUBLE_QUOTE,
  EQUALS,
  EXCLAMATION,
  GREATER_THAN,
  LESS_THAN,
  OPEN_BRACKET,
  QUESTION,
  SEMICOLON,
  SINGLE_QUOTE,
  SLASH,
  SPACE,
} from './parser/characters.ts';
import {
  convertYesOrNo,
  EPISODE_NUM,
  FLAG_WHEN_EMPTY,
  LENGTH,
  NEW,
  NUMBER,
  TEXT,
  TIMESTAMP,
} from './parser/definitions.ts';
import { copyInput, EMPTY_INPUT } from './parser/input.ts';
import {
  createFilledList,
  createLangObject,
  createList,
  createSystemObject,
  ExtraElement,
  isStringRecord,
  LangText,
  setOwnProperty,
  SystemText,
  TextOnly,
} from './parser/objects.ts';
import type { ParsedObject } from './parser/objects.ts';
import {
  getAttributeSlot,
  getAttributeTable,
  getCharCodes,
  getRule,
  getTagRules,
  getTagSlot,
  getTagTable,
  packNamePrefix,
} from './parser/rules.ts';
import type { AttributeRule, TagRule } from './parser/rules.ts';
import { readUsualTimestamp } from './parser/timestamp.ts';
import type { Xmltv, XmltvExtraElement } from './types.ts';
import { xmltvTimestampToUtcDate } from './utils.ts';

/**
 * The parser reads the XML once and builds the `Xmltv` object as it goes. It does
 * not build a tree of generic XML nodes first.
 *
 * Each element and attribute in the XMLTV DTD has a rule that says which key it is
 * stored under and how its value is converted (see `parser/rules.ts`). Names are matched
 * against the rules in place, so no string is created for a name the DTD has.
 *
 * Characters are read from a `Uint16Array` copy of the input (see `parser/input.ts`).
 * The string itself is only used to search and to cut out values.
 *
 * There are two sets of functions. The generic reader (readAttributes, parseContent,
 * parseExtra and what they call) reads anything and is driven by the rules. The usual
 * readers (readProgramme, readLangText and the others in the second half of the file)
 * read an element that is written the usual way. A usual reader stores exactly what
 * the generic reader would store, and calls the generic reader for whatever it does not
 * expect.
 *
 * Every function that moves the position is in this file, because the position is a
 * module variable and only the module that declares a variable can assign it.
 */

// The parser state is kept in module variables. Reading them is faster than passing
// them to every function, and parsing is synchronous so two parses cannot overlap.
const tagTable = /* @__PURE__ */ getTagTable();
const attributeTable = /* @__PURE__ */ getAttributeTable();

let input = '';
// The character codes of the input, followed by `<`, `"`, `'` and zeros
let codes: Uint16Array = EMPTY_INPUT;
let position = 0;
let inputLength = 0;
// Where the name most recently read by skipName, readTag or readAttribute starts
let nameStart = 0;
// Where the attribute value most recently found by findAttributeValue or findAttribute
// starts and ends
let valueStart = 0;
let valueEnd = 0;
// Set by readAttributes when the tag ended with `/>`
let selfClosed = false;
// How many elements the DTD does not have are open inside each other
let extraDepth = 0;
// The index of the first `&` at or after the last place it was searched for, or the
// length of the input when there is none. Values are read in the order they are in the
// input, so this replaces a search of every text and attribute value with one search
// for each `&` in the input.
let nextAmpersand = -1;

// Elements the DTD does not have can nest to any depth, and each level is a function call
const MAX_EXTRA_DEPTH = 256;

function fail(message: string, index: number): never {
  throw new Error(`${message} at ${describePosition(index)}`);
}

// True when the DTD allows `value` for the attribute stored under `key`
function isAllowed(rule: TagRule, key: string, value: unknown): boolean {
  const allowed = rule.allowed;
  if (allowed === null) {
    return true;
  }
  const values = allowed[key];
  return values === undefined || isOneOf(values, value);
}

function isOneOf(values: readonly (string | number)[], value: unknown): boolean {
  for (let i = 0; i < values.length; i++) {
    if (values[i] === value) {
      return true;
    }
  }
  return false;
}

// Moves the position past the `>` after the `/` of a self-closing tag of `name`. Throws
// when the input ends first, because the element is then not closed.
function skipSelfClosingEnd(name: string): void {
  if (codes[position + 1] === GREATER_THAN) {
    position += 2;
    return;
  }

  const end = input.indexOf('>', position);
  if (end === -1) {
    fail(`Unexpected end of input (expected </${name}>)`, inputLength);
  }
  position = end + 1;
}

// Throws when the input ends inside the open tag of a child of `openElement`, naming the
// element that is still open
function failAtEndOfInput(openElement: string): void {
  if (position >= inputLength) {
    fail(`Unexpected end of input (expected </${openElement}>)`, inputLength);
  }
}

// Returns "line L, column C" for an index in the input
function describePosition(index: number): string {
  let line = 1;
  let lineStart = 0;

  for (let at = input.indexOf('\n'); at !== -1 && at < index; at = input.indexOf('\n', at + 1)) {
    line++;
    lineStart = at + 1;
  }

  return `line ${line}, column ${index - lineStart + 1}`;
}

// Warns when anything other than whitespace, comments and processing instructions
// follows the root element. The parser stops at </tv>, so that content is ignored.
function warnAboutContentAfterTv(): void {
  for (;;) {
    while (position < inputLength && codes[position] <= SPACE) {
      position++;
    }

    if (position >= inputLength) {
      return;
    }

    // A comment or processing instruction is only skipped when it is closed
    let end = -1;
    let terminator = '';
    if (input.startsWith('<!--', position)) {
      terminator = '-->';
      end = input.indexOf(terminator, position + 4);
    } else if (input.startsWith('<?', position)) {
      terminator = '?>';
      end = input.indexOf(terminator, position + 2);
    }

    if (end === -1) {
      console.warn(`parseXmltv ignored the content after </tv> at ${describePosition(position)}`);
      return;
    }

    position = end + terminator.length;
  }
}

// Returns `text` without whitespace at either end. Whitespace is every character up to and
// including the space, as everywhere in the parser, so a no-break space is kept.
function trimWhitespace(text: string): string {
  let start = 0;
  let end = text.length;

  while (start < end && text.charCodeAt(start) <= SPACE) {
    start++;
  }
  while (end > start && text.charCodeAt(end - 1) <= SPACE) {
    end--;
  }

  return start === 0 && end === text.length ? text : text.substring(start, end);
}

// Returns the input from start to end, which has no whitespace at either end, with its
// entities decoded. An entity such as &#32; at either end becomes whitespace when it is
// decoded, so that is removed. Returns undefined when nothing is left.
function readTrimmedText(start: number, end: number): string | undefined {
  if (start > nextAmpersand) {
    const at = input.indexOf('&', start);
    nextAmpersand = at === -1 ? inputLength : at;
  }

  if (nextAmpersand >= end) {
    return input.substring(start, end);
  }

  const text = decodeXmlEntities(input.substring(start, end));

  // Only an entity at either end can decode to whitespace there
  if (codes[start] !== AMPERSAND && codes[end - 1] !== SEMICOLON) {
    return text;
  }

  const trimmed = trimWhitespace(text);
  return trimmed === '' ? undefined : trimmed;
}

// Returns the input from start to end with its entities decoded
function readDecodedText(start: number, end: number): string {
  const text = input.substring(start, end);

  if (start > nextAmpersand) {
    const at = input.indexOf('&', start);
    nextAmpersand = at === -1 ? inputLength : at;
  }

  return nextAmpersand < end ? decodeXmlEntities(text) : text;
}

// Returns the index after `needle`, or the end of the input when it is not found
function findIndexAfter(needle: string, from: number): number {
  const at = input.indexOf(needle, from);
  return at === -1 ? inputLength : at + needle.length;
}

// Returns the index of the first `<` at or after `from`, or the length of the input
// when there is none
function findLessThan(from: number): number {
  // Most text is short, and a loop finds a `<` that is near faster than a search does
  const loopEnd = from + 16;
  let at = from;

  while (codes[at] !== LESS_THAN) {
    if (++at === loopEnd) {
      at = input.indexOf('<', at);
      return at === -1 ? inputLength : at;
    }
  }

  return at < inputLength ? at : inputLength;
}

// True when the input at `at` holds the character codes in `expected`. The caller has
// already compared the first `from` of them.
function matchesAt(expected: number[], at: number, from: number): boolean {
  // A local is read faster in the loop than the module variable
  const inputCodes = codes;
  const length = expected.length;

  for (let i = from; i < length; i++) {
    if (inputCodes[at + i] !== expected[i]) {
      return false;
    }
  }

  return true;
}

// Moves the position past the name that starts there
function skipName(): void {
  let at = position;
  let code = codes[at];

  while (code > SPACE && code !== GREATER_THAN && code !== SLASH && code !== EQUALS) {
    code = codes[++at];
  }

  nameStart = position;
  // The characters after the end of the input do not end a name
  position = at > inputLength ? inputLength : at;
}

// True when a name cannot go on at `index`. The end of the input counts.
function isNameEnd(index: number): boolean {
  const code = codes[index];
  return index >= inputLength || code <= SPACE || code === GREATER_THAN || code === SLASH || code === EQUALS;
}

// Reads the element name at the position. Returns its rule, or undefined for a name
// the DTD does not have.
function readTag(): TagRule | undefined {
  const start = position;
  const first = codes[start];
  const second = codes[start + 1];
  const prefix = packNamePrefix(first, second);
  let rule = tagTable[getTagSlot(first, second, codes[start + 2])];

  while (rule !== undefined) {
    // openCodes is `<name`, and the prefix has the first two characters of the name
    if (rule.namePrefix === prefix && matchesAt(rule.openCodes, start - 1, 3)) {
      const end = start - 1 + rule.openCodes.length;

      if (isNameEnd(end)) {
        nameStart = start;
        position = end;
        return rule;
      }
    }

    rule = rule.nextInSlot;
  }

  skipName();
  return undefined;
}

// Reads the attribute name at the position. Returns its rule, or undefined for a name
// the DTD does not have.
function readAttribute(): AttributeRule | undefined {
  const start = position;
  const first = codes[start];
  const second = codes[start + 1];
  const prefix = packNamePrefix(first, second);
  let rule = attributeTable[getAttributeSlot(first, second)];

  while (rule !== undefined) {
    if (rule.namePrefix === prefix && matchesAt(rule.nameCodes, start, 2)) {
      const end = start + rule.nameCodes.length;

      if (isNameEnd(end)) {
        nameStart = start;
        position = end;
        return rule;
      }
    }

    rule = rule.nextInSlot;
  }

  skipName();
  return undefined;
}

// Reads `="value"` at the position. Returns null for an attribute that has no value.
// This does the same search as findAttributeValue. It is kept apart because the text
// attributes, which are most attributes, were measured 2 to 4% slower in the generic
// reader when they went through valueStart and valueEnd.
function readAttributeValue(): string | null {
  let code = codes[position];

  while (code <= SPACE) {
    code = codes[++position];
  }

  if (code !== EQUALS) {
    return null;
  }

  code = codes[++position];

  while (code <= SPACE) {
    code = codes[++position];
  }

  if (code === DOUBLE_QUOTE || code === SINGLE_QUOTE) {
    const start = position + 1;
    let end = start;

    // The quotes after the end of the input stop this loop
    while (codes[end] !== code) {
      end++;
    }

    // A value with no closing quote runs to the end of the input
    if (end > inputLength) {
      end = inputLength;
    }

    position = end + 1;
    return readDecodedText(start, end);
  }

  const start = position;

  while (code > SPACE && code !== GREATER_THAN) {
    code = codes[++position];
  }

  if (position > inputLength) {
    position = inputLength;
  }

  return readDecodedText(start, position);
}

// Finds `="value"` at the position, sets valueStart and valueEnd to where the value is
// and moves the position past it. Returns false for an attribute that has no value.
function findAttributeValue(): boolean {
  let at = position;
  let code = codes[at];

  while (code <= SPACE) {
    code = codes[++at];
  }

  if (code !== EQUALS) {
    position = at;
    return false;
  }

  code = codes[++at];

  while (code <= SPACE) {
    code = codes[++at];
  }

  if (code === DOUBLE_QUOTE || code === SINGLE_QUOTE) {
    valueStart = ++at;

    // The quotes after the end of the input stop this loop
    while (codes[at] !== code) {
      at++;
    }

    // A value with no closing quote runs to the end of the input
    valueEnd = at > inputLength ? inputLength : at;
    position = valueEnd + 1;
  } else {
    valueStart = at;

    while (code > SPACE && code !== GREATER_THAN) {
      code = codes[++at];
    }

    valueEnd = at > inputLength ? inputLength : at;
    position = valueEnd;
  }

  return true;
}

// The value most recently found by findAttributeValue or findAttribute
function readTextValue(): string {
  return readDecodedText(valueStart, valueEnd);
}

// The value most recently found as a date. Returns undefined when it is empty or is not
// a date.
function readDateValue(): Date | undefined {
  if (valueEnd - valueStart === 20) {
    const time = readUsualTimestamp(codes, valueStart);

    if (time === time) {
      return new Date(time);
    }
  }

  const date = xmltvTimestampToUtcDate(readTextValue());
  const time = date.getTime();
  return time === time ? date : undefined;
}

// The value most recently found as a number. Returns undefined when it is empty or is
// not a number.
function readNumberValue(): number | undefined {
  const length = valueEnd - valueStart;

  // Up to nine digits are read in place
  if (length > 0 && length <= 9) {
    let number = 0;
    let at = valueStart;

    for (; at < valueEnd; at++) {
      const digit = codes[at] - DIGIT_0;

      if (digit < 0 || digit > 9) {
        break;
      }

      number = number * 10 + digit;
    }

    if (at === valueEnd) {
      return number;
    }
  }

  return convertToNumber(readTextValue());
}

// Returns undefined for text that is empty or is not a number
function convertToNumber(text: string): number | undefined {
  const number = text.trim() === '' ? NaN : Number(text);
  return number === number ? number : undefined;
}

const YES_VALUE = /* @__PURE__ */ getCharCodes('yes');
const NO_VALUE = /* @__PURE__ */ getCharCodes('no');

// The value most recently found as a yes or no. Returns undefined when it is anything else.
function readYesValue(): boolean | undefined {
  const length = valueEnd - valueStart;

  if (length === 3 && matchesAt(YES_VALUE, valueStart, 0)) {
    return true;
  }

  if (length === 2 && matchesAt(NO_VALUE, valueStart, 0)) {
    return false;
  }

  return convertYesOrNo(readTextValue());
}

// Reads `="value"` at the position and converts it. Returns undefined for an attribute
// with no value, or a value that cannot be converted.
function readConvertedValue(convert: number): unknown {
  if (convert === TIMESTAMP) {
    // Nearly every timestamp is `="` then 20 characters then `"`. A timestamp in that
    // form has no quote in it, so its end does not have to be searched for.
    const time =
      codes[position] === EQUALS && codes[position + 1] === DOUBLE_QUOTE && codes[position + 22] === DOUBLE_QUOTE
        ? readUsualTimestamp(codes, position + 2)
        : NaN;

    if (time === time) {
      position += 23;
      return new Date(time);
    }
  }

  if (!findAttributeValue()) {
    return undefined;
  }

  if (convert === TIMESTAMP) {
    return readDateValue();
  }

  return convert === NUMBER ? readNumberValue() : readYesValue();
}

// Moves the position past the comment, CDATA section, doctype or processing instruction
// that starts at `tagStart`. Returns the text of a CDATA section.
function skipSpecial(tagStart: number, code: number): string | undefined {
  if (code === QUESTION) {
    position = findIndexAfter('?>', tagStart + 2);
    return undefined;
  }

  if (input.startsWith('<!--', tagStart)) {
    position = findIndexAfter('-->', tagStart + 4);
    return undefined;
  }

  if (input.startsWith('<![CDATA[', tagStart)) {
    const end = input.indexOf(']]>', tagStart + 9);
    position = end === -1 ? inputLength : end + 3;
    return input.substring(tagStart + 9, end === -1 ? inputLength : end);
  }

  position = findDoctypeEnd(tagStart + 2);
  return undefined;
}

// Returns the index after the doctype or other `<!` declaration that continues at `from`.
// A `>` inside a quoted value, or inside the internal subset in `[...]`, does not end it.
function findDoctypeEnd(from: number): number {
  let inSubset = false;
  let at = from;

  while (at < inputLength) {
    const code = codes[at];

    if (code === GREATER_THAN && !inSubset) {
      return at + 1;
    }

    if (code === DOUBLE_QUOTE || code === SINGLE_QUOTE) {
      const end = input.indexOf(code === DOUBLE_QUOTE ? '"' : "'", at + 1);
      at = end === -1 ? inputLength : end + 1;
    } else if (inSubset && code === LESS_THAN && input.startsWith('<!--', at)) {
      at = findIndexAfter('-->', at + 4);
    } else if (inSubset && code === LESS_THAN && codes[at + 1] === QUESTION) {
      at = findIndexAfter('?>', at + 2);
    } else {
      if (code === OPEN_BRACKET) {
        inSubset = true;
      } else if (code === CLOSE_BRACKET) {
        inSubset = false;
      }
      at++;
    }
  }

  return inputLength;
}

// Moves the position past the close tag of `rule` at `tagStart`, and throws when it
// closes a different element
function readCloseTag(tagStart: number, rule: TagRule): void {
  // Almost every close tag is exactly `</name>`. The caller has read the `</`.
  if (matchesAt(rule.closeCodes, tagStart, 2)) {
    position = tagStart + rule.closeCodes.length;
  } else {
    readAnyCloseTag(tagStart, rule.name);
  }
}

// Moves the position past the close tag at `tagStart` however it is written, and throws
// when it closes a different element
function readAnyCloseTag(tagStart: number, name: string): void {
  const nameEnd = tagStart + 2 + name.length;
  const end = input.indexOf('>', tagStart + 2);

  if (end === -1) {
    fail(`Unexpected end of input (expected </${name}>)`, inputLength);
  }

  if (!input.startsWith(name, tagStart + 2) || (nameEnd !== end && input.charCodeAt(nameEnd) > SPACE)) {
    fail(`Unexpected close tag </${input.substring(tagStart + 2, end).trim()}> (expected </${name}>)`, end);
  }

  position = end + 1;
}

// The names of attributes the DTD does not have that were read most recently. A file
// that has such an attribute usually has it on many elements. Storing a value under a
// string that was a key before is much faster than under a new string with the same
// characters, and no string has to be cut from the input.
const EXTRA_NAME_SLOTS = 16;
const extraNames: string[] = /* @__PURE__ */ createFilledList(EXTRA_NAME_SLOTS, '');

// Returns the attribute name that skipName or readAttribute has just read
function readExtraName(): string {
  const length = position - nameStart;
  const slot = (codes[nameStart] + length) & (EXTRA_NAME_SLOTS - 1);
  const cached = extraNames[slot];

  if (cached.length === length) {
    let same = 0;

    while (same < length && cached.charCodeAt(same) === codes[nameStart + same]) {
      same++;
    }

    if (same === length) {
      return cached;
    }
  }

  const name = input.substring(nameStart, position);
  extraNames[slot] = name;
  return name;
}

// Returns a run of text between the child elements of an unknown element as it was
// written, or undefined when it is only whitespace. Whitespace from a CDATA section is in
// `text`, and is left out too, so that the run reads the same after it is written.
function finishTextRun(text: string | undefined, before: string, after: string): string | undefined {
  return text === undefined || trimWhitespace(text) === '' ? undefined : before + text + after;
}

// Reads an element the DTD does not have. The position is on the character after its name.
function parseExtra(name: string): XmltvExtraElement {
  const extra = new ExtraElement(name);

  for (;;) {
    let code = codes[position];

    while (code <= SPACE) {
      code = codes[++position];
    }

    if (code === GREATER_THAN) {
      position++;
      break;
    }

    if (position >= inputLength) {
      fail(`Unexpected end of input (expected </${name}>)`, inputLength);
    }

    if (code === SLASH) {
      skipSelfClosingEnd(name);
      return extra;
    }

    skipName();
    const attributeName = readExtraName();

    if (extra.attributes === undefined) {
      extra.attributes = {};
    }

    setOwnProperty(extra.attributes, attributeName, readAttributeValue() ?? '');
  }

  // The text since the last child element is read the way parseContent reads it. When the
  // element has child elements, each run of text between them is kept as written.
  let text: string | undefined;
  let spaceBeforeText = '';
  let spaceAfterText = '';
  let children: (XmltvExtraElement | string)[] | undefined;

  for (;;) {
    const tagStart = findLessThan(position);

    if (tagStart === inputLength) {
      fail(`Unexpected end of input (expected </${name}>)`, inputLength);
    }

    if (tagStart > position) {
      let start = position;
      let end = tagStart;

      while (end > start && codes[end - 1] <= SPACE) {
        end--;
      }
      if (text === undefined) {
        while (start < end && codes[start] <= SPACE) {
          start++;
        }
        // All of a run that is only whitespace comes before any text that follows it
        spaceBeforeText += input.substring(position, start < end ? start : tagStart);
      }

      if (start < end) {
        text = (text === undefined ? '' : text + spaceAfterText) + readDecodedText(start, end);
        spaceAfterText = input.substring(end, tagStart);
      } else if (text !== undefined) {
        spaceAfterText += input.substring(position, tagStart);
      }
    }

    const code = codes[tagStart + 1];

    if (code === SLASH) {
      readAnyCloseTag(tagStart, name);

      if (children === undefined) {
        if (text !== undefined) {
          const value = trimWhitespace(text);
          if (value !== '') {
            extra.value = value;
          }
        }
      } else {
        const run = finishTextRun(text, spaceBeforeText, spaceAfterText);
        if (run !== undefined) {
          children.push(run);
        }
        extra.children = children;
      }

      return extra;
    }

    if (code === EXCLAMATION || code === QUESTION) {
      const cdata = skipSpecial(tagStart, code);

      // An empty CDATA section holds no text
      if (cdata !== undefined && cdata !== '') {
        text = (text === undefined ? '' : text + spaceAfterText) + cdata;
        spaceAfterText = '';
      }

      continue;
    }

    position = tagStart + 1;
    skipName();
    failAtEndOfInput(name);

    if (extraDepth === MAX_EXTRA_DEPTH) {
      fail(`Elements are nested more than ${MAX_EXTRA_DEPTH} deep`, tagStart);
    }

    extraDepth++;
    const child = parseExtra(input.substring(nameStart, position));
    extraDepth--;

    const run = finishTextRun(text, spaceBeforeText, spaceAfterText);

    if (children === undefined) {
      children =
        run === undefined
          ? createList<XmltvExtraElement | string>(child)
          : createList<XmltvExtraElement | string>(run, child);
    } else {
      if (run !== undefined) {
        children.push(run);
      }
      children.push(child);
    }

    text = undefined;
    spaceBeforeText = '';
    spaceAfterText = '';
  }
}

// Reads the attributes of an element the DTD has into `out`, up to the end of its open
// tag. The position is on the character after the name or after an attribute. Returns
// `out`, which is created when it is null and there is something to store.
function readAttributes(rule: TagRule, out: ParsedObject | null): ParsedObject | null {
  for (;;) {
    let code = codes[position];

    while (code <= SPACE) {
      code = codes[++position];
    }

    if (code === GREATER_THAN) {
      position++;
      selfClosed = false;
      return out;
    }

    if (position >= inputLength) {
      fail(`Unexpected end of input (expected </${rule.name}>)`, inputLength);
    }

    if (code === SLASH) {
      skipSelfClosingEnd(rule.name);
      selfClosed = true;
      return out;
    }

    out = storeAttribute(rule, out);
  }
}

// Reads the attribute whose name starts at the position into `out`, which is created
// when it is null and there is something to store
function storeAttribute(rule: TagRule, out: ParsedObject | null): ParsedObject | null {
  const attribute = readAttribute();

  if (attribute !== undefined && ((rule.attributes >>> attribute.id) & 1) === 1) {
    const value = attribute.convert === TEXT ? readAttributeValue() : readConvertedValue(attribute.convert);

    // An attribute with no value, one that cannot be converted, or one the DTD does not
    // allow, is left out
    if (value !== undefined && value !== null && isAllowed(rule, attribute.key, value)) {
      if (out === null) {
        out = {};
      }

      out[attribute.key] = value;
    }
  } else {
    const name = readExtraName();
    const value = readAttributeValue() ?? '';

    // An element stored as its text has nowhere to keep an attribute
    if (rule.scalar === null && rule.kind !== NEW) {
      if (out === null) {
        out = {};
      }

      const extraAttributes = out.extraAttributes;

      if (isStringRecord(extraAttributes)) {
        setOwnProperty(extraAttributes, name, value);
      } else {
        const record: Record<string, string> = {};
        setOwnProperty(record, name, value);
        out.extraAttributes = record;
      }
    }
  }

  return out;
}

// Reads an element the DTD has, however it is written. The position is on the character
// after its name, or after an attribute that is already stored in `out`.
// Returns the value to store, or undefined when there is nothing to store.
function parseElement(rule: TagRule, out: ParsedObject | null): unknown {
  out = readAttributes(rule, out);
  return selfClosed ? finishElement(rule, out, undefined) : parseContent(rule, out);
}

function parseAnyElement(rule: TagRule): unknown {
  return parseElement(rule, null);
}

// Reads a child element of any name into `out`, which is created when it is null and
// there is something to store. The position is on the first character of the child's name.
function readChildElement(rule: TagRule, out: ParsedObject | null): ParsedObject | null {
  const child = readTag();

  if (
    child !== undefined &&
    ((child.id < 32 ? rule.childrenLow >>> child.id : rule.childrenHigh >>> (child.id - 32)) & 1) === 1
  ) {
    const value = child.read(child);

    if (value === undefined) {
      return out;
    }

    if (out === null) {
      out = {};
    }

    if (child.single) {
      out[child.key] = value;
    } else {
      const list = out[child.key];

      if (Array.isArray(list)) {
        list.push(value);
      } else {
        out[child.key] = createList(value);
      }
    }
  } else {
    failAtEndOfInput(rule.name);
    const extra = parseExtra(input.substring(nameStart, position));

    if (rule.keepsExtra) {
      if (out === null) {
        out = {};
      }

      const list = out.extra;

      if (Array.isArray(list)) {
        list.push(extra);
      } else {
        out.extra = createList(extra);
      }
    }
  }

  return out;
}

// Reads the content and the close tag of an element the DTD has. The position is after
// its open tag, or after a child element that is already stored in `out`.
//
// The text of the element is joined across comments, CDATA sections and child elements,
// and the whitespace at its start and end is removed. Whitespace inside a CDATA section
// is kept. Text is dropped from an element the DTD allows no text in.
function parseContent(rule: TagRule, out: ParsedObject | null): unknown {
  // Undefined until something other than whitespace is found
  let text: string | undefined;
  // Whitespace after the text so far, which is only kept when more text follows
  let spaceAfterText = '';

  for (;;) {
    const tagStart = findLessThan(position);

    if (tagStart === inputLength) {
      fail(`Unexpected end of input (expected </${rule.name}>)`, inputLength);
    }

    if (tagStart > position && rule.holdsText) {
      let start = position;
      let end = tagStart;

      while (end > start && codes[end - 1] <= SPACE) {
        end--;
      }
      if (text === undefined) {
        while (start < end && codes[start] <= SPACE) {
          start++;
        }
      }

      if (start < end) {
        text = (text === undefined ? '' : text + spaceAfterText) + readDecodedText(start, end);
        spaceAfterText = input.substring(end, tagStart);
      } else if (text !== undefined) {
        spaceAfterText += input.substring(position, tagStart);
      }
    }

    const code = codes[tagStart + 1];

    if (code === SLASH) {
      readCloseTag(tagStart, rule);
      break;
    }

    if (code === EXCLAMATION || code === QUESTION) {
      const cdata = skipSpecial(tagStart, code);

      // An empty CDATA section holds no text
      if (cdata !== undefined && cdata !== '' && rule.holdsText) {
        text = (text === undefined ? '' : text + spaceAfterText) + cdata;
        spaceAfterText = '';
      }

      continue;
    }

    position = tagStart + 1;
    out = readChildElement(rule, out);
  }

  if (text !== undefined) {
    text = trimWhitespace(text);
    if (text === '') {
      text = undefined;
    }
  }

  return finishElement(rule, out, text);
}

// Returns the value to store for an element whose attributes and children are in `out`
function finishElement(rule: TagRule, out: ParsedObject | null, text: string | undefined): unknown {
  const kind = rule.kind;

  if (kind === NEW) {
    return true;
  }

  if (rule.scalar !== null) {
    return text === undefined ? undefined : rule.scalar(text);
  }

  if (text !== undefined) {
    if (out === null) {
      out = {};
    }

    if (kind !== LENGTH) {
      out.value = text;
    } else {
      const amount = convertToNumber(text);
      if (amount !== undefined) {
        out.value = amount;
      }
    }
  } else if (out === null) {
    if (kind === FLAG_WHEN_EMPTY) {
      return true;
    }

    out = {};
  } else if (kind === FLAG_WHEN_EMPTY) {
    // An empty <premiere> with attributes keeps them, and the empty text makes it writable
    out.value = '';
  }

  if (kind === EPISODE_NUM && out.system === undefined) {
    out.system = 'onscreen';
  }

  const requires = rule.requires;

  // An element without a key it requires, such as an empty <title>, is left out
  if (requires !== null) {
    for (let i = 0; i < requires.length; i++) {
      if (out[requires[i]] === undefined) {
        return rule === channelRule ? dropChannel(out) : undefined;
      }
    }
  }

  return out;
}

// The usual readers below read an element that is written the usual way, which is
// attributes as ` name="value"` with one space before each, text with no comment or
// CDATA section in it, and `</name>` with no whitespace. Each one stores exactly what
// parseElement would store. At the first thing it does not expect it passes the object
// it has built to parseElement, readAttributes or parseContent, which continue from the
// same position.

const tvRule = /* @__PURE__ */ getRule('tv');
const channelRule = /* @__PURE__ */ getRule('channel');
const programmeRule = /* @__PURE__ */ getRule('programme');
const displayNameRule = /* @__PURE__ */ getRule('display-name');
const titleRule = /* @__PURE__ */ getRule('title');
const subTitleRule = /* @__PURE__ */ getRule('sub-title');
const descRule = /* @__PURE__ */ getRule('desc');
const creditsRule = /* @__PURE__ */ getRule('credits');
const dateRule = /* @__PURE__ */ getRule('date');
const categoryRule = /* @__PURE__ */ getRule('category');
const keywordRule = /* @__PURE__ */ getRule('keyword');
const languageRule = /* @__PURE__ */ getRule('language');
const origLanguageRule = /* @__PURE__ */ getRule('orig-language');
const lengthRule = /* @__PURE__ */ getRule('length');
const iconRule = /* @__PURE__ */ getRule('icon');
const urlRule = /* @__PURE__ */ getRule('url');
const countryRule = /* @__PURE__ */ getRule('country');
const episodeNumRule = /* @__PURE__ */ getRule('episode-num');
const videoRule = /* @__PURE__ */ getRule('video');
const audioRule = /* @__PURE__ */ getRule('audio');
const previouslyShownRule = /* @__PURE__ */ getRule('previously-shown');
const premiereRule = /* @__PURE__ */ getRule('premiere');
const lastChanceRule = /* @__PURE__ */ getRule('last-chance');
const newRule = /* @__PURE__ */ getRule('new');
const subtitlesRule = /* @__PURE__ */ getRule('subtitles');
const ratingRule = /* @__PURE__ */ getRule('rating');
const starRatingRule = /* @__PURE__ */ getRule('star-rating');
const reviewRule = /* @__PURE__ */ getRule('review');
const imageRule = /* @__PURE__ */ getRule('image');
const presentRule = /* @__PURE__ */ getRule('present');
const colourRule = /* @__PURE__ */ getRule('colour');
const aspectRule = /* @__PURE__ */ getRule('aspect');
const qualityRule = /* @__PURE__ */ getRule('quality');
const stereoRule = /* @__PURE__ */ getRule('stereo');
const valueRule = /* @__PURE__ */ getRule('value');
const directorRule = /* @__PURE__ */ getRule('director');
const actorRule = /* @__PURE__ */ getRule('actor');
const writerRule = /* @__PURE__ */ getRule('writer');
const adapterRule = /* @__PURE__ */ getRule('adapter');
const producerRule = /* @__PURE__ */ getRule('producer');
const composerRule = /* @__PURE__ */ getRule('composer');
const editorRule = /* @__PURE__ */ getRule('editor');
const presenterRule = /* @__PURE__ */ getRule('presenter');
const commentatorRule = /* @__PURE__ */ getRule('commentator');
const guestRule = /* @__PURE__ */ getRule('guest');

// The character codes of ` name=` for the attributes the usual readers know
const CHANNEL = /* @__PURE__ */ getCharCodes(' channel=');
const GUEST = /* @__PURE__ */ getCharCodes(' guest=');
const HEIGHT = /* @__PURE__ */ getCharCodes(' height=');
const ID = /* @__PURE__ */ getCharCodes(' id=');
const LANG = /* @__PURE__ */ getCharCodes(' lang=');
const ORIENT = /* @__PURE__ */ getCharCodes(' orient=');
const REVIEWER = /* @__PURE__ */ getCharCodes(' reviewer=');
const ROLE = /* @__PURE__ */ getCharCodes(' role=');
const SIZE = /* @__PURE__ */ getCharCodes(' size=');
const SOURCE = /* @__PURE__ */ getCharCodes(' source=');
const SRC = /* @__PURE__ */ getCharCodes(' src=');
const START = /* @__PURE__ */ getCharCodes(' start=');
const STOP = /* @__PURE__ */ getCharCodes(' stop=');
const SYSTEM = /* @__PURE__ */ getCharCodes(' system=');
const TYPE = /* @__PURE__ */ getCharCodes(' type=');
const UNITS = /* @__PURE__ */ getCharCodes(' units=');
const WIDTH = /* @__PURE__ */ getCharCodes(' width=');

const YES_TEXT = /* @__PURE__ */ getCharCodes('>yes');
const NO_TEXT = /* @__PURE__ */ getCharCodes('>no');

// The first character of the name of the tag that skipToNextTag stopped on, or 0 when
// it stopped on something else
let nextTagFirstCode = 0;

// Moves the position past whitespace, to the tag that follows
function skipToNextTag(): void {
  let code = codes[position];

  while (code <= SPACE) {
    code = codes[++position];
  }

  nextTagFirstCode = code === LESS_THAN ? codes[position + 1] : 0;
}

// True when an attribute name starts at `at`
function isNameStart(at: number): boolean {
  const code = codes[at];
  return at < inputLength && code > SPACE && code !== GREATER_THAN && code !== SLASH;
}

// True when ` name="value"` or ` name='value'` is at the position, where `prefix` is
// ` name=`. Sets valueStart and valueEnd and moves the position past the attribute.
function findAttribute(prefix: number[]): boolean {
  if (!matchesAt(prefix, position, 1)) {
    return false;
  }

  const start = position + prefix.length + 1;
  const quote = codes[start - 1];

  if (quote !== DOUBLE_QUOTE && quote !== SINGLE_QUOTE) {
    return false;
  }

  let end = start;

  // The quotes after the end of the input stop this loop
  while (codes[end] !== quote) {
    end++;
  }

  if (end >= inputLength) {
    return false;
  }

  valueStart = start;
  valueEnd = end;
  position = end + 1;
  return true;
}

// Reads ` name="value"` at the position when the value is a timestamp written the usual
// way. Returns undefined and leaves the position alone when something else is there.
function readUsualDate(prefix: number[]): Date | undefined {
  const start = position + prefix.length + 1;
  const quote = codes[start - 1];

  // A value that readUsualTimestamp accepts has no quote in it, so there is no need to
  // look for the closing quote
  if (codes[start + 20] !== quote || (quote !== DOUBLE_QUOTE && quote !== SINGLE_QUOTE)) {
    return undefined;
  }

  if (!matchesAt(prefix, position, 1)) {
    return undefined;
  }

  const time = readUsualTimestamp(codes, start);

  if (time !== time) {
    return undefined;
  }

  position = start + 21;
  return new Date(time);
}

// True when the open tag of `rule` is the tag that skipToNextTag stopped on. Moves the
// position to the character after the name.
function skipOpenTag(rule: TagRule): boolean {
  if (nextTagFirstCode !== rule.firstCode || !matchesAt(rule.openCodes, position, 2)) {
    return false;
  }

  const end = position + rule.openCodes.length;
  const code = codes[end];

  if (code !== GREATER_THAN && code !== SPACE && code !== SLASH) {
    return false;
  }

  position = end;
  return true;
}

// True when the close tag of `rule` is at the position. Moves the position past it.
function skipCloseTag(rule: TagRule): boolean {
  if (nextTagFirstCode !== SLASH || !matchesAt(rule.closeCodes, position, 2)) {
    return false;
  }

  position += rule.closeCodes.length;
  return true;
}

// Reads the element of `rule` when it is next. Returns undefined when it is not, or
// when it has nothing to store.
// Returns undefined when there is no element of `rule` at the position, or when the
// element is left out because it misses a key its rule requires
function readOne(rule: TagRule): unknown {
  if (!skipOpenTag(rule)) {
    return undefined;
  }

  const value = rule.read(rule);
  skipToNextTag();
  return value;
}

// Values of the lists that readList is reading, up to pendingEnd
const pending: unknown[] = [];
let pendingEnd = 0;

// Reads the elements of `rule` that follow each other at the position. Returns undefined
// when there are none. No element that is stored in an array is ever stored as undefined.
function readList(rule: TagRule): unknown[] | undefined {
  if (!skipOpenTag(rule)) {
    return undefined;
  }

  let first = rule.read(rule);
  skipToNextTag();

  // A reader returns undefined for an element that is left out
  while (first === undefined) {
    if (!skipOpenTag(rule)) {
      return undefined;
    }
    first = rule.read(rule);
    skipToNextTag();
  }

  if (!skipOpenTag(rule)) {
    return createList(first);
  }

  const second = rule.read(rule);
  skipToNextTag();

  if (!skipOpenTag(rule)) {
    return second === undefined ? createList(first) : createList(first, second);
  }

  // Every array is made at its final size, because `push` on a short array leaves room
  // for sixteen more values. A longer list waits in `pending`, above the values of the
  // lists that are being read around this one.
  const base = pendingEnd;
  pending[pendingEnd++] = first;
  if (second !== undefined) {
    pending[pendingEnd++] = second;
  }

  do {
    const value = rule.read(rule);
    skipToNextTag();

    if (value !== undefined) {
      pending[pendingEnd++] = value;
    }
  } while (skipOpenTag(rule));

  const list = pending.slice(base, pendingEnd);
  pendingEnd = base;
  return list;
}

// Returns `list` after the values `existing` already has for the same element. That
// only happens when elements of one name do not follow each other in the input.
function appendToList(existing: unknown, list: unknown[]): unknown[] {
  if (!Array.isArray(existing)) {
    return list;
  }

  for (let i = 0; i < list.length; i++) {
    existing.push(list[i]);
  }

  return existing;
}

const NOT_ONLY_TEXT = /* @__PURE__ */ Symbol('not only text');

// Reads `>text</name>` at the position and returns the text, or undefined when it is
// empty. Returns NOT_ONLY_TEXT and leaves the position alone when something else is there.
function readOnlyText(rule: TagRule): string | undefined | typeof NOT_ONLY_TEXT {
  if (codes[position] !== GREATER_THAN) {
    return NOT_ONLY_TEXT;
  }

  let start = position + 1;
  let end = start;
  // Short text is found faster by this loop than by indexOf. The `<` after the end of
  // the input stops it.
  const loopEnd = start + 16;

  while (codes[end] !== LESS_THAN && end < loopEnd) {
    end++;
  }

  if (codes[end] !== LESS_THAN) {
    end = input.indexOf('<', end);

    if (end === -1) {
      return NOT_ONLY_TEXT;
    }
  }

  if (!matchesAt(rule.closeCodes, end, 1)) {
    return NOT_ONLY_TEXT;
  }

  position = end + rule.closeCodes.length;

  while (start < end && codes[start] <= SPACE) {
    start++;
  }

  while (end > start && codes[end - 1] <= SPACE) {
    end--;
  }

  return end > start ? readTrimmedText(start, end) : undefined;
}

// Reads the rest of an open tag after the attributes the usual reader knows. Returns
// false when the tag ended with `/>`, so the element has no content.
function finishOpenTag(rule: TagRule, out: ParsedObject): boolean {
  if (codes[position] === GREATER_THAN) {
    position++;
  } else {
    readAttributes(rule, out);

    if (selfClosed) {
      return false;
    }
  }

  skipToNextTag();
  return true;
}

// Reads one child element or comment that a usual reader did not read, and stores it
// in `out` the way parseContent does. Returns false when text, a CDATA section or
// a close tag is at the position. Those are left to parseContent.
function readOtherChild(rule: TagRule, out: ParsedObject): boolean {
  if (nextTagFirstCode === 0 || nextTagFirstCode === SLASH || position >= inputLength) {
    return false;
  }

  if (nextTagFirstCode === EXCLAMATION || nextTagFirstCode === QUESTION) {
    if (input.startsWith('<![CDATA[', position)) {
      return false;
    }

    skipSpecial(position, nextTagFirstCode);
  } else {
    position++;
    readChildElement(rule, out);
  }

  skipToNextTag();
  return true;
}

// <title>, <desc> and the other elements that hold text and may have a `lang`
function readLangText(rule: TagRule): unknown {
  let lang: string | undefined;

  if (codes[position] === SPACE && findAttribute(LANG)) {
    lang = readTextValue();
  }

  const text = readOnlyText(rule);

  if (text === NOT_ONLY_TEXT) {
    return parseElement(rule, lang === undefined ? null : createLangObject(lang));
  }

  if (text === undefined) {
    return undefined;
  }

  return lang === undefined ? new TextOnly(text) : new LangText(lang, text);
}

// <value>, <aspect> and the other elements that are stored as their converted text
function readScalar(rule: TagRule): unknown {
  const text = readOnlyText(rule);

  if (text === NOT_ONLY_TEXT || rule.scalar === null) {
    return parseElement(rule, null);
  }

  return text === undefined ? undefined : rule.scalar(text);
}

function readDate(rule: TagRule): unknown {
  // `>`, a timestamp of 20 characters, then the close tag
  if (codes[position] === GREATER_THAN && matchesAt(rule.closeCodes, position + 21, 0)) {
    const time = readUsualTimestamp(codes, position + 1);

    if (time === time) {
      position += 21 + rule.closeCodes.length;
      return new Date(time);
    }
  }

  return readScalar(rule);
}

// True when `word` and then the close tag of `rule` are at the position. Moves the
// position past them.
function skipWord(rule: TagRule, word: number[]): boolean {
  if (!matchesAt(word, position, 0) || !matchesAt(rule.closeCodes, position + word.length, 0)) {
    return false;
  }

  position += word.length + rule.closeCodes.length;
  return true;
}

// <present> and <colour>
function readYesOrNo(rule: TagRule): unknown {
  if (skipWord(rule, YES_TEXT)) {
    return true;
  }

  if (skipWord(rule, NO_TEXT)) {
    return false;
  }

  return readScalar(rule);
}

// <url> and <episode-num>
function readSystemText(rule: TagRule): unknown {
  let system: string | undefined;

  if (codes[position] === SPACE && findAttribute(SYSTEM)) {
    system = readTextValue();
  }

  const text = readOnlyText(rule);

  if (text === NOT_ONLY_TEXT) {
    return parseElement(rule, system === undefined ? {} : createSystemObject(system));
  }

  // A <url> needs text, and an <episode-num> does not
  if (text === undefined && rule.requires !== null) {
    return undefined;
  }

  if (system === undefined) {
    const out: ParsedObject = text === undefined ? {} : new TextOnly(text);

    // The default system comes after the text, as it does in finishElement
    if (rule.kind === EPISODE_NUM) {
      out.system = 'onscreen';
    }

    return out;
  }

  return text === undefined ? createSystemObject(system) : new SystemText(system, text);
}

function readLength(rule: TagRule): unknown {
  const out: ParsedObject = {};

  if (codes[position] === SPACE && findAttribute(UNITS)) {
    const units = readTextValue();
    if (isOneOf(LENGTH_UNITS, units)) {
      out.units = units;
    }
  }

  const text = readOnlyText(rule);

  if (text === NOT_ONLY_TEXT) {
    return parseElement(rule, out);
  }

  const amount = text === undefined ? undefined : convertToNumber(text);
  if (amount === undefined || out.units === undefined) {
    return undefined;
  }

  out.value = amount;
  return out;
}

function readIcon(rule: TagRule): unknown {
  const out: ParsedObject = {};

  while (codes[position] === SPACE) {
    if (findAttribute(SRC)) {
      out.src = readTextValue();
    } else if (findAttribute(WIDTH)) {
      const width = readNumberValue();
      if (width !== undefined) {
        out.width = width;
      }
    } else if (findAttribute(HEIGHT)) {
      const height = readNumberValue();
      if (height !== undefined) {
        out.height = height;
      }
    } else {
      break;
    }
  }

  // `/>`, with or without a space before it
  const slash = codes[position] === SPACE ? position + 1 : position;

  if (codes[slash] === SLASH && codes[slash + 1] === GREATER_THAN) {
    position = slash + 2;
    return out.src === undefined ? undefined : out;
  }

  return parseElement(rule, out);
}

function readImage(rule: TagRule): unknown {
  const out: ParsedObject = {};

  while (codes[position] === SPACE) {
    if (findAttribute(TYPE)) {
      const type = readTextValue();
      if (isOneOf(IMAGE_TYPES, type)) {
        out.type = type;
      }
    } else if (findAttribute(SIZE)) {
      const size = readNumberValue();
      if (size !== undefined && isOneOf(IMAGE_SIZES, size)) {
        out.size = size;
      }
    } else if (findAttribute(ORIENT)) {
      const orient = readTextValue();
      if (isOneOf(IMAGE_ORIENTATIONS, orient)) {
        out.orient = orient;
      }
    } else if (findAttribute(SYSTEM)) {
      out.system = readTextValue();
    } else {
      break;
    }
  }

  const text = readOnlyText(rule);

  if (text === NOT_ONLY_TEXT) {
    return parseElement(rule, out);
  }

  if (text === undefined) {
    return undefined;
  }

  out.value = text;
  return out;
}

function readReview(rule: TagRule): unknown {
  const out: ParsedObject = {};

  while (codes[position] === SPACE) {
    if (findAttribute(TYPE)) {
      const type = readTextValue();
      if (isOneOf(REVIEW_TYPES, type)) {
        out.type = type;
      }
    } else if (findAttribute(SOURCE)) {
      out.source = readTextValue();
    } else if (findAttribute(REVIEWER)) {
      out.reviewer = readTextValue();
    } else if (findAttribute(LANG)) {
      out.lang = readTextValue();
    } else {
      break;
    }
  }

  const text = readOnlyText(rule);

  if (text === NOT_ONLY_TEXT) {
    return parseElement(rule, out);
  }

  if (text === undefined || out.type === undefined) {
    return undefined;
  }

  out.value = text;
  return out;
}

// <director>, <actor> and the other elements inside <credits>
function readPerson(rule: TagRule): unknown {
  // Most people have no attributes
  if (codes[position] === GREATER_THAN) {
    const text = readOnlyText(rule);

    if (text === NOT_ONLY_TEXT) {
      return parseElement(rule, {});
    }

    return text === undefined ? undefined : new TextOnly(text);
  }

  const out: ParsedObject = {};

  // Only actors have role and guest. The attributes of other people are read by
  // parseElement below, which keeps them in extraAttributes.
  while (rule === actorRule && codes[position] === SPACE) {
    if (findAttribute(ROLE)) {
      out.role = readTextValue();
    } else if (findAttribute(GUEST)) {
      const guest = readYesValue();
      if (guest !== undefined) {
        out.guest = guest;
      }
    } else {
      break;
    }
  }

  const text = readOnlyText(rule);

  if (text === NOT_ONLY_TEXT) {
    return parseElement(rule, out);
  }

  if (text === undefined) {
    return undefined;
  }

  out.value = text;
  return out;
}

// The readers of elements that hold other elements all work the same way. They try
// the children in the order the DTD gives, which is the order almost every file uses,
// and look at the first character of the next tag name before they try a child. When
// nothing was read in a whole turn, readOtherChild reads one child with the generic
// reader, so a child that is out of order or not in the DTD costs one more turn and
// nothing else.

function readCredits(rule: TagRule): unknown {
  const out: ParsedObject = {};

  if (!finishOpenTag(rule, out)) {
    return out;
  }

  for (;;) {
    const turnStart = position;
    let list: unknown[] | undefined;

    if (nextTagFirstCode === directorRule.firstCode && (list = readList(directorRule)) !== undefined) {
      out.director = appendToList(out.director, list);
    }
    if (nextTagFirstCode === actorRule.firstCode && (list = readList(actorRule)) !== undefined) {
      out.actor = appendToList(out.actor, list);
    }
    if (nextTagFirstCode === writerRule.firstCode && (list = readList(writerRule)) !== undefined) {
      out.writer = appendToList(out.writer, list);
    }
    if (nextTagFirstCode === adapterRule.firstCode && (list = readList(adapterRule)) !== undefined) {
      out.adapter = appendToList(out.adapter, list);
    }
    if (nextTagFirstCode === producerRule.firstCode && (list = readList(producerRule)) !== undefined) {
      out.producer = appendToList(out.producer, list);
    }
    if (nextTagFirstCode === composerRule.firstCode && (list = readList(composerRule)) !== undefined) {
      out.composer = appendToList(out.composer, list);
    }
    if (nextTagFirstCode === editorRule.firstCode && (list = readList(editorRule)) !== undefined) {
      out.editor = appendToList(out.editor, list);
    }
    if (nextTagFirstCode === presenterRule.firstCode && (list = readList(presenterRule)) !== undefined) {
      out.presenter = appendToList(out.presenter, list);
    }
    if (nextTagFirstCode === commentatorRule.firstCode && (list = readList(commentatorRule)) !== undefined) {
      out.commentator = appendToList(out.commentator, list);
    }
    if (nextTagFirstCode === guestRule.firstCode && (list = readList(guestRule)) !== undefined) {
      out.guest = appendToList(out.guest, list);
    }

    if (skipCloseTag(rule)) {
      return out;
    }

    if (position === turnStart && !readOtherChild(rule, out)) {
      return parseContent(rule, out);
    }
  }
}

function readVideo(rule: TagRule): unknown {
  const out: ParsedObject = {};

  if (!finishOpenTag(rule, out)) {
    return out;
  }

  for (;;) {
    const turnStart = position;
    let child: unknown;

    if (nextTagFirstCode === presentRule.firstCode && (child = readOne(presentRule)) !== undefined) {
      out.present = child;
    }
    if (nextTagFirstCode === colourRule.firstCode && (child = readOne(colourRule)) !== undefined) {
      out.colour = child;
    }
    if (nextTagFirstCode === aspectRule.firstCode && (child = readOne(aspectRule)) !== undefined) {
      out.aspect = child;
    }
    if (nextTagFirstCode === qualityRule.firstCode && (child = readOne(qualityRule)) !== undefined) {
      out.quality = child;
    }

    if (skipCloseTag(rule)) {
      return out;
    }

    if (position === turnStart && !readOtherChild(rule, out)) {
      return parseContent(rule, out);
    }
  }
}

function readAudio(rule: TagRule): unknown {
  const out: ParsedObject = {};

  if (!finishOpenTag(rule, out)) {
    return out;
  }

  for (;;) {
    const turnStart = position;
    let child: unknown;

    if (nextTagFirstCode === presentRule.firstCode && (child = readOne(presentRule)) !== undefined) {
      out.present = child;
    }
    if (nextTagFirstCode === stereoRule.firstCode && (child = readOne(stereoRule)) !== undefined) {
      out.stereo = child;
    }

    if (skipCloseTag(rule)) {
      return out;
    }

    if (position === turnStart && !readOtherChild(rule, out)) {
      return parseContent(rule, out);
    }
  }
}

function readSubtitles(rule: TagRule): unknown {
  const out: ParsedObject = {};

  if (codes[position] === SPACE && findAttribute(TYPE)) {
    const type = readTextValue();
    if (isOneOf(SUBTITLES_TYPES, type)) {
      out.type = type;
    }
  }

  if (!finishOpenTag(rule, out)) {
    return out;
  }

  for (;;) {
    const turnStart = position;
    let child: unknown;

    if (nextTagFirstCode === languageRule.firstCode && (child = readOne(languageRule)) !== undefined) {
      out.language = child;
    }

    if (skipCloseTag(rule)) {
      return out;
    }

    if (position === turnStart && !readOtherChild(rule, out)) {
      return parseContent(rule, out);
    }
  }
}

// <rating> and <star-rating>
function readRating(rule: TagRule): unknown {
  const out: ParsedObject = {};

  if (codes[position] === SPACE && findAttribute(SYSTEM)) {
    out.system = readTextValue();
  }

  // A rating needs a <value>
  if (!finishOpenTag(rule, out)) {
    return undefined;
  }

  for (;;) {
    const turnStart = position;
    let child: unknown;
    let list: unknown[] | undefined;

    if (nextTagFirstCode === valueRule.firstCode && (child = readOne(valueRule)) !== undefined) {
      out.value = child;
    }
    if (nextTagFirstCode === iconRule.firstCode && (list = readList(iconRule)) !== undefined) {
      out.icon = appendToList(out.icon, list);
    }

    if (skipCloseTag(rule)) {
      return out.value === undefined ? undefined : out;
    }

    if (position === turnStart && !readOtherChild(rule, out)) {
      return parseContent(rule, out);
    }
  }
}

// The ids of the channels that were left out, so that their programmes are left out too
const droppedChannelIds = /* @__PURE__ */ new Set<string>();

// Notes the id of a channel that is left out, and returns undefined for it
function dropChannel(channel: ParsedObject): undefined {
  const id = channel.id;
  if (typeof id === 'string') {
    droppedChannelIds.add(id);
  }
  return undefined;
}

// Leaves out the programmes for a channel that was left out, unless another channel with
// the same id was kept. The writer does the same with a channel it cannot write.
function leaveOutProgrammesOfDroppedChannels(xmltv: Xmltv): void {
  const programmes = xmltv.programmes;
  if (programmes === undefined) {
    return;
  }

  const keptIds = new Set<string>();
  for (const channel of xmltv.channels ?? []) {
    keptIds.add(channel.id);
  }

  const kept = programmes.filter(
    (programme) => !droppedChannelIds.has(programme.channel) || keptIds.has(programme.channel),
  );

  if (kept.length === 0) {
    delete xmltv.programmes;
  } else if (kept.length !== programmes.length) {
    xmltv.programmes = kept;
  }
}

function readChannel(rule: TagRule): unknown {
  const out: ParsedObject = {};

  if (codes[position] === SPACE && findAttribute(ID)) {
    out.id = readTextValue();
  }

  if (!finishOpenTag(rule, out)) {
    return dropChannel(out);
  }

  for (;;) {
    const turnStart = position;
    let list: unknown[] | undefined;

    if (nextTagFirstCode === displayNameRule.firstCode && (list = readList(displayNameRule)) !== undefined) {
      out.displayName = appendToList(out.displayName, list);
    }
    if (nextTagFirstCode === iconRule.firstCode && (list = readList(iconRule)) !== undefined) {
      out.icon = appendToList(out.icon, list);
    }
    if (nextTagFirstCode === urlRule.firstCode && (list = readList(urlRule)) !== undefined) {
      out.url = appendToList(out.url, list);
    }

    if (skipCloseTag(rule)) {
      return out.id === undefined || out.displayName === undefined ? dropChannel(out) : out;
    }

    if (position === turnStart && !readOtherChild(rule, out)) {
      return parseContent(rule, out);
    }
  }
}

function readProgramme(rule: TagRule): unknown {
  const out: ParsedObject = {};

  while (codes[position] === SPACE) {
    let date: Date | undefined;

    if ((date = readUsualDate(START)) !== undefined) {
      out.start = date;
    } else if ((date = readUsualDate(STOP)) !== undefined) {
      out.stop = date;
    } else if (findAttribute(CHANNEL)) {
      out.channel = readTextValue();
    } else if (findAttribute(START)) {
      const start = readDateValue();
      if (start !== undefined) {
        out.start = start;
      }
    } else if (findAttribute(STOP)) {
      const stop = readDateValue();
      if (stop !== undefined) {
        out.stop = stop;
      }
    } else if (isNameStart(position + 1)) {
      // Any other attribute is read by the generic reader, and the ones after it by
      // this loop again
      position++;
      storeAttribute(rule, out);
    } else {
      break;
    }
  }

  if (!finishOpenTag(rule, out)) {
    return undefined;
  }

  for (;;) {
    const turnStart = position;
    let list: unknown[] | undefined;
    let child: unknown;

    if (nextTagFirstCode === titleRule.firstCode && (list = readList(titleRule)) !== undefined) {
      out.title = appendToList(out.title, list);
    }
    if (nextTagFirstCode === subTitleRule.firstCode && (list = readList(subTitleRule)) !== undefined) {
      out.subTitle = appendToList(out.subTitle, list);
    }
    if (nextTagFirstCode === descRule.firstCode && (list = readList(descRule)) !== undefined) {
      out.desc = appendToList(out.desc, list);
    }
    if (nextTagFirstCode === creditsRule.firstCode && (child = readOne(creditsRule)) !== undefined) {
      out.credits = child;
    }
    if (nextTagFirstCode === dateRule.firstCode && (child = readOne(dateRule)) !== undefined) {
      out.date = child;
    }
    if (nextTagFirstCode === categoryRule.firstCode && (list = readList(categoryRule)) !== undefined) {
      out.category = appendToList(out.category, list);
    }
    if (nextTagFirstCode === keywordRule.firstCode && (list = readList(keywordRule)) !== undefined) {
      out.keyword = appendToList(out.keyword, list);
    }
    if (nextTagFirstCode === languageRule.firstCode && (child = readOne(languageRule)) !== undefined) {
      out.language = child;
    }
    if (nextTagFirstCode === origLanguageRule.firstCode && (child = readOne(origLanguageRule)) !== undefined) {
      out.origLanguage = child;
    }
    if (nextTagFirstCode === lengthRule.firstCode && (child = readOne(lengthRule)) !== undefined) {
      out.length = child;
    }
    if (nextTagFirstCode === iconRule.firstCode && (list = readList(iconRule)) !== undefined) {
      out.icon = appendToList(out.icon, list);
    }
    if (nextTagFirstCode === urlRule.firstCode && (list = readList(urlRule)) !== undefined) {
      out.url = appendToList(out.url, list);
    }
    if (nextTagFirstCode === countryRule.firstCode && (list = readList(countryRule)) !== undefined) {
      out.country = appendToList(out.country, list);
    }
    if (nextTagFirstCode === episodeNumRule.firstCode && (list = readList(episodeNumRule)) !== undefined) {
      out.episodeNum = appendToList(out.episodeNum, list);
    }
    if (nextTagFirstCode === videoRule.firstCode && (child = readOne(videoRule)) !== undefined) {
      out.video = child;
    }
    if (nextTagFirstCode === audioRule.firstCode && (child = readOne(audioRule)) !== undefined) {
      out.audio = child;
    }
    if (nextTagFirstCode === previouslyShownRule.firstCode && (child = readOne(previouslyShownRule)) !== undefined) {
      out.previouslyShown = child;
    }
    if (nextTagFirstCode === premiereRule.firstCode && (child = readOne(premiereRule)) !== undefined) {
      out.premiere = child;
    }
    if (nextTagFirstCode === lastChanceRule.firstCode && (child = readOne(lastChanceRule)) !== undefined) {
      out.lastChance = child;
    }
    if (nextTagFirstCode === newRule.firstCode && (child = readOne(newRule)) !== undefined) {
      out.new = child;
    }
    if (nextTagFirstCode === subtitlesRule.firstCode && (list = readList(subtitlesRule)) !== undefined) {
      out.subtitles = appendToList(out.subtitles, list);
    }
    if (nextTagFirstCode === ratingRule.firstCode && (list = readList(ratingRule)) !== undefined) {
      out.rating = appendToList(out.rating, list);
    }
    if (nextTagFirstCode === starRatingRule.firstCode && (list = readList(starRatingRule)) !== undefined) {
      out.starRating = appendToList(out.starRating, list);
    }
    if (nextTagFirstCode === reviewRule.firstCode && (list = readList(reviewRule)) !== undefined) {
      out.review = appendToList(out.review, list);
    }
    if (nextTagFirstCode === imageRule.firstCode && (list = readList(imageRule)) !== undefined) {
      out.image = appendToList(out.image, list);
    }

    if (skipCloseTag(rule)) {
      return out.start === undefined || out.channel === undefined || out.title === undefined ? undefined : out;
    }

    if (position === turnStart && !readOtherChild(rule, out)) {
      return parseContent(rule, out);
    }
  }
}

function readTv(rule: TagRule): unknown {
  const out: ParsedObject = {};
  readAttributes(rule, out);

  if (selfClosed) {
    return out;
  }

  skipToNextTag();

  for (;;) {
    const turnStart = position;
    let list: unknown[] | undefined;

    if (nextTagFirstCode === channelRule.firstCode && (list = readList(channelRule)) !== undefined) {
      out.channels = appendToList(out.channels, list);
    }
    if (nextTagFirstCode === programmeRule.firstCode && (list = readList(programmeRule)) !== undefined) {
      out.programmes = appendToList(out.programmes, list);
    }

    if (skipCloseTag(rule)) {
      return out;
    }

    if (position === turnStart && !readOtherChild(rule, out)) {
      return parseContent(rule, out);
    }
  }
}

let readersAttached = false;

// Gives every rule its reader. This runs at the first parse and not when the module
// loads, so a bundler can leave the parser out of an application that only writes.
function attachReaders(): void {
  // An element with no usual reader of its own is read by the generic reader
  for (const rule of getTagRules()) {
    rule.read = parseAnyElement;
  }

  for (const rule of [
    displayNameRule,
    titleRule,
    subTitleRule,
    descRule,
    categoryRule,
    keywordRule,
    countryRule,
    languageRule,
    origLanguageRule,
  ]) {
    rule.read = readLangText;
  }

  for (const rule of [aspectRule, qualityRule, stereoRule, valueRule]) {
    rule.read = readScalar;
  }

  for (const rule of [
    directorRule,
    actorRule,
    writerRule,
    adapterRule,
    producerRule,
    composerRule,
    editorRule,
    presenterRule,
    commentatorRule,
    guestRule,
  ]) {
    rule.read = readPerson;
  }

  dateRule.read = readDate;
  presentRule.read = readYesOrNo;
  colourRule.read = readYesOrNo;
  urlRule.read = readSystemText;
  episodeNumRule.read = readSystemText;
  lengthRule.read = readLength;
  iconRule.read = readIcon;
  imageRule.read = readImage;
  reviewRule.read = readReview;
  creditsRule.read = readCredits;
  videoRule.read = readVideo;
  audioRule.read = readAudio;
  subtitlesRule.read = readSubtitles;
  ratingRule.read = readRating;
  starRatingRule.read = readRating;
  channelRule.read = readChannel;
  programmeRule.read = readProgramme;
  tvRule.read = readTv;

  readersAttached = true;
}

/**
 * Parses an XMLTV string into an `Xmltv` object
 *
 * @param xml The XMLTV file content
 * @throws If a tag is closed by the wrong close tag, or the input ends inside an element
 */
export function parse(xml: string): Xmltv {
  if (!readersAttached) {
    attachReaders();
  }

  input = xml;
  codes = copyInput(xml);
  position = 0;
  inputLength = xml.length;
  extraDepth = 0;
  pendingEnd = 0;
  nextAmpersand = -1;
  droppedChannelIds.clear();

  try {
    for (;;) {
      const tagStart = input.indexOf('<', position);

      if (tagStart === -1) {
        return {};
      }

      const code = codes[tagStart + 1];

      if (code === EXCLAMATION || code === QUESTION) {
        skipSpecial(tagStart, code);
      } else if (code === SLASH) {
        position = findIndexAfter('>', tagStart + 2);
      } else {
        position = tagStart + 1;
        skipName();

        if (position - nameStart === 2 && input.startsWith('tv', nameStart)) {
          // The rules build the object in the shape of the `Xmltv` type, which TypeScript cannot check
          const xmltv = tvRule.read(tvRule) as Xmltv;
          warnAboutContentAfterTv();
          if (droppedChannelIds.size !== 0) {
            leaveOutProgrammesOfDroppedChannels(xmltv);
          }
          return xmltv;
        }

        if (position >= inputLength) {
          fail('Unexpected end of input', inputLength);
        }

        parseExtra(input.substring(nameStart, position));
      }
    }
  } finally {
    // Do not keep the input or anything read from it alive after the parse
    input = '';
    codes = EMPTY_INPUT;
    pending.length = 0;
    extraNames.fill('');
    droppedChannelIds.clear();
  }
}
