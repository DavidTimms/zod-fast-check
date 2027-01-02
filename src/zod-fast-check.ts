import { Arbitrary } from "fast-check";
import * as z4 from "zod/v4/core";
import { unsupported } from "./errors";
import { filterArbitrary } from "./shared";
import {
  createZod3InputArbitrary,
  isZod3ScalarSchema,
  Zod3Schema,
} from "./zod3";
import { createZod4InputArbitrary, isZod4Schema, Zod4Schema } from "./zod4";

export {
  ZodFastCheckError,
  ZodFastCheckGenerationError,
  ZodFastCheckUnsupportedSchemaError,
} from "./errors";

type UnknownZodSchema = Zod3Schema | Zod4Schema;

type OverrideArbitrary<Input = unknown> =
  | Arbitrary<Input>
  | ((zfc: ZodFastCheck) => Arbitrary<Input>);

class _ZodFastCheck {
  private overrides = new Map<UnknownZodSchema, OverrideArbitrary>();

  private clone(): ZodFastCheck {
    const cloned = new _ZodFastCheck();
    this.overrides.forEach((arbitrary, schema) => {
      cloned.overrides.set(schema, arbitrary);
    });
    return cloned;
  }

  /**
   * Creates an arbitrary which will generate valid inputs to the schema.
   */
  inputOf<Schema extends Zod4Schema>(
    schema: Schema
  ): Arbitrary<z4.input<Schema>>;
  inputOf<Schema extends Zod3Schema>(
    schema: Schema
  ): Arbitrary<Schema["_input"]>;
  inputOf(schema: UnknownZodSchema): Arbitrary<unknown> {
    return this.inputWithPath(schema, "", []);
  }

  private inputWithPath(
    schema: UnknownZodSchema,
    path: string,
    ancestors: UnknownZodSchema[]
  ): Arbitrary<unknown> {
    const override = this.findOverride(schema);

    if (override) {
      return override;
    }

    if (ancestors.includes(schema)) {
      unsupported("Recursive", path);
    }

    const recurse = (child: UnknownZodSchema, childPath: string) =>
      this.inputWithPath(child, childPath, [...ancestors, schema]);

    return isZod4Schema(schema)
      ? createZod4InputArbitrary(schema, path, recurse)
      : createZod3InputArbitrary(schema, path, recurse);
  }

  /**
   * Creates an arbitrary which will generate valid parsed outputs of
   * the schema.
   */
  outputOf<Schema extends Zod4Schema>(
    schema: Schema
  ): Arbitrary<z4.output<Schema>>;
  outputOf<Schema extends Zod3Schema>(
    schema: Schema
  ): Arbitrary<Schema["_output"]>;
  outputOf(schema: UnknownZodSchema): Arbitrary<unknown> {
    const inputArbitrary = this.inputWithPath(schema, "", []);

    if (!isZod4Schema(schema) && isZod3ScalarSchema(schema)) {
      return inputArbitrary;
    }

    const parse = (value: unknown) =>
      isZod4Schema(schema)
        ? z4.safeParse(schema, value)
        : schema.safeParse(value);

    return filterArbitrary(
      inputArbitrary.map(parse),
      (parsed) => parsed.success,
      ""
    ).map((parsed) => parsed.data);
  }

  private findOverride(schema: UnknownZodSchema): Arbitrary<unknown> | null {
    const override = this.overrides.get(schema);

    if (override) {
      return typeof override === "function" ? override(this) : override;
    }

    return null;
  }

  /**
   * Returns a new `ZodFastCheck` instance which will use the provided
   * arbitrary when generating inputs for the given schema.
   */
  override<Schema extends Zod4Schema>(
    schema: Schema,
    arbitrary: OverrideArbitrary<z4.input<Schema>>
  ): ZodFastCheck;
  override<Schema extends Zod3Schema>(
    schema: Schema,
    arbitrary: OverrideArbitrary<Schema["_input"]>
  ): ZodFastCheck;
  override(
    schema: UnknownZodSchema,
    arbitrary: OverrideArbitrary
  ): ZodFastCheck {
    const withOverride = this.clone();
    withOverride.overrides.set(schema, arbitrary);
    return withOverride;
  }
}

export type ZodFastCheck = _ZodFastCheck;

// Wrapper function to allow instantiation without "new"
export function ZodFastCheck(): ZodFastCheck {
  return new _ZodFastCheck();
}

// Reassign the wrapper function's prototype to ensure
// "instanceof" works as expected.
ZodFastCheck.prototype = _ZodFastCheck.prototype;
