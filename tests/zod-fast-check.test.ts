import assert from "node:assert/strict";
import { describe, test } from "node:test";
import fc from "fast-check";
import * as z from "zod/v3";
import {
  INVALID,
  OK,
  ParseInput,
  ParseReturnType,
  ZodSchema,
  ZodTypeAny,
  ZodTypeDef,
} from "zod/v3";
import {
  ZodFastCheck,
  ZodFastCheckError,
  ZodFastCheckGenerationError,
  ZodFastCheckUnsupportedSchemaError,
} from "../src/zod-fast-check";

describe("Generate arbitraries for Zod schema input types", () => {
  enum Biscuits {
    Digestive,
    CustardCream,
    RichTea,
  }

  enum Cakes {
    CarrotCake = "CARROT_CAKE",
    ChocolateCake = "CHOCOLATE_CAKE",
    VictoriaSponge = "VICTORIA_SPONGE",
  }

  const penguinSymbol = Symbol.for("penguin");

  const schemas: Record<string, () => ZodSchema> = {
    string: () => z.string(),
    number: () => z.number(),
    bigint: () => z.bigint(),
    boolean: () => z.boolean(),
    date: () => z.date(),
    "date with minimum": () => z.date().min(new Date("2020-01-01")),
    "date with maximum": () => z.date().max(new Date("2020-01-01")),
    "date with narrow range": () =>
      z.date().min(new Date("2020-01-01")).max(new Date("2020-01-02")),
    "date with multiple minimums and maximums": () =>
      z
        .date()
        .min(new Date("2020-01-01"))
        .min(new Date("2021-01-01"))
        .max(new Date("2023-01-01"))
        .max(new Date("2022-01-01")),
    undefined: () => z.undefined(),
    null: () => z.null(),
    "array of numbers": () => z.array(z.number()),
    "array of string": () => z.array(z.string()),
    "array of arrays of booleans": () => z.array(z.array(z.boolean())),
    "nonempty array": () => z.array(z.number()).nonempty(),
    "empty object": () => z.object({}),
    "simple object": () =>
      z.object({
        aString: z.string(),
        aBoolean: z.boolean(),
      }),
    "nested object": () =>
      z.object({
        child: z.object({
          grandchild1: z.null(),
          grandchild2: z.boolean(),
        }),
      }),
    union: () => z.union([z.boolean(), z.string()]),
    "discriminated union": () =>
      z.discriminatedUnion("type", [
        z.object({ type: z.literal("a"), a: z.string() }),
        z.object({
          type: z.literal("b"),
          b: z.object({
            x: z.string(),
          }),
        }),
        z.object({
          type: z.literal("c"),
          c: z.number(),
        }),
      ]),
    nan: () => z.nan(),
    "string branded with string": () => z.string().brand<"timezone">(),
    "object branded with number": () =>
      z.object({ a: z.boolean() }).brand<123>(),
    "array branded with symbol": () =>
      z.array(z.number()).brand<typeof penguinSymbol>(),
    "empty tuple": () => z.tuple([]),
    "nonempty tuple": () => z.tuple([z.string(), z.boolean(), z.date()]),
    "nested tuple": () => z.tuple([z.string(), z.tuple([z.number()])]),
    "record of numbers": () => z.record(z.number()),
    "record of objects": () => z.record(z.object({ name: z.string() })),
    "record of strings": () => z.record(z.string()),
    "record of strings with min-length values": () =>
      z.record(z.string().min(1)),
    "record of strings with min-length keys": () =>
      z.record(z.string().min(1), z.string()),
    "map with string keys": () => z.map(z.string(), z.number()),
    "map with object keys": () =>
      z.map(z.object({ id: z.number() }), z.array(z.boolean())),
    set: () => z.set(z.number()),
    "nonempty set": () => z.set(z.number()).nonempty(),
    "set with min": () => z.set(z.number()).min(2),
    "set with max": () => z.set(z.number()).max(3),
    "function returning boolean": () => z.function().returns(z.boolean()),
    "literal number": () => z.literal(123.5),
    "literal string": () => z.literal("hello"),
    "literal boolean": () => z.literal(false),
    "literal symbol": () => z.literal(Symbol("mySymbol")),
    enum: () => z.enum(["Bear", "Wolf", "Fox"]),
    "native enum with numeric values": () => z.nativeEnum(Biscuits),
    "native enum with string values": () => z.nativeEnum(Cakes),
    "const enum": () =>
      z.nativeEnum({
        Duck: "duck",
        Swan: "swan",
        Goose: 3,
      }),
    promise: () => z.promise(z.string()),
    any: () => z.any(),
    unknown: () => z.unknown(),
    void: () => z.void(),
    "optional number": () => z.optional(z.number()),
    "optional boolean": () => z.optional(z.boolean()),
    "nullable string": () => z.nullable(z.string()),
    "nullable object": () => z.nullable(z.object({ age: z.number() })),
    "with default": () => z.number().default(0),

    // Schemas which rely on refinements
    "number with minimum": () => z.number().min(500),
    "number with maximum": () => z.number().max(500),
    "number with float max and min": () => z.number().min(0.5).max(1.5),
    int: () => z.number().int(),
    positive: () => z.number().positive(),
    negative: () => z.number().negative(),
    nonpositive: () => z.number().nonpositive(),
    nonnegative: () => z.number().nonnegative(),
    finite: () => z.number().finite(),
    "multiple of": () => z.number().multipleOf(3),
    "multiple multiple of": () => z.number().multipleOf(3).multipleOf(5),
    "multiple of with min and max": () =>
      z.number().multipleOf(10).min(67).max(99),
    "number with custom refinement": () =>
      z.number().refine((x) => x % 3 === 0),

    "string with minimum length": () => z.string().min(24),
    "string with maximum length": () => z.string().max(24),
    "string with fixed length": () => z.string().length(256),
    "string with prefix": () => z.string().startsWith("prefix"),
    "string with suffix": () => z.string().endsWith("suffix"),
    "trimmed string": () => z.string().trim(),
    "trimmed string with minimum length": () => z.string().trim().min(5),
    "trimmed string with fixed length": () => z.string().trim().length(5),
    "string with minimum length before trimming": () =>
      z.string().min(5).trim(),
    "string with prefix before trimming": () =>
      z.string().startsWith(" a").trim(),
    cuid: () => z.string().cuid(),
    cuid2: () => z.string().cuid2(),
    uuid: () => z.string().uuid(),
    url: () => z.string().url(),
    email: () => z.string().email(),
    "email with maximum length": () => z.string().email().max(20),
    "url with maximum length": () => z.string().url().max(30),
    "url with prefix": () => z.string().url().startsWith("https://"),
    "trimmed uuid": () => z.string().trim().uuid(),
    regex: () => z.string().regex(/\s/),
    "date string": () => z.string().date(),
    datetime: () => z.string().datetime(),
    "datetime with suffix": () => z.string().datetime().endsWith("Z"),
    "datetime with offset": () => z.string().datetime({ offset: true }),
    "datetime with low precision": () => z.string().datetime({ precision: 0 }),
    "datetime with high precision": () => z.string().datetime({ precision: 6 }),
    "number to string transformer": () => z.number().transform(String),
    "deeply nested transformer": () => z.array(z.boolean().transform(Number)),
    "string to number pipeline": () =>
      z
        .string()
        .transform((s) => s.length)
        .pipe(z.number().min(5)),
    "Coerced string": () => z.coerce.string(),
    "Coerced number": () => z.coerce.number(),
    "Coerced boolean": () => z.coerce.boolean(),
    "Coerced bigint": () => z.coerce.bigint(),
    "Coerced date": () => z.coerce.date(),
    "string with catch": () => z.string().catch("fallback"),
    symbol: () => z.symbol(),
    readonly: () => z.number().readonly(),
    "readonly object": () => z.object({ a: z.number() }).readonly(),
    "readonly array": () => z.array(z.string()).readonly(),

    // bigint tests
    "bigint gt": () => z.bigint().gt(BigInt(5)),
    "bigint gte": () => z.bigint().gte(BigInt(5)),
    "bigint lt": () => z.bigint().lt(BigInt(5)),
    "bigint lte": () => z.bigint().lte(BigInt(5)),
    "bigint positive": () => z.bigint().positive(),
    "bigint nonnegative": () => z.bigint().nonnegative(),
    "bigint negative": () => z.bigint().negative(),
    "bigint nonpositive": () => z.bigint().nonpositive(),
    "bigint multipleof": () => z.bigint().multipleOf(BigInt(5)),
    "bigint multiple multipleof": () =>
      z.bigint().multipleOf(BigInt(4)).multipleOf(BigInt(6)),
    "bigint with multiple minimums": () =>
      z.bigint().positive().min(BigInt(1000)),
    "bigint with multiple maximums": () =>
      z.bigint().negative().max(BigInt(-1000)),
    "bigint multipleof with min and max": () =>
      z.bigint().multipleOf(BigInt(10)).min(BigInt(-67)).max(BigInt(-15)),
    "bigint negative multipleof": () => z.bigint().multipleOf(BigInt(-7)),
    "bigint large multipleof with min": () =>
      z.bigint().multipleOf(BigInt("1000000000000")).min(BigInt(1)),
  };

  for (const [name, buildSchema] of Object.entries(schemas)) {
    testIfSchemaSupported(name, buildSchema, (schema) => {
      const arbitrary = ZodFastCheck().inputOf(schema);
      return fc.assert(
        fc.asyncProperty(arbitrary, async (value) => {
          await schema.parse(value);
        })
      );
    });
  }
});

describe("Generate arbitraries for Zod schema output types", () => {
  test("number to string transformer", () => {
    const targetSchema = z.string().refine((s) => !isNaN(+s));
    const schema = z.number().transform(String);

    const arbitrary = ZodFastCheck().outputOf(schema);

    return fc.assert(
      fc.property(arbitrary, (value) => {
        targetSchema.parse(value);
      })
    );
  });

  test("deeply nested transformer", () => {
    const targetSchema = z.array(z.number());
    const schema = z.array(z.boolean().transform(Number));

    const arbitrary = ZodFastCheck().outputOf(schema);

    return fc.assert(
      fc.asyncProperty(arbitrary, async (value) => {
        await targetSchema.parse(value);
      })
    );
  });

  test("transformer within a transformer", () => {
    // This schema accepts an array of booleans and converts them
    // to strings with exclamation marks then concatenates them.
    const targetSchema = z.string().regex(/(true\!|false\!)*/);
    const schema = z
      .array(z.boolean().transform((bool) => `${bool}!`))
      .transform((array) => array.join(""));

    const arbitrary = ZodFastCheck().outputOf(schema);

    return fc.assert(
      fc.asyncProperty(arbitrary, async (value) => {
        await targetSchema.parse(value);
      })
    );
  });

  test("doubling transformer", () => {
    // Above this, doubling the number makes it too big to represent,
    // so it gets rounded to infinity.
    const MAX = 1e307;
    const MIN = -MAX;

    const targetSchema = z
      .number()
      .int()
      .refine((x) => x % 2 === 0);
    const schema = z
      .number()
      .int()
      .refine((x) => x < MAX && x > MIN)
      .transform((x) => x * 2);

    const arbitrary = ZodFastCheck().outputOf(schema);

    return fc.assert(
      fc.property(arbitrary, (value) => {
        targetSchema.parse(value);
      })
    );
  });

  test("schema with default value", () => {
    // Unlike the input arbitrary, the output arbitrary should never
    // produce "undefined" for a schema with a default.
    const targetSchema = z.string();
    const schema = z.string().default("hello");

    const arbitrary = ZodFastCheck().outputOf(schema);

    return fc.assert(
      fc.property(arbitrary, (value) => {
        targetSchema.parse(value);
      })
    );
  });

  testIfSchemaSupported(
    "string with catch",
    () => z.string().catch("fallback"),
    (schema) => {
      const targetSchema = z.string();
      const arbitrary = ZodFastCheck().outputOf(schema);

      return fc.assert(
        fc.property(arbitrary, (value) => {
          targetSchema.parse(value);
        })
      );
    }
  );

  test("trimmed string", () => {
    const schema = z.string().trim();

    const arbitrary = ZodFastCheck().outputOf(schema);

    return fc.assert(
      fc.property(arbitrary, (value) =>
        assert.doesNotMatch(value, /(^\s)|(\s$)/)
      )
    );
  });

  test("trimmed string inputs can have leading or trailing whitespace", async () => {
    const arbitrary = ZodFastCheck().inputOf(z.string().trim());

    const inputs = await fc.sample(arbitrary, { numRuns: 5000, seed: 1 });

    assert.ok(inputs.some((value) => value !== value.trim()));
  });

  testIfSchemaSupported(
    "uppercase string",
    () => z.string().toUpperCase(),
    (schema) => {
      const arbitrary = ZodFastCheck().outputOf(schema);

      return fc.assert(
        fc.property(arbitrary, (value) => {
          assert.equal(value, value.toUpperCase());
        })
      );
    }
  );

  testIfSchemaSupported(
    "lowercase string",
    () => z.string().toLowerCase(),
    (schema) => {
      const arbitrary = ZodFastCheck().outputOf(schema);

      return fc.assert(
        fc.property(arbitrary, (value) => {
          assert.equal(value, value.toLowerCase());
        })
      );
    }
  );

  test("a branded type schema uses an arbitrary for the underlying schema", () => {
    const schema = z.string().brand<"brand">();
    type BrandedString = z.output<typeof schema>;

    const arbitrary = ZodFastCheck().outputOf(schema);

    return fc.assert(
      fc.property(arbitrary, (value: BrandedString) => {
        assert.equal(typeof value, "string");
      })
    );
  });

  testIfSchemaSupported(
    "string to number pipeline",
    () =>
      z
        .string()
        .transform((s) => s.length)
        .pipe(z.number().min(5)),
    (schema) => {
      const targetSchema = z.number().min(5).int();

      const arbitrary = ZodFastCheck().outputOf(schema);

      return fc.assert(
        fc.property(arbitrary, (value) => {
          targetSchema.parse(value);
        })
      );
    }
  );
});

// Some invalid values are generated by fast-check too rarely to be reliably
// found by the default number of runs, so these tests take a larger sample.
describe("Differences between versions of fast-check", () => {
  const SAMPLE_SIZE = 10000;

  async function sample<T>(arbitrary: fc.Arbitrary<T>): Promise<T[]> {
    const values = await fc.sample(arbitrary, {
      numRuns: SAMPLE_SIZE,
      seed: 1,
    });
    assert.equal(values.length, SAMPLE_SIZE);
    return values;
  }

  test("invalid dates are not generated", async () => {
    const zfc = ZodFastCheck();
    const dates = [
      ...(await sample(zfc.inputOf(z.date()))),
      ...(await sample(
        zfc.inputOf(z.date().min(new Date(0)).max(new Date(1e12)))
      )),
    ];

    assert.deepEqual(
      dates.filter((date) => isNaN(date.getTime())),
      []
    );
  });

  testIfSchemaSupported(
    "datetime strings are always valid",
    () => z.string().datetime(),
    async (schema) => {
      const values = await sample(ZodFastCheck().inputOf(schema));

      assert.deepEqual(
        values.filter((v) => !schema.safeParse(v).success),
        []
      );
    }
  );

  // fast-check 4 can generate objects with null prototypes as inputs. These are
  // valid, but Zod always returns ordinary objects when parsing them.
  test("outputs of objects and records do not have null prototypes", async () => {
    const zfc = ZodFastCheck();
    const values = [
      ...(await sample(zfc.outputOf(z.object({ a: z.boolean() })))),
      ...(await sample(zfc.outputOf(z.record(z.boolean())))),
    ];

    assert.ok(
      values.every((v) => Object.getPrototypeOf(v) === Object.prototype)
    );
  });
});

describe("Readonly schemas", () => {
  testIfSchemaSupported(
    "outputs are frozen",
    () => z.object({ a: z.number() }).readonly(),
    (schema) => {
      const arbitrary = ZodFastCheck().outputOf(schema);

      return fc.assert(
        fc.property(arbitrary, (value) => {
          assert.ok(Object.isFrozen(value));
        })
      );
    }
  );

  testIfSchemaSupported(
    "inputs from an override are not frozen",
    () => z.object({ a: z.number() }).readonly(),
    async (schema) => {
      const input = { a: 1 };
      const inner = (schema as z.ZodReadonly<z.ZodTypeAny>)._def.innerType;
      const arbitrary = ZodFastCheck()
        .override(inner, fc.constant(input))
        .inputOf(schema);

      await fc.assert(fc.property(arbitrary, (value) => value === input));
      assert.ok(!Object.isFrozen(input));
    }
  );
});

describe("Override the arbitrary for a particular schema type", () => {
  const UUID = z.string().uuid();
  // Older versions of Zod do not support every UUID version which fast-check 4
  // can generate.
  const uuidArbitrary = fc.uuid().filter((s) => UUID.safeParse(s).success);

  test("using custom UUID arbitrary", () => {
    const arbitrary = ZodFastCheck()
      .override(UUID, uuidArbitrary)
      .inputOf(UUID);

    return fc.assert(
      fc.property(arbitrary, (value) => {
        UUID.parse(value);
      })
    );
  });

  test("using custom UUID arbitrary in nested schema", () => {
    const schema = z.object({ ids: z.array(UUID) });

    const arbitrary = ZodFastCheck()
      .override(UUID, uuidArbitrary)
      .inputOf(schema);

    return fc.assert(
      fc.property(arbitrary, (value) => {
        schema.parse(value);
      })
    );
  });

  const IntAsString = z.number().int().transform(String);

  test("using custom integer arbitrary for IntAsString input", () => {
    const arbitrary = ZodFastCheck()
      .override(IntAsString, fc.integer())
      .inputOf(IntAsString);

    return fc.assert(
      fc.property(arbitrary, (value) => {
        z.number().int().parse(value);
      })
    );
  });

  test("using custom integer arbitrary for IntAsString output", () => {
    const arbitrary = ZodFastCheck()
      .override(IntAsString, fc.integer())
      .outputOf(IntAsString);

    return fc.assert(
      fc.property(arbitrary, (value) => {
        assert.equal(typeof value, "string");
        assert.equal(Number(value), parseInt(value, 10));
      })
    );
  });

  test("using a function to lazily define an override", () => {
    const NumericString = z.string().regex(/^\d+$/);

    const zfc = ZodFastCheck().override(NumericString, (zfc) =>
      zfc.inputOf(z.number().int().nonnegative()).map(String)
    );

    const arbitrary = zfc.outputOf(NumericString);

    return fc.assert(
      fc.property(arbitrary, (value) => {
        assert.match(value, /^\d+$/);
      })
    );
  });
});

describe("Throwing an error if it is not able to generate a value", () => {
  test("generating input values for an impossible refinement", () => {
    const arbitrary = ZodFastCheck().inputOf(z.string().refine(() => false));

    return assertGenerationError(arbitrary, ".");
  });

  test("generating output values for an impossible refinement", () => {
    const arbitrary = ZodFastCheck().outputOf(z.string().refine(() => false));

    return assertGenerationError(arbitrary);
  });

  // Tests for the "paths" given in error messages to locate the problematic
  // sub-schema within a nested schema.

  const impossible = z.string().refine(() => false);

  const cases: {
    description: string;
    schema: ZodTypeAny;
    expectedErrorPath: string;
  }[] = [
    {
      description: "nested objects",
      schema: z.object({ foo: z.object({ bar: impossible }) }),
      expectedErrorPath: ".foo.bar",
    },
    {
      description: "arrays",
      schema: z.object({ items: z.array(impossible) }),
      expectedErrorPath: ".items[*]",
    },
    {
      description: "unions",
      schema: z.object({ status: z.union([z.number(), impossible]) }),
      expectedErrorPath: ".status",
    },
    {
      description: "discriminated unions",
      schema: z.discriminatedUnion("type", [
        z.object({ type: z.literal("a"), a: impossible }),
        z.object({ type: z.literal("b"), b: z.string() }),
      ]),
      expectedErrorPath: ".a",
    },
    {
      description: "tuples",
      schema: z.object({
        scores: z.record(impossible),
      }),
      expectedErrorPath: ".scores[*]",
    },
    {
      description: "map keys",
      schema: z.object({
        scores: z.map(impossible, z.number()),
      }),
      expectedErrorPath: ".scores.(key)",
    },
    {
      description: "map values",
      schema: z.object({
        scores: z.map(z.string(), impossible),
      }),
      expectedErrorPath: ".scores.(value)",
    },
    {
      description: "function return types",
      schema: z.object({
        myFunction: z.function(z.tuple([]), impossible),
      }),
      expectedErrorPath: ".myFunction.(return type)",
    },
    {
      description: "promise resolved types",
      schema: z.object({
        myPromise: z.promise(impossible),
      }),
      expectedErrorPath: ".myPromise.(resolved type)",
    },
    {
      description: "optional types",
      schema: z.object({
        myOptional: z.optional(impossible),
      }),
      expectedErrorPath: ".myOptional",
    },
    {
      description: "nullable types",
      schema: z.object({
        myNullable: z.nullable(impossible),
      }),
      expectedErrorPath: ".myNullable",
    },
    {
      description: "types with defaults",
      schema: z.object({
        withDefault: impossible.default(""),
      }),
      expectedErrorPath: ".withDefault",
    },
    {
      description: "string formats with incompatible checks",
      // CUIDs are always longer than this.
      schema: z.object({ id: z.string().cuid().max(20) }),
      expectedErrorPath: ".id",
    },
    {
      description: "types with transforms",
      schema: z.object({
        withTransform: impossible.transform((s) => !!s),
      }),
      expectedErrorPath: ".withTransform",
    },
  ];

  for (const { description, schema, expectedErrorPath } of cases) {
    test("correct error path is shown for " + description, () => {
      const arbitrary = ZodFastCheck().inputOf(schema);

      return assertGenerationError(arbitrary, expectedErrorPath);
    });
  }

  testIfSchemaSupported(
    "generating input values for an impossible pipeline",
    () => z.string().pipe(z.boolean()),
    (schema) => {
      const arbitrary = ZodFastCheck().inputOf(schema);

      return assertGenerationError(arbitrary, ".");
    }
  );
});

describe("Throwing an error if the schema type is not supported", () => {
  test("lazy schemas", () => {
    assert.throws(
      () => ZodFastCheck().inputOf(z.lazy(() => z.string())),
      isError(
        ZodFastCheckUnsupportedSchemaError,
        "Unable to generate valid values for Zod schema. " +
          "Lazy schemas are not supported (at path '.')."
      )
    );
  });

  test("never schemas", () => {
    assert.throws(
      () => ZodFastCheck().inputOf(z.never()),
      isError(
        ZodFastCheckUnsupportedSchemaError,
        "Unable to generate valid values for Zod schema. " +
          "Never schemas are not supported (at path '.')."
      )
    );
  });

  test("intersection schemas", () => {
    assert.throws(
      () =>
        ZodFastCheck().inputOf(
          z.intersection(
            z.object({ foo: z.string() }),
            z.object({ bar: z.number() })
          )
        ),
      isError(
        ZodFastCheckUnsupportedSchemaError,
        "Unable to generate valid values for Zod schema. " +
          "Intersection schemas are not supported (at path '.')."
      )
    );
  });

  test("third-party schemas", () => {
    interface ZodSymbolDef extends ZodTypeDef {
      symbol: Symbol;
    }

    class SymbolSchema extends ZodSchema<Symbol, ZodSymbolDef, Symbol> {
      _parse({ data }: ParseInput): ParseReturnType<Symbol> {
        if (data === this._def.symbol) {
          return OK(data);
        }
        return INVALID;
      }
    }

    assert.throws(
      () =>
        ZodFastCheck().inputOf(new SymbolSchema({ symbol: Symbol.iterator })),
      isError(
        ZodFastCheckUnsupportedSchemaError,
        "Unable to generate valid values for Zod schema. " +
          "'SymbolSchema' schemas are not supported (at path '.')."
      )
    );
  });
});

function isError(errorClass: typeof ZodFastCheckError, message?: string) {
  return (error: unknown): true => {
    assert.ok(error instanceof errorClass, `Unexpected error: ${error}`);
    if (message !== undefined) assert.equal(error.message, message);
    return true;
  };
}

/**
 * Asserts that generating values throws an error, optionally checking the
 * path to the problematic schema which is given in the error message.
 */
function assertGenerationError(
  arbitrary: fc.Arbitrary<unknown>,
  path?: string
): Promise<void> {
  return assert.rejects(
    // Versions of fast-check before 5 throw synchronously, so this needs to be
    // an async function to turn the error into a rejected promise.
    async () => fc.assert(fc.property(arbitrary, () => true)),
    isError(
      ZodFastCheckGenerationError,
      path &&
        "Unable to generate valid values for Zod schema. " +
          `An override is must be provided for the schema at path '${path}'.`
    )
  );
}

function testIfSchemaSupported(
  name: string,
  buildSchema: () => ZodSchema,
  testBody: (s: ZodSchema) => void | Promise<void>
): void {
  let schema: ZodSchema;
  try {
    schema = buildSchema();
  } catch (error) {
    // If we get a runtime type error while building the schema, this is likely
    // to be because we are testing against a version of Zod which doesn't yet
    // support this type of schema, so we skip the test.
    if (error instanceof TypeError) {
      test.skip(name, () => {});
      return;
    }
  }
  test(name, async () => {
    await testBody(schema);
  });
}
