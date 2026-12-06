import type {
  Xmltv,
  XmltvChannel,
  XmltvCreditImage,
  XmltvCredits,
  XmltvExtraAttributes,
  XmltvExtraElement,
  XmltvExtras,
  XmltvIcon,
  XmltvImage,
  XmltvPerson,
  XmltvPremiere,
  XmltvProgramme,
  XmltvRating,
  XmltvUrl,
} from './types.ts';
import { dateToXmltvUtcTimestamp } from './utils.ts';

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
};

type WithLang = XmltvPremiere;

const replacements: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

function escaper(special: RegExp) {
  return (text: string): string => {
    special.lastIndex = 0;
    let match = special.exec(text);
    // Most strings have nothing to escape
    if (match === null) {
      return text;
    }

    let out = '';
    let last = 0;

    do {
      out += text.substring(last, match.index) + replacements[match[0]];
      last = match.index + 1;
    } while ((match = special.exec(text)) !== null);

    return out + text.substring(last);
  };
}

const escapeText = /* @__PURE__ */ escaper(/[&<>]/g);
const escapeAttribute = /* @__PURE__ */ escaper(/[&<>"]/g);

// The output is built in one module variable. Appending to it is faster than
// returning a string from every function and joining them.
let out = '';
let writeExtensions = true;

// True while a channel or programme is being written
let insideItem = false;

/**
 * The writer reads fixed fields and does not look at the shape of each value, so a
 * value of the wrong type would be written as text such as "undefined". These checks
 * stop that. They only run a `typeof` or `Array.isArray` test unless they fail.
 *
 * An error inside a channel or programme is caught by `items`, which leaves that item
 * out. An error anywhere else stops the write.
 */
function invalid(name: string, expected: string, value: unknown): never {
  const field = name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase());
  const got =
    value === null
      ? 'null'
      : Array.isArray(value)
        ? 'an array'
        : value instanceof Date
          ? 'an invalid Date'
          : typeof value;

  const problem = `${field} must be ${expected}, got ${got}`;

  throw new TypeError(insideItem ? problem : `Cannot write tv: ${problem}`);
}

function text(name: string, value: string): string {
  return typeof value === 'string' ? escapeText(value) : invalid(`${name}._value`, 'a string', value);
}

function timestamp(name: string, value: Date): string {
  // An invalid Date has a time of NaN, which is not equal to itself
  if (!(value instanceof Date) || value.getTime() !== value.getTime()) {
    invalid(name, 'a valid Date', value);
  }
  return dateToXmltvUtcTimestamp(value);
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

function attribute(name: string, value: string | number | undefined): void {
  if (value === undefined) {
    return;
  }

  if (typeof value === 'string') {
    out += ' ' + name + '="' + escapeAttribute(value) + '"';
  } else if (typeof value === 'number') {
    out += ' ' + name + '="' + value + '"';
  } else {
    invalid(name, 'a string or a number', value);
  }
}

function dateAttribute(name: string, value: Date | undefined): void {
  if (value !== undefined) {
    out += ' ' + name + '="' + timestamp(name, value) + '"';
  }
}

function extraAttributes(element: XmltvExtraAttributes): void {
  const attributes = element.extraAttributes;
  if (attributes === undefined || !writeExtensions) {
    return;
  }

  for (const name in attributes) {
    out += ' ' + name + '="' + escapeAttribute(attributes[name]) + '"';
  }
}

function extraElement(element: XmltvExtraElement): void {
  out += '<' + element.name;

  const attributes = element.attributes;
  if (attributes !== undefined) {
    for (const name in attributes) {
      out += ' ' + name + '="' + escapeAttribute(attributes[name]) + '"';
    }
  }

  const children = element.children;
  if (element._value === undefined && children === undefined) {
    out += '/>';
    return;
  }

  out += '>';
  if (element._value !== undefined) {
    out += escapeText(element._value);
  }
  if (children !== undefined) {
    for (let i = 0; i < children.length; i++) {
      extraElement(children[i]);
    }
  }
  out += '</' + element.name + '>';
}

function extraElements(element: XmltvExtras): void {
  const list = element.extra;
  if (list === undefined || !writeExtensions) {
    return;
  }

  for (let i = 0; i < list.length; i++) {
    extraElement(list[i]);
  }
}

function textWithLang(tag: string, item: WithLang): void {
  out += '<' + tag;
  attribute('lang', item.lang);
  extraAttributes(item);
  out += '>' + text(tag, item._value) + '</' + tag + '>';
}

function textsWithLang(tag: string, list: WithLang[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList(tag, list);
  for (let i = 0; i < list.length; i++) {
    textWithLang(tag, list[i]);
  }
}

// <premiere> and <last-chance> are either `true` or a text with a language
function flag(tag: string, value: WithLang | boolean | undefined): void {
  if (value === undefined || value === false) {
    return;
  }

  if (value === true) {
    out += '<' + tag + '></' + tag + '>';
  } else if (typeof value === 'object' && value !== null) {
    textWithLang(tag, value);
  } else {
    invalid(tag, 'a boolean or an object', value);
  }
}

function icons(list: XmltvIcon[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList('icon', list);

  for (let i = 0; i < list.length; i++) {
    const icon = list[i];
    out += '<icon';
    attribute('src', icon.src);
    attribute('width', icon.width);
    attribute('height', icon.height);
    extraAttributes(icon);
    out += '/>';
  }
}

function urls(list: XmltvUrl[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList('url', list);

  for (let i = 0; i < list.length; i++) {
    const url = list[i];
    out += '<url';
    attribute('system', url.system);
    extraAttributes(url);
    out += '>' + text('url', url._value) + '</url>';
  }
}

function images(list: (XmltvImage | XmltvCreditImage)[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList('image', list);

  for (let i = 0; i < list.length; i++) {
    const image = list[i];
    out += '<image';
    attribute('type', image.type);
    attribute('size', image.size);
    attribute('orient', image.orient);
    attribute('system', image.system);
    extraAttributes(image);
    out += '>' + text('image', image._value) + '</image>';
  }
}

function people(tag: string, list: XmltvPerson[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList(tag, list);

  for (let i = 0; i < list.length; i++) {
    const person = list[i];
    out += '<' + tag;
    attribute('role', person.role);
    if (person.guest !== undefined) {
      out += ' guest="' + yesNo('guest', person.guest) + '"';
    }
    extraAttributes(person);
    out += '>' + text(tag, person._value);
    images(person.image);
    urls(person.url);
    extraElements(person);
    out += '</' + tag + '>';
  }
}

function credits(value: XmltvCredits): void {
  isObject('credits', value);
  out += '<credits';
  extraAttributes(value);
  out += '>';
  people('director', value.director);
  people('actor', value.actor);
  people('writer', value.writer);
  people('adapter', value.adapter);
  people('producer', value.producer);
  people('composer', value.composer);
  people('editor', value.editor);
  people('presenter', value.presenter);
  people('commentator', value.commentator);
  people('guest', value.guest);
  extraElements(value);
  out += '</credits>';
}

function yesNo(name: string, value: boolean): string {
  if (typeof value !== 'boolean') {
    invalid(name, 'a boolean', value);
  }
  return value ? 'yes' : 'no';
}

function yesOrNo(tag: string, value: boolean | undefined): void {
  if (value !== undefined) {
    out += '<' + tag + '>' + yesNo(tag, value) + '</' + tag + '>';
  }
}

function plainText(tag: string, value: string | undefined): void {
  if (value === undefined) {
    return;
  }
  if (typeof value !== 'string') {
    invalid(tag, 'a string', value);
  }
  out += '<' + tag + '>' + escapeText(value) + '</' + tag + '>';
}

function ratings(tag: string, list: XmltvRating[] | undefined): void {
  if (list === undefined) {
    return;
  }
  isList(tag, list);

  for (let i = 0; i < list.length; i++) {
    const rating = list[i];
    out += '<' + tag;
    attribute('system', rating.system);
    extraAttributes(rating);
    out += '>';
    if (typeof rating.value !== 'string') {
      invalid(`${tag}.value`, 'a string', rating.value);
    }
    out += '<value>' + escapeText(rating.value) + '</value>';
    icons(rating.icon);
    extraElements(rating);
    out += '</' + tag + '>';
  }
}

function channel(value: XmltvChannel): void {
  isObject('channel', value);
  if (typeof value.id !== 'string') {
    invalid('id', 'a string', value.id);
  }
  out += '<channel id="' + escapeAttribute(value.id) + '"';
  extraAttributes(value);
  out += '>';
  textsWithLang('display-name', value.displayName);
  icons(value.icon);
  urls(value.url);
  extraElements(value);
  out += '</channel>';
}

function programme(value: XmltvProgramme): void {
  isObject('programme', value);
  out += '<programme';
  dateAttribute('start', value.start);
  dateAttribute('stop', value.stop);
  dateAttribute('pdc-start', value.pdcStart);
  dateAttribute('vps-start', value.vpsStart);
  attribute('showview', value.showview);
  attribute('videoplus', value.videoplus);
  attribute('channel', value.channel);
  attribute('clumpidx', value.clumpidx);
  extraAttributes(value);
  out += '>';

  textsWithLang('title', value.title);
  textsWithLang('sub-title', value.subTitle);
  textsWithLang('desc', value.desc);
  if (value.credits !== undefined) {
    credits(value.credits);
  }
  if (value.date !== undefined) {
    out += '<date>' + timestamp('date', value.date) + '</date>';
  }
  textsWithLang('category', value.category);
  textsWithLang('keyword', value.keyword);
  if (value.language !== undefined) {
    textWithLang('language', value.language);
  }
  if (value.origLanguage !== undefined) {
    textWithLang('orig-language', value.origLanguage);
  }

  const length = value.length;
  if (length !== undefined) {
    isObject('length', length);
    if (typeof length.units !== 'string') {
      invalid('length.units', 'a string', length.units);
    }
    if (typeof length._value !== 'number') {
      invalid('length._value', 'a number', length._value);
    }
    out += '<length units="' + escapeAttribute(length.units) + '"';
    extraAttributes(length);
    out += '>' + length._value + '</length>';
  }

  icons(value.icon);
  urls(value.url);
  textsWithLang('country', value.country);

  const episodes = value.episodeNum;
  if (episodes !== undefined) {
    isList('episode-num', episodes);

    for (let i = 0; i < episodes.length; i++) {
      const episode = episodes[i];
      out += '<episode-num';
      // The DTD gives <episode-num> a default system
      attribute('system', episode.system ?? 'onscreen');
      extraAttributes(episode);
      out += '>' + text('episode-num', episode._value ?? '') + '</episode-num>';
    }
  }

  const video = value.video;
  if (video !== undefined) {
    isObject('video', video);
    out += '<video';
    extraAttributes(video);
    out += '>';
    yesOrNo('present', video.present);
    yesOrNo('colour', video.colour);
    plainText('aspect', video.aspect);
    plainText('quality', video.quality);
    extraElements(video);
    out += '</video>';
  }

  const audio = value.audio;
  if (audio !== undefined) {
    isObject('audio', audio);
    out += '<audio';
    extraAttributes(audio);
    out += '>';
    yesOrNo('present', audio.present);
    plainText('stereo', audio.stereo);
    extraElements(audio);
    out += '</audio>';
  }

  const previouslyShown = value.previouslyShown;
  if (previouslyShown !== undefined) {
    isObject('previously-shown', previouslyShown);
    out += '<previously-shown';
    dateAttribute('start', previouslyShown.start);
    attribute('channel', previouslyShown.channel);
    extraAttributes(previouslyShown);
    out += '/>';
  }

  flag('premiere', value.premiere);
  flag('last-chance', value.lastChance);
  if (value.new !== undefined && yesNo('new', value.new) === 'yes') {
    out += '<new/>';
  }

  const subtitles = value.subtitles;
  if (subtitles !== undefined) {
    isList('subtitles', subtitles);

    for (let i = 0; i < subtitles.length; i++) {
      const subtitle = subtitles[i];
      out += '<subtitles';
      attribute('type', subtitle.type);
      extraAttributes(subtitle);
      out += '>';
      if (subtitle.language !== undefined) {
        textWithLang('language', subtitle.language);
      }
      extraElements(subtitle);
      out += '</subtitles>';
    }
  }

  ratings('rating', value.rating);
  ratings('star-rating', value.starRating);

  const reviews = value.review;
  if (reviews !== undefined) {
    isList('review', reviews);

    for (let i = 0; i < reviews.length; i++) {
      const review = reviews[i];
      out += '<review';
      attribute('type', review.type);
      attribute('source', review.source);
      attribute('reviewer', review.reviewer);
      attribute('lang', review.lang);
      extraAttributes(review);
      out += '>' + text('review', review._value) + '</review>';
    }
  }

  images(value.image);
  extraElements(value);
  out += '</programme>';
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
 */
const SHOWN_PROBLEMS = 5;

function warn(problems: XmltvWriteProblem[]): void {
  const shown = problems.slice(0, SHOWN_PROBLEMS).map((problem) => problem.message);
  if (problems.length > SHOWN_PROBLEMS) {
    shown.push(`and ${problems.length - SHOWN_PROBLEMS} more`);
  }

  console.warn(`@iptv/xmltv left ${problems.length} invalid item(s) out of the output:\n  ${shown.join('\n  ')}`);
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
    const savedExtensions = writeExtensions;

    try {
      onInvalid(batchOfProblems);
    } finally {
      out = savedOut;
      writeExtensions = savedExtensions;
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

function items<T>(
  section: XmltvWriteProblem['section'],
  list: T[],
  writeItem: (item: T) => void,
  report: (problem: XmltvWriteProblem) => void,
): void {
  for (let index = 0; index < list.length; index++) {
    // Strings cannot change, so keeping the old one is enough to undo a partly written item
    const before = out;
    insideItem = true;

    try {
      writeItem(list[index]);
      insideItem = false;
    } catch (error) {
      insideItem = false;
      out = before;
      const reason = error instanceof Error ? error.message : String(error);
      report({ section, index, message: `Skipped ${section}[${index}]: ${reason}` });
    }
  }
}

export function write(xmltv: Xmltv, options?: WriteXmltvOptions): string {
  writeExtensions = options?.extensions ?? true;
  insideItem = false;
  isObject('xmltv', xmltv);
  const problems = reporter(options);
  out = '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE tv SYSTEM "xmltv.dtd"><tv';

  try {
    dateAttribute('date', xmltv.date);
    attribute('source-info-url', xmltv.sourceInfoUrl);
    attribute('source-info-name', xmltv.sourceInfoName);
    attribute('source-data-url', xmltv.sourceDataUrl);
    attribute('generator-info-name', xmltv.generatorInfoName);
    attribute('generator-info-url', xmltv.generatorInfoUrl);
    extraAttributes(xmltv);
    out += '>';

    const channels = xmltv.channels;
    if (channels !== undefined) {
      isList('channels', channels);
      items('channels', channels, channel, problems.add);
    }

    const programmes = xmltv.programmes;
    if (programmes !== undefined) {
      isList('programmes', programmes);
      items('programmes', programmes, programme, problems.add);
    }

    extraElements(xmltv);
    out += '</tv>';
    problems.flush();

    return out;
  } finally {
    // Do not keep the output alive after the write
    out = '';
    insideItem = false;
  }
}
