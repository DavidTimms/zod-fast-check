import { Arbitrary } from "fast-check";
import type { input, output } from "zod/v3";
import { filterArbitrary } from "./shared";
import {
  createZod3InputArbitrary,
  isZod3ScalarSchema,
  Zod3Schema,
} from "./zod3";

export {
  ZodFastCheckError,
  ZodFastCheckGenerationError,
  ZodFastCheckUnsupportedSchemaError,
} from "./errors";

type OverrideArbitrary<Input = unknown> =
  | Arbitrary<Input>
  | ((zfc: ZodFastCheck) => Arbitrary<Input>);

class _ZodFastCheck {
  private overrides = new Map<Zod3Schema, OverrideArbitrary>();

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
  inputOf<Schema extends Zod3Schema>(schema: Schema): Arbitrary<input<Schema>> {
    return this.inputWithPath(schema, "");
  }

  private inputWithPath<Schema extends Zod3Schema>(
    schema: Schema,
    path: string
  ): Arbitrary<input<Schema>> {
    return (
      this.findOverride(schema) ??
      createZod3InputArbitrary(schema, path, this.inputWithPath.bind(this))
    );
  }

  /**
   * Creates an arbitrary which will generate valid parsed outputs of
   * the schema.
   */
  outputOf<Schema extends Zod3Schema>(
    schema: Schema
  ): Arbitrary<output<Schema>> {
    const inputArbitrary = this.inputOf(schema);

    if (isZod3ScalarSchema(schema)) {
      return inputArbitrary;
    }

    return filterArbitrary(
      inputArbitrary.map((value) => schema.safeParse(value)),
      (parsed) => parsed.success,
      ""
    ).map((parsed) => parsed.data);
  }

  private findOverride(schema: Zod3Schema): Arbitrary<unknown> | null {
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
  override<Schema extends Zod3Schema>(
    schema: Schema,
    arbitrary: OverrideArbitrary<input<Schema>>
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
