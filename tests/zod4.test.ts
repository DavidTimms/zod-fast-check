import assert from "node:assert/strict";
import { describe, test } from "node:test";
import fc from "fast-check";
import * as z3 from "zod/v3";
import * as z from "zod/v4";
import * as zm from "zod/v4-mini";
import {
  ZodFastCheck,
  ZodFastCheckUnsupportedSchemaError,
} from "../src/zod-fast-check";
import {
  assertGenerationError,
  isError,
  testIfSchemaSupported,
} from "./helpers";

const big = (value: number | string) => BigInt(value);

enum Biscuits {
  Digestive,
  CustardCream,
  RichTea,
}

enum Cakes {
  CarrotCake = "CARROT_CAKE",
  ChocolateCake = "CHOCOLATE_CAKE",
}

const schemas: Record<string, () => z.ZodType> = {
  // Primitives
  string: () => z.string(),
  number: () => z.number(),
  bigint: () => z.bigint(),
  boolean: () => z.boolean(),
  date: () => z.date(),
  symbol: () => z.symbol(),
  undefined: () => z.undefined(),
  null: () => z.null(),
  void: () => z.void(),
  nan: () => z.nan(),
  any: () => z.any(),
  unknown: () => z.unknown(),

  // Numbers
  "number with minimum": () => z.number().min(500),
  "number with maximum": () => z.number().max(500),
  "number with narrow range": () => z.number().min(0.5).max(0.6),
  "number with exclusive range": () => z.number().gt(5).lt(7),
  "number with multiple minimums": () => z.number().positive().min(1000),
  "positive number": () => z.number().positive(),
  "nonpositive number": () => z.number().nonpositive(),
  int: () => z.int(),
  "int method": () => z.number().int(),
  "int with exclusive range": () => z.int().gt(5).lt(7),
  int32: () => z.int32(),
  uint32: () => z.uint32(),
  float32: () => z.float32(),
  float64: () => z.float64(),
  "multiple of": () => z.number().multipleOf(5),
  "multiple of two numbers": () => z.number().multipleOf(4).multipleOf(6),
  "multiple of decimal": () => z.number().multipleOf(0.01).min(0).max(1000),
  "int multiple of decimal": () => z.int().multipleOf(0.5),
  "multiple of with range": () => z.number().multipleOf(10).min(67).max(99),
  "refined number": () => z.number().refine((x) => x > 0),

  // Bigints
  int64: () => z.int64(),
  uint64: () => z.uint64(),
  "bigint with range": () => z.bigint().gt(big(5)).lte(big(10)),
  "bigint with multiple minimums": () => z.bigint().positive().min(big(1000)),
  "bigint with large multiple": () =>
    z.bigint().multipleOf(big("1000000000000")).min(big(1)),
  "refined bigint": () => z.bigint().refine((x) => x % big(2) === big(0)),

  // Dates
  "date with range": () =>
    z.date().min(new Date("2020-01-01")).max(new Date("2020-01-02")),
  "refined date": () => z.date().refine((d) => d.getTime() % 2 === 0),

  // Strings
  "string with minimum length": () => z.string().min(24),
  "string with maximum length": () => z.string().max(3),
  "string with fixed length": () => z.string().length(256),
  "string with prefix": () => z.string().startsWith("prefix"),
  "string with suffix": () => z.string().endsWith("suffix"),
  "string with content": () => z.string().includes("content"),
  "string with multiple substrings": () =>
    z.string().includes("x").includes("xyz"),
  "string with everything": () =>
    z.string().startsWith("pre").includes("mid").endsWith("post").max(12),
  "trimmed string": () => z.string().trim().min(5),
  "lowercase string": () => z.string().lowercase().min(20),
  "uppercase string": () => z.string().uppercase(),
  "string converted to uppercase": () => z.string().toUpperCase().min(3),
  regex: () => z.string().regex(/^[a-z]{3}-\d{4}$/),
  "unanchored regex": () => z.string().regex(/\d{5}/),
  "regex with flags": () => z.string().regex(/^hello$/gi),
  "regex with minimum length": () =>
    z
      .string()
      .regex(/^[a-z]+$/)
      .min(50),
  "regex with fixed length": () =>
    z
      .string()
      .regex(/^[a-f0-9]+$/)
      .length(24),
  "regex with range of lengths": () =>
    z
      .string()
      .min(1)
      .max(50)
      .regex(/^[A-Za-z][A-Za-z0-9_]*$/),
  "refined string": () => z.string().refine((s) => s.length % 2 === 0),

  // String formats
  email: () => z.email(),
  "email method": () => z.string().email(),
  "email with maximum length": () => z.email().max(20),
  guid: () => z.guid(),
  uuid: () => z.uuid(),
  uuidv4: () => z.uuidv4(),
  uuidv7: () => z.uuidv7(),
  url: () => z.url(),
  "url with protocol": () => z.url({ protocol: /^https$/ }),
  httpUrl: () => z.httpUrl(),
  emoji: () => z.emoji(),
  nanoid: () => z.nanoid(),
  cuid: () => z.cuid(),
  cuid2: () => z.cuid2(),
  ulid: () => z.ulid(),
  xid: () => z.xid(),
  ksuid: () => z.ksuid(),
  ipv4: () => z.ipv4(),
  ipv6: () => z.ipv6(),
  mac: () => z.mac(),
  cidrv4: () => z.cidrv4(),
  cidrv6: () => z.cidrv6(),
  base64: () => z.base64(),
  base64url: () => z.base64url(),
  e164: () => z.e164(),
  jwt: () => z.jwt(),
  "jwt with algorithm": () => z.jwt({ alg: "HS256" }),
  hex: () => z.hex(),
  hostname: () => z.hostname(),
  hash: () => z.hash("sha256"),
  datetime: () => z.iso.datetime(),
  "datetime with offset": () => z.iso.datetime({ offset: true }),
  "datetime with precision": () => z.iso.datetime({ precision: 6 }),
  "date string": () => z.iso.date(),
  "time string": () => z.iso.time(),
  duration: () => z.iso.duration(),
  "custom format": () =>
    z.stringFormat("letters", (s) => typeof s === "string" && s.length > 2),
  "template literal": () =>
    z.templateLiteral(["id-", z.number(), "-", z.enum(["a", "b"])]),

  // Literals and enums
  literal: () => z.literal("hello"),
  "literal with multiple values": () => z.literal([1, "two", null, true]),
  enum: () => z.enum(["Bear", "Wolf", "Fox"]),
  "native enum with numeric values": () => z.enum(Biscuits),
  "native enum with string values": () => z.enum(Cakes),

  // Collections
  array: () => z.array(z.string()),
  "nonempty array": () => z.array(z.number()).nonempty(),
  "array with large minimum": () => z.array(z.boolean()).min(15),
  "array with maximum": () => z.array(z.boolean()).max(2),
  "array with fixed length": () => z.array(z.boolean()).length(4),
  "refined array": () => z.array(z.int()).refine((xs) => xs.length % 2 === 0),
  "empty tuple": () => z.tuple([]),
  tuple: () => z.tuple([z.string(), z.boolean(), z.date()]),
  "tuple with rest": () => z.tuple([z.string()], z.number()),
  "tuple with optional item": () => z.tuple([z.string(), z.optional(z.int())]),
  "tuple with only optional items": () =>
    z.tuple([z.int().optional(), z.string().default("a")]),
  set: () => z.set(z.number()),
  "set with range": () => z.set(z.number()).min(2).max(3),
  map: () => z.map(z.string(), z.number()),
  "map with object keys": () => z.map(z.object({ id: z.int() }), z.boolean()),
  record: () => z.record(z.string(), z.number()),
  "record with constrained keys": () => z.record(z.string().min(3), z.int()),
  "record with enum keys": () => z.record(z.enum(["a", "b"]), z.int()),
  "record with numeric keys": () => z.record(z.int(), z.string()),
  "record with literal number keys": () => {
    const schema = z.record(z.literal([1, 2]), z.string());
    // Early versions of Zod 4 reject every input to this schema.
    if (!schema.safeParse({ 1: "a", 2: "b" }).success) throw new TypeError();
    return schema;
  },
  "partial record": () => z.partialRecord(z.enum(["a", "b"]), z.int()),
  "loose record": () => z.looseRecord(z.string().regex(/^a/), z.int()),

  // Objects
  object: () => z.object({ a: z.string(), b: z.object({ c: z.null() }) }),
  "strict object": () =>
    z.strictObject({ a: z.string(), b: z.int().optional() }),
  "loose object": () => z.looseObject({ a: z.string() }),
  "object with catchall": () => z.object({ a: z.string() }).catchall(z.int()),
  "object with optional properties": () =>
    z.object({
      optional: z.string().optional(),
      nullish: z.string().nullish(),
      default: z.string().default("a"),
      prefault: z.string().prefault("a"),
      catch: z.string().catch("a"),
      unknown: z.unknown(),
    }),
  "refined object": () =>
    z.object({ a: z.boolean(), b: z.boolean() }).refine((x) => x.a === x.b),
  "exact optional": () => z.object({ a: z.exactOptional(z.string()) }),

  // Unions
  union: () => z.union([z.boolean(), z.string()]),
  "discriminated union": () =>
    z.discriminatedUnion("type", [
      z.object({ type: z.literal("a"), a: z.string() }),
      z.object({ type: z.literal("b"), b: z.number() }),
    ]),
  "exclusive union": () => z.xor([z.int(), z.number().positive()]),

  // Wrappers
  optional: () => z.optional(z.number()),
  nullable: () => z.nullable(z.string()),
  "refined optional": () =>
    z
      .string()
      .optional()
      .refine((s) => s !== ""),
  nonoptional: () => z.nonoptional(z.string().optional()),
  default: () => z.number().default(0),
  prefault: () => z.string().prefault("a"),
  catch: () => z.string().catch("fallback"),
  readonly: () => z.object({ a: z.number() }).readonly(),
  branded: () => z.string().brand<"brand">(),
  described: () => z.string().min(3).describe("A description"),
  lazy: () => z.lazy(() => z.string()),

  // Transforms
  transform: () => z.number().transform(String),
  "standalone transform": () => z.transform((x) => typeof x),
  "standalone transform which throws for most types": () =>
    z.transform((x: number) => x.toFixed(2)),
  "nested transform": () => z.array(z.boolean().transform(Number)),
  pipe: () =>
    z
      .string()
      .transform((s) => s.length)
      .pipe(z.number().min(5)),
  codec: () =>
    z.codec(z.iso.datetime(), z.date(), {
      decode: (s) => new Date(s),
      encode: (d) => d.toISOString(),
    }),
  "preprocess which throws for most types": () =>
    z.preprocess((x: number) => x.toFixed(2), z.string()),
  "preprocess which rejects valid outputs": () =>
    z.preprocess((x) => (typeof x === "number" ? String(x) : null), z.string()),
  preprocess: () => z.preprocess((x) => x ?? "", z.string()),
  overwrite: () => z.number().overwrite((x) => Math.abs(x)),
  "coerced string": () => z.coerce.string(),
  "coerced number": () => z.coerce.number(),
  "coerced date": () => z.coerce.date(),
  "custom schema": () => z.custom((x) => typeof x !== "string"),
  function: () => {
    const schema = z.function({ output: z.boolean() });
    // Functions were not schemas in early versions of Zod 4.
    if (!("_zod" in schema)) throw new TypeError();
    return schema as any;
  },

  // Zod Mini
  "mini string": () => zm.string().check(zm.minLength(5), zm.trim()) as any,
  "mini bigint with number limits": () =>
    zm.bigint().check(zm.gt(1.5), zm.lt(4.5)) as any,
  "mini bigint with infinite limit": () =>
    zm.bigint().check(zm.gt(5), zm.lt(Infinity)) as any,
  "mini object": () =>
    zm
      .object({ a: zm.optional(zm.int()), b: zm.email() })
      .check(zm.refine((x) => x.b.length > 0)) as any,
};

describe("Zod 4: inputs are valid", () => {
  for (const [name, buildSchema] of Object.entries(schemas)) {
    testIfSchemaSupported(name, buildSchema, (schema) => {
      const arbitrary = ZodFastCheck().inputOf(schema);
      return fc.assert(
        fc.property(arbitrary, (value) => {
          const result = schema.safeParse(value);
          if (!result.success) throw result.error;
        })
      );
    });
  }

  test("promise", () =>
    fc.assert(
      fc.asyncProperty(
        ZodFastCheck().inputOf(z.promise(z.string())),
        async (value) => {
          assert.equal(typeof (await value), "string");
        }
      )
    ));
});

describe("Zod 4: outputs match the schema's output", () => {
  const cases: Record<string, [() => z.ZodType, z.ZodType]> = {
    "trimmed string": [
      () => z.string().trim(),
      z.string().regex(/^(\S.*\S|\S?)$/s),
    ],
    "uppercase string": [
      () => z.string().toUpperCase(),
      z.string().uppercase(),
    ],
    "overwritten number": [
      () => z.number().overwrite((x) => Math.abs(x)),
      z.number().nonnegative(),
    ],
    transform: [
      () => z.array(z.boolean().transform(Number)),
      z.array(z.literal([0, 1])),
    ],
    pipe: [
      () =>
        z
          .string()
          .transform((s) => s.length)
          .pipe(z.number().min(5)),
      z.int().min(5),
    ],
    default: [() => z.string().default("hello"), z.string()],
    prefault: [() => z.string().prefault("hello"), z.string()],
    catch: [() => z.string().catch("fallback"), z.string()],
    "object defaults": [
      () => z.object({ a: z.string().default("a") }),
      z.strictObject({ a: z.string() }),
    ],
    codec: [
      () =>
        z.codec(z.iso.datetime(), z.date(), {
          decode: (s) => new Date(s),
          encode: (d) => d.toISOString(),
        }),
      z.date(),
    ],
  };

  for (const [name, [buildSchema, target]] of Object.entries(cases)) {
    testIfSchemaSupported(name, buildSchema, (schema) =>
      fc.assert(
        fc.property(ZodFastCheck().outputOf(schema), (value) => {
          target.parse(value);
        })
      )
    );
  }
});

describe("Zod 4: a range of inputs is generated", () => {
  async function sample<T>(schema: z.ZodType<unknown, T>): Promise<T[]> {
    return fc.sample(ZodFastCheck().inputOf(schema) as fc.Arbitrary<T>, {
      numRuns: 500,
      seed: 1,
    });
  }

  test("optional properties can be missing, undefined or defined", async () => {
    const values = await sample(z.object({ a: z.int().optional() }));

    assert.ok(values.some((value) => !("a" in value)));
    assert.ok(values.some((value) => "a" in value && value.a === undefined));
    assert.ok(values.some((value) => value.a !== undefined));
  });

  testIfSchemaSupported(
    "exact optional properties can be missing or defined",
    () => z.object({ a: z.exactOptional(z.int()) }),
    async (schema) => {
      const values = await sample(schema);

      assert.ok(values.some((value) => !("a" in value)));
      assert.ok(values.some((value) => value.a !== undefined));
    }
  );

  test("only optional items at the end of a tuple can be missing", async () => {
    const values = await sample(
      z.tuple([
        z.int().optional(),
        z.int(),
        z.int().optional(),
        z.int().default(1),
      ])
    );

    const lengths = new Set(values.map((value) => value.length));
    assert.deepEqual([...lengths].sort(), [2, 3, 4]);
  });

  test("tuples only have rest items after all the others", async () => {
    const values = await sample(
      z.tuple([z.int(), z.int().optional()], z.string())
    );

    assert.ok(values.some((value) => value.length === 1));
    assert.ok(values.some((value) => value.length > 2));
    assert.ok(values.every((value) => typeof value[1] !== "string"));
  });

  test("records with enum keys always have every key", async () => {
    const values = await sample(z.record(z.enum(["a", "b"]), z.int()));

    assert.ok(values.every((value) => "a" in value && "b" in value));
  });

  test("records with numeric keys are not usually empty", async (t) => {
    const schema = z.record(z.number(), z.int());
    // Earlier versions of Zod 4 reject every key.
    if (!schema.safeParse({ 1: 1 }).success) return t.skip();
    const values = await sample(schema);

    const nonEmpty = values.filter((value) => Object.keys(value).length > 0);
    assert.ok(nonEmpty.length > values.length / 2);
  });

  test("numbers do not include infinity, which Zod 4 rejects", async () => {
    const values = await sample(z.number());

    assert.ok(values.every(Number.isFinite));
    assert.ok(values.some((value) => !Number.isInteger(value)));
  });

  test("substrings can be anywhere in a string", async () => {
    const values = await sample(z.string().includes("foo").includes("bar"));

    assert.ok(values.some((value) => /^foo.+bar$/.test(value)));
    assert.ok(values.some((value) => /^bar.+foo$/.test(value)));
    assert.ok(values.some((value) => /^foobar.+$/.test(value)));
    assert.ok(values.some((value) => /^.+barfoo$/.test(value)));
  });

  test("trimmed strings can have surrounding whitespace", async () => {
    const values = await sample(z.string().trim());

    assert.ok(values.some((value) => value !== value.trim()));
  });
});

describe("Zod 4: overrides", () => {
  const UUID = z.string().uuid();
  const fixed = "f47ac10b-58cc-4372-a567-0e02b2c3d479";

  test("in a nested schema", () => {
    const arbitrary = ZodFastCheck()
      .override(UUID, fc.constant(fixed))
      .inputOf(z.object({ ids: z.array(UUID).min(1) }));

    return fc.assert(
      fc.property(arbitrary, ({ ids }) => ids.every((id) => id === fixed))
    );
  });

  test("defined lazily", () => {
    const Numeric = z.string().refine((s) => /^\d{10}$/.test(s));
    const arbitrary = ZodFastCheck()
      .override(Numeric, (zfc) =>
        zfc.inputOf(z.int().min(1e9).max(9e9)).map(String)
      )
      .outputOf(Numeric);

    return fc.assert(
      fc.property(arbitrary, (value) => {
        assert.match(value, /^\d{10}$/);
      })
    );
  });

  test("for Zod 3 and Zod 4 schemas at the same time", async () => {
    const three = z3.string();
    const four = z.string();
    const zfc = ZodFastCheck()
      .override(three, fc.constant("three"))
      .override(four, fc.constant("four"));

    await fc.assert(
      fc.property(
        zfc.inputOf(z3.object({ a: three })),
        zfc.inputOf(z.object({ a: four })),
        (x, y) => x.a === "three" && y.a === "four"
      )
    );
  });

  test("for part of a recursive schema", () => {
    const Children: z.ZodType = z.lazy(() => z.array(Tree));
    const Tree = z.object({ value: z.int(), children: Children });
    const arbitrary = ZodFastCheck()
      .override(Children, fc.constant([]))
      .inputOf(Tree);

    return fc.assert(
      fc.property(arbitrary, (value) => {
        Tree.parse(value);
      })
    );
  });
});

describe("Zod 4: errors", () => {
  const impossible = z.string().refine(() => false);

  const cases: Record<string, [z.ZodType, string]> = {
    "impossible refinement": [impossible, "."],
    objects: [z.object({ foo: z.object({ bar: impossible }) }), ".foo.bar"],
    arrays: [z.object({ items: z.array(impossible) }), ".items[*]"],
    tuples: [z.tuple([z.string(), impossible]), "[1]"],
    records: [z.record(z.string(), impossible), "[*]"],
    "map keys": [z.map(impossible, z.string()), ".(key)"],
    "set values": [z.set(impossible), ".(value)"],
    transforms: [z.object({ a: impossible.transform(Number) }), ".a"],
    "refined objects": [
      z.object({ a: z.object({ b: z.int() }).refine(() => false) }),
      ".a",
    ],
    "impossible pipeline": [z.string().pipe(z.boolean() as any), "."],
    "preprocess which always throws": [
      z.object({
        a: z.preprocess(
          (x) => JSON.parse(x as string),
          z.object({ b: z.int() })
        ),
      }),
      ".a",
    ],
    "regex with lookahead": [z.string().regex(/^(?=.*q)[a-z]{30}$/), "."],
  };

  for (const [name, [schema, path]] of Object.entries(cases)) {
    test(`correct path is shown for ${name}`, () =>
      assertGenerationError(ZodFastCheck().inputOf(schema), path));
  }

  const unsupported: Record<string, [() => z.ZodType, string]> = {
    never: [() => z.never(), "Never schemas are not supported (at path '.')."],
    intersection: [
      () => z.object({ a: z.intersection(z.object({}), z.object({})) }),
      "Intersection schemas are not supported (at path '.a').",
    ],
    file: [() => z.file(), "File schemas are not supported (at path '.')."],
    "recursive object": [
      () => {
        const Tree = z.object({
          get children(): z.ZodType {
            return z.array(Tree);
          },
        });
        return Tree;
      },
      "Recursive schemas are not supported (at path '.children[*]').",
    ],
    "recursive lazy schema": [
      () => {
        const Tree: z.ZodType = z.lazy(() => z.array(Tree));
        return Tree;
      },
      "Recursive schemas are not supported (at path '[*]').",
    ],
  };

  for (const [name, [buildSchema, message]] of Object.entries(unsupported)) {
    testIfSchemaSupported(name, buildSchema, (schema) => {
      assert.throws(
        () => ZodFastCheck().inputOf(schema),
        isError(
          ZodFastCheckUnsupportedSchemaError,
          "Unable to generate valid values for Zod schema. " + message
        )
      );
    });
  }
});

test("Zod 4: types are inferred from the schema", () => {
  const schema = z.object({ a: z.string().transform(Number) });

  const input: fc.Arbitrary<{ a: string }> = ZodFastCheck().inputOf(schema);
  const output: fc.Arbitrary<{ a: number }> = ZodFastCheck().outputOf(schema);
  // @ts-expect-error The input type is not the same as the output type.
  const wrong: fc.Arbitrary<{ a: number }> = ZodFastCheck().inputOf(schema);

  assert.ok(input && output && wrong);

  // Types are preserved when used in a generic function.
  function outputOf<T extends z.ZodType>(schema: T): fc.Arbitrary<z.output<T>> {
    return ZodFastCheck().outputOf(schema);
  }
  function outputOfZod3<T extends z3.ZodTypeAny>(
    schema: T
  ): fc.Arbitrary<z3.output<T>> {
    return ZodFastCheck().outputOf(schema);
  }
  assert.ok(outputOf(schema) && outputOfZod3(z3.string()));
});
