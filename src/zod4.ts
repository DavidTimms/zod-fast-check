import fc, { Arbitrary } from "fast-check";
import * as z4 from "zod/v4/core";
import { unsupported } from "./errors";
import {
  createBigIntArb,
  createDateArb,
  createEmailArb,
  createEmojiArb,
  createRegexArb,
  filterArbitrary,
  getValidEnumValues,
  lengthConstraints,
  objectFromEntries,
  stringMatching,
} from "./shared";

export type Zod4Schema = z4.$ZodType;

type SchemaToArbitrary = (
  schema: Zod4Schema,
  path: string
) => Arbitrary<unknown>;

type TypeName = z4.$ZodTypeDef["type"];

type SchemaOfType<Type extends TypeName> = Extract<
  z4.$ZodTypes,
  { _zod: { def: { type: Type } } }
>;

type ArbitraryBuilder<Schema> = (
  schema: Schema,
  path: string,
  recurse: SchemaToArbitrary
) => Arbitrary<unknown>;

type ArbitraryBuilders = {
  [Type in TypeName]?: ArbitraryBuilder<SchemaOfType<Type>>;
};

type Check =
  | z4.$ZodChecks
  | z4.$ZodCheckRegex
  | z4.$ZodCheckStartsWith
  | z4.$ZodCheckEndsWith
  | z4.$ZodCheckIncludes;

type CheckDef = Check["_zod"]["def"];

// The builders for these types can generate values which are not valid, so they
// always need to be filtered.
const TYPES_REQUIRING_FILTER = new Set<TypeName>([
  "custom",
  "nonoptional",
  "pipe",
  "record",
  "template_literal",
  "transform",
]);

export function isZod4Schema(schema: object): schema is Zod4Schema {
  return "_zod" in schema;
}

/**
 * Creates an arbitrary which generates valid inputs to a Zod 4 schema.
 * The "recurse" function is used to create arbitraries for nested schemas.
 */
export function createZod4InputArbitrary(
  schema: Zod4Schema,
  path: string,
  recurse: SchemaToArbitrary
): Arbitrary<unknown> {
  const { type } = schema._zod.def;
  const builder = arbitraryBuilders[type] as
    | ArbitraryBuilder<Zod4Schema>
    | undefined;

  if (!builder) unsupported(`'${type}'`, path);

  const arbitrary = builder(schema, path, recurse);

  // Refinements are a type of check in Zod 4, so any schema can have them.
  // The builders use other checks to generate values which are likely to be
  // valid, but don't need to guarantee it.
  if (
    TYPES_REQUIRING_FILTER.has(type) ||
    getChecks(schema).length > 0 ||
    isExclusiveUnion(schema)
  ) {
    return filterArbitrary(
      arbitrary,
      (value) => isValidInput(schema, value),
      path
    );
  }

  return arbitrary;
}

function isValidInput(schema: Zod4Schema, value: unknown): boolean {
  try {
    return z4.safeParse(schema, value).success;
  } catch (error) {
    // Functions passed to z.preprocess() and z.transform() often throw if the
    // input is not the type they expect, such as when using JSON.parse().
    const canThrow =
      isPreprocess(schema) || schema._zod.def.type === "transform";
    if (canThrow && !(error instanceof z4.$ZodAsyncError)) return false;
    throw error;
  }
}

/**
 * Whether the schema was created by z.preprocess(), or is equivalent to it.
 */
function isPreprocess(schema: Zod4Schema): boolean {
  const def = schema._zod.def as Partial<z4.$ZodPipeDef>;
  return def.type === "pipe" && def.in?._zod.def.type === "transform";
}

/**
 * Some schemas, like z.email() and z.int(), are also checks themselves.
 */
function isCheck(schema: Zod4Schema): schema is Zod4Schema & Check {
  return schema._zod.traits.has("$ZodCheck");
}

function getChecks(schema: Zod4Schema): CheckDef[] {
  const checks = (schema._zod.def.checks ?? []) as Check[];
  const ownCheck = isCheck(schema) ? [schema] : [];
  return [...ownCheck, ...checks].map((check) => check._zod.def);
}

function isExclusiveUnion(schema: Zod4Schema): boolean {
  const def = schema._zod.def as Partial<z4.$ZodUnionDef>;
  return def.type === "union" && def.inclusive === false;
}

/**
 * Whether an object property or tuple item can be missing from the input.
 */
function canBeMissing(schema: Zod4Schema): boolean {
  return schema._zod.optin !== undefined;
}

const INTEGER_FORMAT_RANGES: { [format: string]: [number, number] } = {
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-(2 ** 31), 2 ** 31 - 1],
  uint32: [0, 2 ** 32 - 1],
};

const MAX_FLOAT32 = (2 - 2 ** -23) * 2 ** 127;

const BIGINT_FORMAT_RANGES: { [format: string]: [bigint, bigint] } = {
  int64: [-(BigInt(2) ** BigInt(63)), BigInt(2) ** BigInt(63) - BigInt(1)],
  uint64: [BigInt(0), BigInt(2) ** BigInt(64) - BigInt(1)],
};

// Most string formats are generated from the regex which Zod validates them
// with. These are the ones which have extra validation, or use features which
// fast-check doesn't support in regexes.
const STRING_FORMATS: { [format: string]: () => Arbitrary<string> } = {
  base64: () => fc.base64String(),
  duration: createDurationArb,
  email: createEmailArb,
  emoji: createEmojiArb,
  hostname: () => fc.domain(),
  jwt: createJwtArb,
  url: () => fc.webUrl(),
};

const arbitraryBuilders: ArbitraryBuilders = {
  string(schema) {
    let minLength = 0;
    let maxLength = Infinity;
    let prefix = "";
    let suffix = "";
    const substrings: string[] = [];
    let format: string | null = null;
    let regex: RegExp | null = null;

    for (const check of getChecks(schema)) {
      switch (check.check) {
        case "min_length":
          minLength = Math.max(minLength, check.minimum);
          break;
        case "max_length":
          maxLength = Math.min(maxLength, check.maximum);
          break;
        case "length_equals":
          minLength = maxLength = check.length;
          break;
        case "string_format":
          if ("prefix" in check) {
            prefix = longest(prefix, check.prefix);
          } else if ("suffix" in check) {
            suffix = longest(suffix, check.suffix);
          } else if ("includes" in check) {
            substrings.push(check.includes);
          } else if (check.format in STRING_FORMATS) {
            format ??= check.format;
          } else {
            regex ??= check.pattern ?? null;
          }
      }
    }

    if (format) return STRING_FORMATS[format]();

    const fromRegex = regex && createRegexArb(regex, minLength, maxLength);
    if (fromRegex) return fromRegex;

    const extraLength = [prefix, ...substrings, suffix].join("").length;
    const randomString = fc.string(
      lengthConstraints(
        Math.max(minLength - extraLength, 0),
        Math.max(maxLength - extraLength, 0)
      )
    );
    // The random string, represented by null, can be before, after or between
    // the substrings.
    const order = fc.shuffledSubarray([null, ...substrings], {
      minLength: substrings.length + 1,
    });

    return fc
      .tuple(randomString, order)
      .map(
        ([random, parts]) =>
          prefix + parts.map((part) => part ?? random).join("") + suffix
      );
  },
  number(schema) {
    let min = -Number.MAX_VALUE;
    let max = Number.MAX_VALUE;
    const factors: number[] = [];

    for (const check of getChecks(schema)) {
      switch (check.check) {
        case "greater_than":
          min = Math.max(min, Number(check.value));
          break;
        case "less_than":
          max = Math.min(max, Number(check.value));
          break;
        case "multiple_of":
          factors.push(Math.abs(Number(check.value)));
          break;
        case "number_format":
          if (check.format in INTEGER_FORMAT_RANGES) {
            const [formatMin, formatMax] = INTEGER_FORMAT_RANGES[check.format];
            min = Math.max(min, formatMin);
            max = Math.min(max, formatMax);
            factors.push(1);
          } else if (check.format === "float32") {
            min = Math.max(min, -MAX_FLOAT32);
            max = Math.min(max, MAX_FLOAT32);
          }
      }
    }

    if (factors.length === 0) {
      return fc.double({ min, max, noNaN: true, noDefaultInfinity: true });
    }

    const multipleOf = combineFactors(factors);
    // Multiples which are not safe integers would lose precision.
    min = Math.max(min, Number.MIN_SAFE_INTEGER);
    max = Math.min(max, Number.MAX_SAFE_INTEGER);
    return fc
      .integer({
        min: Math.max(Math.ceil(min / multipleOf), Number.MIN_SAFE_INTEGER),
        max: Math.min(Math.floor(max / multipleOf), Number.MAX_SAFE_INTEGER),
      })
      .map((x) => x * multipleOf);
  },
  bigint(schema) {
    let min: bigint | undefined;
    let max: bigint | undefined;
    const factors: bigint[] = [];

    const restrictMin = (value: bigint | null) => {
      if (value === null) return;
      if (min === undefined || value > min) min = value;
    };
    const restrictMax = (value: bigint | null) => {
      if (value === null) return;
      if (max === undefined || value < max) max = value;
    };

    for (const check of getChecks(schema)) {
      switch (check.check) {
        case "greater_than":
          restrictMin(toBigInt(check.value, Math.ceil));
          break;
        case "less_than":
          restrictMax(toBigInt(check.value, Math.floor));
          break;
        case "multiple_of":
          factors.push(BigInt(check.value));
          break;
        case "bigint_format":
          const [formatMin, formatMax] = BIGINT_FORMAT_RANGES[check.format];
          restrictMin(formatMin);
          restrictMax(formatMax);
      }
    }

    return createBigIntArb(min, max, factors);
  },
  boolean: () => fc.boolean(),
  date(schema) {
    let min = -Infinity;
    let max = Infinity;

    for (const check of getChecks(schema)) {
      if (check.check === "greater_than") {
        min = Math.max(min, Number(check.value));
      } else if (check.check === "less_than") {
        max = Math.min(max, Number(check.value));
      }
    }

    return createDateArb(min, max);
  },
  symbol: () => fc.string().map((s) => Symbol(s)),
  undefined: () => fc.constant(undefined),
  void: () => fc.constant(undefined),
  null: () => fc.constant(null),
  nan: () => fc.constant(Number.NaN),
  any: () => fc.anything(),
  unknown: () => fc.anything(),
  never: (_, path) => unsupported("Never", path),
  file: (_, path) => unsupported("File", path),
  intersection: (_, path) => unsupported("Intersection", path),
  literal: (schema) => fc.constantFrom(...schema._zod.def.values),
  enum: (schema) =>
    fc.constantFrom(...getValidEnumValues(schema._zod.def.entries)),
  template_literal(schema) {
    return createRegexArb(schema._zod.pattern, 0, Infinity) ?? fc.string();
  },
  array(schema, path, recurse) {
    return fc.array(
      recurse(schema._zod.def.element, path + "[*]"),
      getSizeConstraints(schema)
    );
  },
  object(schema, path, recurse) {
    const properties = Object.entries(schema._zod.def.shape);
    return fc.record(
      objectFromEntries(
        properties.map(([key, property]) => [
          key,
          recurse(property, path + "." + key),
        ])
      ),
      {
        requiredKeys: properties
          .filter(([, property]) => !canBeMissing(property))
          .map(([key]) => key),
      }
    );
  },
  tuple(schema, path, recurse) {
    const { items, rest } = schema._zod.def;
    const itemArbitraries = items.map((item, index) =>
      recurse(item, `${path}[${index}]`)
    );
    // Optional items can only be missing if all the items after them are too.
    const requiredLength = items.reduce(
      (length, item, index) => (canBeMissing(item) ? length : index + 1),
      0
    );

    const arbitrary = fc
      .tuple(
        fc.tuple(...itemArbitraries),
        fc.integer({ min: requiredLength, max: items.length }),
        rest ? fc.array(recurse(rest, path + "[*]")) : fc.constant([])
      )
      .map(([items, length, rest]) =>
        length < items.length ? items.slice(0, length) : [...items, ...rest]
      );

    // If every item is optional, early versions of Zod 4 don't allow any of
    // them to be missing.
    return requiredLength === 0
      ? filterArbitrary(
          arbitrary,
          (value) => z4.safeParse(schema, value).success,
          path
        )
      : arbitrary;
  },
  record(schema, path, recurse) {
    const { keyType, valueType, partial } = schema._zod.def;
    const valueArbitrary = recurse(valueType, path + "[*]");

    // If there is a known set of keys, Zod requires all of them to be present.
    // This is not the case for z.partialRecord().
    if (keyType._zod.values && !partial) {
      const keys = [...keyType._zod.values].map(String);
      return fc.record(
        objectFromEntries(keys.map((key) => [key, valueArbitrary])),
        { requiredKeys: canBeMissing(valueType) ? [] : keys }
      );
    }

    // Zod does not accept numeric keys in exponential notation, like "1e+21".
    // Most random numbers use it, so without this most records would be empty.
    const keyArbitrary = filterArbitrary(
      recurse(keyType, path),
      (key) => typeof key !== "number" || !String(key).includes("e"),
      path
    );

    return fc.dictionary(keyArbitrary.map(String), valueArbitrary);
  },
  map(schema, path, recurse) {
    const { keyType, valueType } = schema._zod.def;
    return fc
      .uniqueArray(
        fc.tuple(
          recurse(keyType, path + ".(key)"),
          recurse(valueType, path + ".(value)")
        ),
        { ...getSizeConstraints(schema), selector: ([key]) => key }
      )
      .map((entries) => new Map(entries));
  },
  set(schema, path, recurse) {
    return fc
      .uniqueArray(
        recurse(schema._zod.def.valueType, path + ".(value)"),
        getSizeConstraints(schema)
      )
      .map((members) => new Set(members));
  },
  union(schema, path, recurse) {
    const options = schema._zod.def.options.filter(
      (option) => option._zod.def.type !== "never"
    );
    if (options.length === 0) unsupported("Never", path);
    return fc.oneof(...options.map((option) => recurse(option, path)));
  },
  optional(schema, path, recurse) {
    const inner = recurse(schema._zod.def.innerType, path);
    // These can be missing, but can't be explicitly undefined. The builders for
    // objects and tuples handle leaving out the value.
    if (schema._zod.traits.has("$ZodExactOptional")) return inner;
    return fc.option(inner, { nil: undefined, freq: 2 });
  },
  nullable(schema, path, recurse) {
    const inner = recurse(schema._zod.def.innerType, path);
    return fc.option(inner, { nil: null, freq: 2 });
  },
  nonoptional: (schema, path, recurse) =>
    recurse(schema._zod.def.innerType, path),
  default: (schema, path, recurse) =>
    fc.oneof(fc.constant(undefined), recurse(schema._zod.def.innerType, path)),
  prefault: (schema, path, recurse) =>
    fc.oneof(fc.constant(undefined), recurse(schema._zod.def.innerType, path)),
  catch: (schema, path, recurse) =>
    fc.oneof(recurse(schema._zod.def.innerType, path), fc.anything()),
  success: (schema, path, recurse) =>
    fc.oneof(recurse(schema._zod.def.innerType, path), fc.anything()),
  readonly: (schema, path, recurse) => recurse(schema._zod.def.innerType, path),
  lazy: (schema, path, recurse) => recurse(schema._zod.innerType, path),
  pipe(schema, path, recurse) {
    const { in: input, out: output } = schema._zod.def;
    if (!isPreprocess(schema)) return recurse(input, path);
    // The input can be anything. Values which are already valid outputs are
    // often accepted, but not if the function expects a different type.
    return fc.oneof(recurse(output, path), fc.anything());
  },
  // This is only for transforms with no input schema, created by z.transform().
  // The transform method of other schemas creates a pipe.
  transform: () => fc.anything(),
  custom: () => fc.anything(),
  promise(schema, path, recurse) {
    return recurse(schema._zod.def.innerType, path + ".(resolved type)").map(
      (value) => Promise.resolve(value)
    );
  },
  function(schema, path, recurse) {
    return recurse(schema._zod.def.output, path + ".(return type)").map(
      (returnValue) => () => returnValue
    );
  },
};

/**
 * Converts a limit for a bigint schema, which can be any type of number when
 * using Zod Mini. Returns null for infinite limits.
 */
function toBigInt(
  value: number | bigint | Date,
  round: (value: number) => number
): bigint | null {
  if (typeof value === "bigint") return value;
  const rounded = round(Number(value));
  return Number.isFinite(rounded) ? BigInt(rounded) : null;
}

function longest(a: string, b: string): string {
  return b.length > a.length ? b : a;
}

function getSizeConstraints(schema: Zod4Schema) {
  let min = 0;
  let max = Infinity;

  for (const check of getChecks(schema)) {
    switch (check.check) {
      case "min_length":
      case "min_size":
        min = Math.max(min, check.minimum);
        break;
      case "max_length":
      case "max_size":
        max = Math.min(max, check.maximum);
        break;
      case "length_equals":
        min = max = check.length;
        break;
      case "size_equals":
        min = max = check.size;
    }
  }

  return lengthConstraints(min, max);
}

/**
 * Finds a number which is likely to have multiples which are also multiples of
 * all the factors. This is only guaranteed if they are all integers.
 */
function combineFactors(factors: number[]): number {
  if (!factors.every(Number.isInteger)) return Math.max(...factors);

  return factors.reduce((a, b) => {
    let [x, y] = [a, b];
    while (y !== 0) [x, y] = [y, x % y];
    return (a / x) * b;
  });
}

function createDurationArb(): Arbitrary<string> {
  const amounts = (units: string[]) =>
    fc
      .tuple(...units.map(() => fc.option(fc.nat({ max: 1000 }))))
      .map((values) =>
        values
          .map((value, i) => (value === null ? "" : value + units[i]))
          .join("")
      );

  return fc.oneof(
    fc.nat({ max: 1000 }).map((weeks) => `P${weeks}W`),
    fc
      .tuple(amounts(["Y", "M", "D"]), amounts(["H", "M", "S"]))
      .map(([date, time]) => "P" + date + (time && "T" + time))
      .filter((duration) => duration !== "P")
  );
}

function createJwtArb(): Arbitrary<string> {
  // All the characters of the JSON are ASCII, so there is no need to encode
  // them as UTF-8 first.
  const base64Url = (value: string) =>
    btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");

  return fc
    .tuple(
      fc.constantFrom("HS256", "HS384", "HS512", "RS256", "ES256", "PS256"),
      fc.record({ sub: fc.uuid(), iat: fc.nat() }),
      stringMatching(/^[A-Za-z0-9_-]{43}$/)
    )
    .map(([alg, payload, signature]) =>
      [
        base64Url(JSON.stringify({ alg, typ: "JWT" })),
        base64Url(JSON.stringify(payload)),
        signature,
      ].join(".")
    );
}
