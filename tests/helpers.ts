import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  ZodFastCheckError,
  ZodFastCheckGenerationError,
} from "../src/zod-fast-check";

export function isError(
  errorClass: typeof ZodFastCheckError,
  message?: string
) {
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
export function assertGenerationError(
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

/**
 * Tests which use a type of schema that isn't available in every version of Zod.
 */
export function testIfSchemaSupported<Schema>(
  name: string,
  buildSchema: () => Schema,
  testBody: (schema: Schema) => void | Promise<void>
): void {
  let schema: Schema;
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
    throw error;
  }
  test(name, async () => {
    await testBody(schema);
  });
}
