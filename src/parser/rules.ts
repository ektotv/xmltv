import { attributeConverters, definitions, NORMAL, TEXT } from './definitions.ts';
import type { ConvertText } from './definitions.ts';

/**
 * Builds the rules the parser reads from the table in `definitions.ts`. Each element and
 * attribute of the DTD has one rule. A rule says which key the value is stored under and
 * how it is converted, and holds the character codes the parser compares the input with.
 */

export type ElementReader = (rule: TagRule) => unknown;

export type TagRule = {
  name: string;
  // The next rule in the same slot of tagTable
  nextInSlot: TagRule | undefined;
  key: string;
  // Stored as one value. Every other element is stored as an array.
  single: boolean;
  // Set for an element that only holds text, which is stored as the converted text
  scalar: ConvertText | null;
  kind: number;
  // Unknown child elements are kept in `extra`
  keepsExtra: boolean;
  // Whether the DTD allows text in the element
  holdsText: boolean;
  // The keys the element must have to be kept, or null when it has none
  requires: string[] | null;
  // The values the DTD allows for some attributes, by key, or null when there are none
  allowed: Record<string, readonly (string | number)[]> | null;
  id: number;
  // Bit masks of the child elements and attributes the DTD allows, indexed by rule id
  childrenLow: number;
  childrenHigh: number;
  attributes: number;
  // The character code of the first character of the name
  firstCode: number;
  // The first two characters of the name as one number
  namePrefix: number;
  // The character codes of `<name` and `</name>`
  openCodes: number[];
  closeCodes: number[];
  // Reads the element when the parser is on the character after its name
  read: ElementReader;
};

export type AttributeRule = {
  name: string;
  // The next rule in the same slot of attributeTable
  nextInSlot: AttributeRule | undefined;
  key: string;
  // How the value is converted, which is one of TEXT, TIMESTAMP, NUMBER and YES
  convert: number;
  id: number;
  // The first two characters of the name as one number
  namePrefix: number;
  nameCodes: number[];
};

// A name is looked up by a number worked out from its first characters, so the lookup
// does not need to know where the name ends. Names that share a number are chained
// through `nextInSlot`. The multipliers give few shared numbers for the names of the DTD.
const TABLE_SIZE = 128;

type Rules = {
  tagTable: (TagRule | undefined)[];
  attributeTable: (AttributeRule | undefined)[];
  tagRulesByName: Map<string, TagRule>;
};

// Every element name in tagTable has three characters or more
export function getTagSlot(first: number, second: number, third: number): number {
  return (first + second * 37 + third * 25) & (TABLE_SIZE - 1);
}

// The shortest attribute name, `id`, has two characters
export function getAttributeSlot(first: number, second: number): number {
  return (first * 2 + second * 5) & (TABLE_SIZE - 1);
}

// Two character codes as one number. No other pair of codes gives the same number.
export function packNamePrefix(first: number, second: number): number {
  return (first << 16) | second;
}

// The character codes of `text`. A plain array of small numbers is read faster than a Uint8Array.
export function getCharCodes(text: string): number[] {
  return Array.from(text, (character) => character.charCodeAt(0));
}

function toCamelCase(name: string): string {
  return name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase());
}

// Every rule starts with this reader. The parser replaces it before its first parse.
const readerNotSet: ElementReader = (rule) => {
  throw new Error(`No reader for <${rule.name}>`);
};

function buildRules(): Rules {
  const tagTable: (TagRule | undefined)[] = new Array(TABLE_SIZE).fill(undefined);
  const attributeTable: (AttributeRule | undefined)[] = new Array(TABLE_SIZE).fill(undefined);
  const tagRulesByName = new Map<string, TagRule>();
  const attributeRules = new Map<string, AttributeRule>();

  for (const name in definitions) {
    const definition = definitions[name];

    if (name.length < 3 && name !== 'tv') {
      throw new Error(`<${name}> is too short for the lookup table`);
    }

    // <tv> is only read as the root element, and is too short for the table
    const slot = name === 'tv' ? -1 : getTagSlot(name.charCodeAt(0), name.charCodeAt(1), name.charCodeAt(2));
    const rule: TagRule = {
      name,
      nextInSlot: slot === -1 ? undefined : tagTable[slot],
      key: definition.key ?? toCamelCase(name),
      single: definition.single ?? false,
      scalar: definition.scalar ?? null,
      kind: definition.kind ?? NORMAL,
      keepsExtra: definition.keepsExtra ?? false,
      holdsText: definition.holdsText ?? definition.children === undefined,
      requires: definition.requires ?? null,
      allowed: definition.allowed ?? null,
      id: tagRulesByName.size,
      childrenLow: 0,
      childrenHigh: 0,
      attributes: 0,
      firstCode: name.charCodeAt(0),
      namePrefix: packNamePrefix(name.charCodeAt(0), name.charCodeAt(1)),
      openCodes: getCharCodes('<' + name),
      closeCodes: getCharCodes('</' + name + '>'),
      read: readerNotSet,
    };

    if (slot !== -1) {
      tagTable[slot] = rule;
    }

    tagRulesByName.set(name, rule);
  }

  for (const [name, rule] of tagRulesByName) {
    for (const childName of definitions[name].children ?? []) {
      const child = tagRulesByName.get(childName);

      if (child === undefined) {
        throw new Error(`No rule for <${childName}>`);
      }

      if (child.id < 32) {
        rule.childrenLow |= 1 << child.id;
      } else {
        rule.childrenHigh |= 1 << (child.id - 32);
      }
    }

    for (const attributeName of definitions[name].attributes ?? []) {
      let attribute = attributeRules.get(attributeName);

      if (attribute === undefined) {
        const slot = getAttributeSlot(attributeName.charCodeAt(0), attributeName.charCodeAt(1));
        attribute = {
          name: attributeName,
          nextInSlot: attributeTable[slot],
          key: toCamelCase(attributeName),
          convert: attributeConverters[attributeName] ?? TEXT,
          id: attributeRules.size,
          namePrefix: packNamePrefix(attributeName.charCodeAt(0), attributeName.charCodeAt(1)),
          nameCodes: getCharCodes(attributeName),
        };
        attributeTable[slot] = attribute;
        attributeRules.set(attributeName, attribute);
      }

      rule.attributes |= 1 << attribute.id;
    }
  }

  // The bit masks hold 64 elements and 32 attributes
  if (tagRulesByName.size > 64 || attributeRules.size > 32) {
    throw new Error('Too many XMLTV names for the rule masks');
  }

  return { tagTable, attributeTable, tagRulesByName };
}

// The rules are built when the module loads. The call is marked as having no other
// effect, so a bundler can leave the rules out of an application that only writes.
const rules = /* @__PURE__ */ buildRules();

export function getTagTable(): (TagRule | undefined)[] {
  return rules.tagTable;
}

export function getAttributeTable(): (AttributeRule | undefined)[] {
  return rules.attributeTable;
}

export function getTagRules(): TagRule[] {
  return [...rules.tagRulesByName.values()];
}

export function getRule(name: string): TagRule {
  const rule = rules.tagRulesByName.get(name);

  if (rule === undefined) {
    throw new Error(`No rule for <${name}>`);
  }

  return rule;
}
