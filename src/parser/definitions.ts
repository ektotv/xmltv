import {
  IMAGE_ORIENTATIONS,
  IMAGE_SIZES,
  IMAGE_TYPES,
  LENGTH_UNITS,
  REVIEW_TYPES,
  SUBTITLES_TYPES,
} from '../dtdValues.ts';
import { xmltvTimestampToUtcDate } from '../utils.ts';

/**
 * The elements and attributes of the XMLTV DTD, and how each one is stored.
 * `rules.ts` turns this table into the rules the parser reads.
 */

export type ConvertText = (text: string) => unknown;

// What is special about how an element is stored
export const NORMAL = 0;
// <new/> is stored as `true`
export const NEW = 1;
// <premiere/> and <last-chance/> are stored as `true` when they are empty
export const FLAG_WHEN_EMPTY = 2;
// The text of <length> is stored as a number
export const LENGTH = 3;
// The DTD gives <episode-num> a default system
export const EPISODE_NUM = 4;

// The ways an attribute value is converted
export const TEXT = 0;
export const TIMESTAMP = 1;
export const NUMBER = 2;
// Stored as `true` for "yes" and `false` for "no"
export const YES = 3;

// Returns undefined for text that is not a date, so it is left out
function convertToDate(text: string): Date | undefined {
  const date = xmltvTimestampToUtcDate(text);
  const time = date.getTime();
  return time === time ? date : undefined;
}

// Reads yes and no in any case and with whitespace around them. Anything else is
// undefined, so it is left out.
export function convertYesOrNo(text: string): boolean | undefined {
  const word = text.trim().toLowerCase();
  return word === 'yes' ? true : word === 'no' ? false : undefined;
}
const keepText: ConvertText = (text) => text;

export type Definition = {
  children?: string[];
  attributes?: string[];
  // The key the element is stored under, when it is not the name in camel case
  key?: string;
  // Stored as one value. Every other element is stored as an array.
  single?: boolean;
  // Set for an element that only holds text, which is stored as the converted text
  scalar?: ConvertText;
  kind?: number;
  // Unknown child elements are kept in `extra`
  keepsExtra?: boolean;
  // Whether the DTD allows text in the element. Other text in it is dropped. By default
  // an element holds text when it has no child elements.
  holdsText?: boolean;
  // The keys an element must have to be kept. An element without one of them, such as an
  // empty <title>, is left out, because the writer cannot write it.
  requires?: string[];
  // The values the DTD allows for some attributes, by key. Another value is left out.
  allowed?: Record<string, readonly (string | number)[]>;
};

export const people = [
  'director',
  'actor',
  'writer',
  'adapter',
  'producer',
  'composer',
  'editor',
  'presenter',
  'commentator',
  'guest',
];

const textWithLang: Definition = { attributes: ['lang'], requires: ['value'] };
const person: Definition = { children: ['image', 'url'], keepsExtra: true, holdsText: true, requires: ['value'] };
// The DTD has role and guest only on actor
const actor: Definition = { ...person, attributes: ['role', 'guest'] };
const rating: Definition = {
  children: ['value', 'icon'],
  attributes: ['system'],
  keepsExtra: true,
  requires: ['value'],
};

export const definitions: Record<string, Definition> = {
  'tv': {
    children: ['channel', 'programme'],
    attributes: [
      'date',
      'source-info-url',
      'source-info-name',
      'source-data-url',
      'generator-info-name',
      'generator-info-url',
    ],
    keepsExtra: true,
  },
  // A channel or programme without something the DTD requires is left out
  'channel': {
    key: 'channels',
    children: ['display-name', 'icon', 'url'],
    attributes: ['id'],
    keepsExtra: true,
    requires: ['id', 'displayName'],
  },
  'programme': {
    key: 'programmes',
    children: [
      'title',
      'sub-title',
      'desc',
      'credits',
      'date',
      'category',
      'keyword',
      'language',
      'orig-language',
      'length',
      'icon',
      'url',
      'country',
      'episode-num',
      'video',
      'audio',
      'previously-shown',
      'premiere',
      'last-chance',
      'new',
      'subtitles',
      'rating',
      'star-rating',
      'review',
      'image',
    ],
    attributes: ['start', 'stop', 'pdc-start', 'vps-start', 'showview', 'videoplus', 'channel', 'clumpidx'],
    keepsExtra: true,
    requires: ['start', 'channel', 'title'],
  },
  'display-name': textWithLang,
  'title': textWithLang,
  'sub-title': textWithLang,
  'desc': textWithLang,
  'category': textWithLang,
  'keyword': textWithLang,
  'country': textWithLang,
  'language': { attributes: ['lang'], single: true, requires: ['value'] },
  'orig-language': { attributes: ['lang'], single: true, requires: ['value'] },
  'premiere': { attributes: ['lang'], single: true, kind: FLAG_WHEN_EMPTY },
  'last-chance': { attributes: ['lang'], single: true, kind: FLAG_WHEN_EMPTY },
  'credits': { children: people, single: true, keepsExtra: true },
  'director': person,
  'actor': actor,
  'writer': person,
  'adapter': person,
  'producer': person,
  'composer': person,
  'editor': person,
  'presenter': person,
  'commentator': person,
  'guest': person,
  'date': { single: true, scalar: convertToDate },
  'length': {
    attributes: ['units'],
    single: true,
    kind: LENGTH,
    requires: ['value', 'units'],
    allowed: { units: LENGTH_UNITS },
  },
  'icon': { attributes: ['src', 'width', 'height'], holdsText: false, requires: ['src'] },
  'url': { attributes: ['system'], requires: ['value'] },
  'episode-num': { attributes: ['system'], kind: EPISODE_NUM },
  'video': { children: ['present', 'colour', 'aspect', 'quality'], single: true, keepsExtra: true },
  'audio': { children: ['present', 'stereo'], single: true, keepsExtra: true },
  'present': { single: true, scalar: convertYesOrNo },
  'colour': { single: true, scalar: convertYesOrNo },
  'aspect': { single: true, scalar: keepText },
  'quality': { single: true, scalar: keepText },
  'stereo': { single: true, scalar: keepText },
  'previously-shown': { attributes: ['start', 'channel'], single: true, holdsText: false },
  'new': { single: true, kind: NEW },
  'subtitles': { children: ['language'], attributes: ['type'], keepsExtra: true, allowed: { type: SUBTITLES_TYPES } },
  'rating': rating,
  'star-rating': rating,
  'value': { single: true, scalar: keepText },
  'review': {
    attributes: ['type', 'source', 'reviewer', 'lang'],
    requires: ['value', 'type'],
    allowed: { type: REVIEW_TYPES },
  },
  'image': {
    attributes: ['type', 'size', 'orient', 'system'],
    requires: ['value'],
    allowed: { type: IMAGE_TYPES, size: IMAGE_SIZES, orient: IMAGE_ORIENTATIONS },
  },
};

// How the value of an attribute is converted. Every other attribute is stored as text.
export const attributeConverters: Record<string, number> = {
  'start': TIMESTAMP,
  'stop': TIMESTAMP,
  'pdc-start': TIMESTAMP,
  'vps-start': TIMESTAMP,
  'date': TIMESTAMP,
  'width': NUMBER,
  'height': NUMBER,
  'size': NUMBER,
  'guest': YES,
};
