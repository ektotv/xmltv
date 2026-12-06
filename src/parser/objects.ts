import type { XmltvExtraElement } from '../types.ts';

/**
 * Makes the arrays and objects of the result.
 *
 * V8 remembers where in the code an array literal such as `[value]` or an object literal
 * such as `{ _value: text }` is. When most of the values made at one place are still in
 * use at a garbage collection, which is the case in the middle of a parse, V8 starts to
 * make them in the memory it keeps for long lived values. Collecting a parse result that
 * is no longer used is then several times slower for the rest of the process. A rest
 * parameter array and an object made with `new` are not tracked that way, and `{}` is not
 * either. So the parser does not use array literals or object literals with keys for
 * the values it returns.
 */

export type ParsedObject = Record<string, unknown>;

// Returns an array of `length` slots that all hold `item`
export function createFilledList<Item>(length: number, item: Item): Item[] {
  return new Array<Item>(length).fill(item);
}

// Returns its arguments as an array that has exactly that many slots
export function createList<Item>(...items: Item[]): Item[] {
  return items;
}

// Turns a function that sets keys on `this` into a constructor of plain objects. With
// Object.prototype as its prototype, an object made with `new` is the same as one made
// with an object literal. The object has room for exactly the keys that are set, where
// `{}` has room for four. TypeScript has no type for a function used this way, so this
// is the one place that needs a cast.
function createPlainConstructor<Values extends unknown[], Result>(
  setKeys: (this: Result, ...values: Values) => void,
): new (...values: Values) => Result {
  setKeys.prototype = Object.prototype;
  return setKeys as unknown as new (...values: Values) => Result;
}

// Makes `{ _value }`
export const TextOnly = /* @__PURE__ */ createPlainConstructor(function (this: ParsedObject, value: string) {
  this._value = value;
});

// Makes `{ lang, _value }`
export const LangText = /* @__PURE__ */ createPlainConstructor(function (
  this: ParsedObject,
  lang: string,
  value: string,
) {
  this.lang = lang;
  this._value = value;
});

// Makes `{ system, _value }`
export const SystemText = /* @__PURE__ */ createPlainConstructor(function (
  this: ParsedObject,
  system: string,
  value: string,
) {
  this.system = system;
  this._value = value;
});

// Makes `{ name }`, for an element the DTD does not have
export const ExtraElement = /* @__PURE__ */ createPlainConstructor(function (this: XmltvExtraElement, name: string) {
  this.name = name;
});

// Makes `{ lang }`
export function createLangObject(lang: string): ParsedObject {
  const object: ParsedObject = {};
  object.lang = lang;
  return object;
}

// Makes `{ system }`
export function createSystemObject(system: string): ParsedObject {
  const object: ParsedObject = {};
  object.system = system;
  return object;
}

// True for the record of unknown attributes that storeAttribute keeps on an element
export function isStringRecord(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null;
}

// Stores a value on a record that has untrusted keys
export function setOwnProperty(record: Record<string, string>, key: string, value: string): void {
  // A plain assignment to `__proto__` would be ignored
  if (key === '__proto__') {
    Object.defineProperty(record, key, { value, writable: true, enumerable: true, configurable: true });
  } else {
    record[key] = value;
  }
}
