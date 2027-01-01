import fc, { Arbitrary } from "fast-check";
import type {
  ZodArray,
  ZodBigInt,
  ZodBranded,
  ZodCatch,
  ZodDate,
  ZodDefault,
  ZodDiscriminatedUnion,
  ZodDiscriminatedUnionOption,
  ZodEffects,
  ZodEnum,
  ZodFirstPartySchemaTypes,
  ZodFirstPartyTypeKind,
  ZodFunction,
  ZodLiteral,
  ZodMap,
  ZodNativeEnum,
  ZodNullable,
  ZodNumber,
  ZodObject,
  ZodOptional,
  ZodPipeline,
  ZodPromise,
  ZodRawShape,
  ZodReadonly,
  ZodRecord,
  ZodSchema,
  ZodSet,
  ZodString,
  ZodSymbol,
  ZodTuple,
  ZodTypeDef,
  ZodUnion,
} from "zod/v3";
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

/**
 * The parts of a Zod 3 schema which are needed by the public API. This is used
 * instead of Zod's own type because, with some module resolution settings,
 * "zod" and "zod/v3" resolve to separate copies of Zod's type declarations,
 * which are too complex for TypeScript to compare.
 */
export interface Zod3Schema {
  readonly _input: unknown;
  readonly _output: unknown;
  readonly _def: object;
  safeParse(value: unknown): { success: boolean; data?: unknown };
}

type UnknownZodSchema = ZodSchema<unknown, ZodTypeDef, unknown>;

type SchemaToArbitrary = <Schema extends UnknownZodSchema>(
  schema: Schema,
  path: string
) => Arbitrary<Schema["_input"]>;

type ArbitraryBuilder<Schema extends UnknownZodSchema> = (
  schema: Schema,
  path: string,
  recurse: SchemaToArbitrary
) => Arbitrary<Schema["_input"]>;

type ArbitraryBuilders = {
  [TypeName in ZodFirstPartyTypeKind]: ArbitraryBuilder<
    ExtractFirstPartySchemaType<TypeName>
  >;
};

// ZodSymbol is missing from the union for first-party types, so we use this
// type instead which includes it.
type AllFirstPartySchemaTypes = ZodFirstPartySchemaTypes | ZodSymbol;

type ExtractFirstPartySchemaType<TypeName extends ZodFirstPartyTypeKind> =
  Extract<AllFirstPartySchemaTypes, { _def: { typeName: TypeName } }>;

// ZodString is not included here because methods like "trim" and "toUpperCase"
// can make the output of a string schema different from its input.
const SCALAR_TYPES = new Set<`${ZodFirstPartyTypeKind}`>([
  "ZodNumber",
  "ZodBigInt",
  "ZodBoolean",
  "ZodDate",
  "ZodUndefined",
  "ZodNull",
  "ZodLiteral",
  "ZodEnum",
  "ZodNativeEnum",
  "ZodAny",
  "ZodUnknown",
  "ZodVoid",
]);

/**
 * Creates an arbitrary which generates valid inputs to a Zod 3 schema.
 * The "recurse" function is used to create arbitraries for nested schemas.
 */
export function createZod3InputArbitrary(
  schema: Zod3Schema,
  path: string,
  recurse: SchemaToArbitrary
): Arbitrary<unknown> {
  if (isFirstPartyType(schema)) {
    const builder = arbitraryBuilders[schema._def.typeName] as ArbitraryBuilder<
      typeof schema
    >;

    return builder(schema, path, recurse);
  }

  unsupported(`'${(schema as UnknownZodSchema).constructor.name}'`, path);
}

/**
 * For scalar types, the output is always the same as the input.
 */
export function isZod3ScalarSchema(schema: Zod3Schema): boolean {
  return isFirstPartyType(schema) && SCALAR_TYPES.has(schema._def.typeName);
}

function isFirstPartyType(
  schema: Zod3Schema
): schema is AllFirstPartySchemaTypes {
  const typeName = (schema._def as { typeName?: string }).typeName;
  return (
    !!typeName &&
    Object.prototype.hasOwnProperty.call(arbitraryBuilders, typeName)
  );
}

const arbitraryBuilders: ArbitraryBuilders = {
  ZodString(schema: ZodString, path: string) {
    let minLength = 0;
    let maxLength = Infinity;
    let mustFilterBySchema = false;
    let formatArbitrary: Arbitrary<string> | null = null;
    let regex: RegExp | null = null;
    const mappings: Array<(s: string) => string> = [];

    for (const check of schema._def.checks) {
      switch (check.kind) {
        case "min":
          minLength = Math.max(minLength, check.value);
          break;
        case "max":
          maxLength = Math.min(maxLength, check.value);
          break;
        case "length":
          minLength = check.value;
          maxLength = check.value;
          break;
        case "startsWith":
          mappings.push((s) => check.value + s);
          break;
        case "endsWith":
          mappings.push((s) => s + check.value);
          break;
        case "trim":
          // The input does not need to be trimmed already, but checks after
          // this one apply to the trimmed string, so we need to filter out
          // inputs which are no longer valid once they have been trimmed.
          mustFilterBySchema = true;
          break;
        case "cuid":
          formatArbitrary = createCuidArb();
          break;
        case "uuid":
          formatArbitrary = fc.uuid();
          break;
        case "email":
          formatArbitrary = createEmailArb();
          break;
        case "url":
          formatArbitrary = fc.webUrl();
          break;
        case "emoji":
          formatArbitrary = createEmojiArb();
          break;
        case "ip":
          formatArbitrary = createIpArb(check.version);
          break;
        case "ulid":
          formatArbitrary = stringMatching(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
          break;
        case "datetime":
          formatArbitrary = createDatetimeStringArb(schema, check);
          break;
        case "date":
          formatArbitrary = createDateStringArb();
          break;
        case "regex":
          regex ??= check.regex;
          mustFilterBySchema = true;
          break;
        default:
          mustFilterBySchema = true;
      }
    }

    if (regex) {
      formatArbitrary ??= createRegexArb(regex, minLength, maxLength);
    }

    let unfiltered: Arbitrary<string>;

    if (formatArbitrary) {
      unfiltered = formatArbitrary;
      // The format may be combined with other checks, such as a maximum length,
      // and some versions of Zod reject values which fast-check generates, such
      // as UUIDs with versions 6 to 8.
      mustFilterBySchema = true;
    } else {
      unfiltered = fc.string(lengthConstraints(minLength, maxLength));

      for (let mapping of mappings) {
        unfiltered = unfiltered.map(mapping);
      }
    }

    if (mustFilterBySchema) {
      return filterArbitraryBySchema(unfiltered, schema, path);
    } else {
      return unfiltered;
    }
  },
  ZodNumber(schema: ZodNumber) {
    let min = Number.MIN_SAFE_INTEGER;
    let max = Number.MAX_SAFE_INTEGER;
    let isFinite = false;
    let multipleOf: number | null = null;

    for (const check of schema._def.checks) {
      switch (check.kind) {
        case "min":
          min = Math.max(
            min,
            check.inclusive ? check.value : check.value + 0.001
          );
          break;
        case "max":
          isFinite = true;
          max = Math.min(
            max,
            check.inclusive ? check.value : check.value - 0.001
          );
          break;
        case "int":
          multipleOf ??= 1;
          break;
        case "finite":
          isFinite = true;
          break;
        case "multipleOf":
          multipleOf = (multipleOf ?? 1) * check.value;
          break;
      }
    }

    if (multipleOf !== null) {
      const factor = multipleOf;
      return fc
        .integer({
          min: Math.ceil(min / factor),
          max: Math.floor(max / factor),
        })
        .map((x) => x * factor);
    } else {
      const finiteArb = fc.double({
        min,
        max,
        // fast-check 3 considers NaN to be a Number by default,
        // but Zod does not consider NaN to be a Number
        // see https://github.com/dubzzz/fast-check/blob/main/packages/fast-check/MIGRATION_2.X_TO_3.X.md#new-floating-point-arbitraries-
        noNaN: true,
      });

      if (isFinite) {
        return finiteArb;
      } else {
        return fc.oneof(finiteArb, fc.constant(Infinity));
      }
    }
  },
  ZodBigInt(schema: ZodBigInt) {
    let min: bigint | undefined;
    let max: bigint | undefined;
    const factors: bigint[] = [];

    for (const check of schema._def.checks) {
      switch (check.kind) {
        case "min": {
          const value = check.inclusive ? check.value : check.value + BigInt(1);
          if (min === undefined || value > min) min = value;
          break;
        }
        case "max": {
          const value = check.inclusive ? check.value : check.value - BigInt(1);
          if (max === undefined || value < max) max = value;
          break;
        }
        case "multipleOf":
          factors.push(check.value);
          break;
      }
    }

    return createBigIntArb(min, max, factors);
  },
  ZodBoolean() {
    return fc.boolean();
  },
  ZodDate(schema: ZodDate) {
    let min = -Infinity;
    let max = Infinity;

    for (const check of schema._def.checks) {
      switch (check.kind) {
        case "min":
          min = Math.max(min, check.value);
          break;
        case "max":
          max = Math.min(max, check.value);
          break;
      }
    }

    return createDateArb(min, max);
  },
  ZodUndefined() {
    return fc.constant(undefined);
  },
  ZodNull() {
    return fc.constant(null);
  },
  ZodArray(
    schema: ZodArray<UnknownZodSchema>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    const { minLength, maxLength, exactLength } = schema._def;
    return fc.array(
      recurse(schema._def.type, path + "[*]"),
      lengthConstraints(
        exactLength?.value ?? minLength?.value ?? 0,
        exactLength?.value ?? maxLength?.value
      )
    );
  },
  ZodObject(
    schema: ZodObject<ZodRawShape>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    const propertyArbitraries = objectFromEntries(
      Object.entries(schema._def.shape()).map(([property, propSchema]) => [
        property,
        recurse(propSchema, path + "." + property),
      ])
    );
    return fc.record(propertyArbitraries);
  },
  ZodUnion(
    schema: ZodUnion<[UnknownZodSchema, ...UnknownZodSchema[]]>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    return fc.oneof(
      ...schema._def.options.map((option) => recurse(option, path))
    );
  },
  ZodIntersection(_, path: string) {
    unsupported(`Intersection`, path);
  },
  ZodTuple(schema: ZodTuple, path: string, recurse: SchemaToArbitrary) {
    return fc.tuple(
      ...schema._def.items.map((item, index) =>
        recurse(item, `${path}[${index}]`)
      )
    );
  },
  ZodRecord(schema: ZodRecord, path: string, recurse: SchemaToArbitrary) {
    return fc.dictionary(
      recurse(schema._def.keyType, path),
      recurse(schema._def.valueType, path + "[*]")
    );
  },
  ZodMap(schema: ZodMap, path: string, recurse: SchemaToArbitrary) {
    const key = recurse(schema._def.keyType, path + ".(key)");
    const value = recurse(schema._def.valueType, path + ".(value)");
    return fc.array(fc.tuple(key, value)).map((entries) => new Map(entries));
  },
  ZodSet(schema: ZodSet, path: string, recurse: SchemaToArbitrary) {
    const { minSize, maxSize } = schema._def;

    return fc
      .uniqueArray(
        recurse(schema._def.valueType, path + ".(value)"),
        lengthConstraints(minSize?.value ?? 0, maxSize?.value)
      )
      .map((members) => new Set(members));
  },
  ZodFunction(
    schema: ZodFunction<ZodTuple, UnknownZodSchema>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    return recurse(schema._def.returns, path + ".(return type)").map(
      (returnValue) => () => returnValue
    );
  },
  ZodLazy(_: unknown, path: string) {
    unsupported(`Lazy`, path);
  },
  ZodLiteral(schema: ZodLiteral<unknown>) {
    return fc.constant(schema._def.value);
  },
  ZodEnum(schema: ZodEnum<[string, ...string[]]>) {
    return fc.oneof(...schema._def.values.map(fc.constant));
  },
  ZodNativeEnum(schema: ZodNativeEnum<any>) {
    const enumValues = getValidEnumValues(schema._def.values);
    return fc.oneof(...enumValues.map(fc.constant));
  },
  ZodPromise(
    schema: ZodPromise<UnknownZodSchema>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    return recurse(schema._def.type, path + ".(resolved type)").map((value) =>
      Promise.resolve(value)
    );
  },
  ZodAny() {
    return fc.anything();
  },
  ZodUnknown() {
    return fc.anything();
  },
  ZodNever(_: unknown, path: string) {
    unsupported(`Never`, path);
  },
  ZodVoid() {
    return fc.constant(undefined);
  },
  ZodOptional(
    schema: ZodOptional<UnknownZodSchema>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    const nil = undefined;
    return fc.option(recurse(schema._def.innerType, path), {
      nil,
      freq: 2,
    });
  },
  ZodNullable(
    schema: ZodNullable<UnknownZodSchema>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    const nil = null;
    return fc.option(recurse(schema._def.innerType, path), {
      nil,
      freq: 2,
    });
  },
  ZodDefault(
    schema: ZodDefault<UnknownZodSchema>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    return fc.oneof(
      fc.constant(undefined),
      recurse(schema._def.innerType, path)
    );
  },
  ZodEffects(
    schema: ZodEffects<UnknownZodSchema>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    const preEffectsArbitrary = recurse(schema._def.schema, path);

    return filterArbitraryBySchema(preEffectsArbitrary, schema, path);
  },
  ZodDiscriminatedUnion(
    schema: ZodDiscriminatedUnion<
      string,
      ZodDiscriminatedUnionOption<string>[]
    >,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    // In Zod 3.18 & 3.19, the property is called "options". In later
    // versions it was renamed "optionsMap". Here we use a fallback to
    // support whichever version of Zod the user has installed.
    const optionsMap = schema._def.optionsMap ?? schema._def.options;

    const keys = [...optionsMap.keys()].sort();

    return fc.oneof(
      ...keys.map((discriminator) => {
        const option = optionsMap.get(discriminator);
        if (option === undefined) {
          throw new Error(
            `${String(
              discriminator
            )} should correspond to a variant discriminator, but it does not`
          );
        }
        return recurse(option, path);
      })
    );
  },
  ZodNaN() {
    // This should really be doing some thing like
    // Arbitrary IEEE754 NaN -> DataView -> Number (NaN)
    return fc.constant(Number.NaN);
  },
  ZodBranded(
    schema: ZodBranded<UnknownZodSchema, string | number | symbol>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    return recurse(schema.unwrap(), path);
  },
  ZodCatch(
    schema: ZodCatch<UnknownZodSchema>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    return fc.oneof(recurse(schema._def.innerType, path), fc.anything());
  },
  ZodPipeline(
    schema: ZodPipeline<UnknownZodSchema, UnknownZodSchema>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    return filterArbitraryBySchema(recurse(schema._def.in, path), schema, path);
  },
  ZodSymbol() {
    return fc.string().map((s) => Symbol(s));
  },
  ZodReadonly(
    schema: ZodReadonly<UnknownZodSchema>,
    path: string,
    recurse: SchemaToArbitrary
  ) {
    // Inputs do not need to be frozen. Zod freezes the output when parsing.
    return recurse(schema._def.innerType, path);
  },
};

// based on the rough spec provided here: https://github.com/paralleldrive/cuid
function createIpArb(version?: "v4" | "v6"): Arbitrary<string> {
  if (version === "v4") return fc.ipV4();
  if (version === "v6") return fc.ipV6();
  return fc.oneof(fc.ipV4(), fc.ipV6());
}

function createCuidArb(): Arbitrary<string> {
  return fc
    .tuple(
      createHexStringArb(8),
      fc
        .integer({ min: 0, max: 9999 })
        .map((n) => n.toString().padStart(4, "0")),
      createHexStringArb(4),
      createHexStringArb(8)
    )
    .map(
      ([timestamp, counter, fingerprint, random]) =>
        "c" + timestamp + counter + fingerprint + random
    );
}

// fc.hexaString was removed in fast-check 4.
function createHexStringArb(length: number): Arbitrary<string> {
  return fc
    .array(fc.integer({ min: 0, max: 15 }), {
      minLength: length,
      maxLength: length,
    })
    .map((digits) => digits.map((digit) => digit.toString(16)).join(""));
}

// Dates which can be represented by an ISO 8601 string with a 4 digit year.
function createIsoDateArb(): Arbitrary<Date> {
  return fc.date({
    min: new Date("0000-01-01T00:00:00Z"),
    max: new Date("9999-12-31T23:59:59Z"),
    noInvalidDate: true,
  });
}

function createDateStringArb(): Arbitrary<string> {
  return createIsoDateArb().map((date) => date.toISOString().slice(0, 10));
}

function createDatetimeStringArb(
  schema: ZodString,
  check: { precision: number | null; offset: boolean }
): Arbitrary<string> {
  let arb = createIsoDateArb().map((date) => date.toISOString());

  if (check.precision === 0) {
    arb = arb.map((utcIsoDatetime) => utcIsoDatetime.replace(/\.\d+Z$/, `Z`));
  } else if (check.precision !== null) {
    const precision = check.precision;
    arb = arb.chain((utcIsoDatetime) =>
      fc
        .integer({ min: 0, max: Math.pow(10, precision) - 1 })
        .map((x) => x.toString().padStart(precision, "0"))
        .map((fractionalDigits) =>
          utcIsoDatetime.replace(/\.\d+Z$/, `.${fractionalDigits}Z`)
        )
    );
  }

  if (check.offset) {
    // Add an arbitrary timezone offset on, if the schema supports it.
    // UTC−12:00 is the furthest behind UTC, UTC+14:00 is the furthest ahead.
    // This does not generate offsets for half-hour and 15 minute timezones.
    arb = arb.chain((utcIsoDatetime) =>
      fc.integer({ min: -12, max: +14 }).map((offsetHours) => {
        if (offsetHours === 0) {
          return utcIsoDatetime;
        } else {
          const sign = offsetHours > 0 ? "+" : "-";
          const paddedHours = Math.abs(offsetHours).toString().padStart(2, "0");
          return utcIsoDatetime.replace(/Z$/, `${sign}${paddedHours}:00`);
        }
      })
    );
  }

  return arb;
}

function filterArbitraryBySchema<T>(
  arbitrary: Arbitrary<T>,
  schema: ZodSchema<unknown, ZodTypeDef, T>,
  path: string
): Arbitrary<T> {
  return filterArbitrary(
    arbitrary,
    (value) => schema.safeParse(value).success,
    path
  );
}
