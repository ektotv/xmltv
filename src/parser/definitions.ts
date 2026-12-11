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
// Stored as `true` for "yes" and `false` for anything else
export const YES = 3;

const isYes: ConvertText = (text) => text === 'yes';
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

const textWithLang: Definition = { attributes: ['lang'] };
const person: Definition = { children: ['image', 'url'], keepsExtra: true, holdsText: true };
// The DTD has role and guest only on actor
const actor: Definition = { ...person, attributes: ['role', 'guest'] };
const rating: Definition = { children: ['value', 'icon'], attributes: ['system'], keepsExtra: true };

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
  'channel': { key: 'channels', children: ['display-name', 'icon', 'url'], attributes: ['id'], keepsExtra: true },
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
  },
  'display-name': textWithLang,
  'title': textWithLang,
  'sub-title': textWithLang,
  'desc': textWithLang,
  'category': textWithLang,
  'keyword': textWithLang,
  'country': textWithLang,
  'language': { attributes: ['lang'], single: true },
  'orig-language': { attributes: ['lang'], single: true },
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
  'date': { single: true, scalar: xmltvTimestampToUtcDate },
  'length': { attributes: ['units'], single: true, kind: LENGTH },
  'icon': { attributes: ['src', 'width', 'height'], holdsText: false },
  'url': { attributes: ['system'] },
  'episode-num': { attributes: ['system'], kind: EPISODE_NUM },
  'video': { children: ['present', 'colour', 'aspect', 'quality'], single: true, keepsExtra: true },
  'audio': { children: ['present', 'stereo'], single: true, keepsExtra: true },
  'present': { single: true, scalar: isYes },
  'colour': { single: true, scalar: isYes },
  'aspect': { single: true, scalar: keepText },
  'quality': { single: true, scalar: keepText },
  'stereo': { single: true, scalar: keepText },
  'previously-shown': { attributes: ['start', 'channel'], single: true, holdsText: false },
  'new': { single: true, kind: NEW },
  'subtitles': { children: ['language'], attributes: ['type'], keepsExtra: true },
  'rating': rating,
  'star-rating': rating,
  'value': { single: true, scalar: keepText },
  'review': { attributes: ['type', 'source', 'reviewer', 'lang'] },
  'image': { attributes: ['type', 'size', 'orient', 'system'] },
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
