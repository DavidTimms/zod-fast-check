import fc, { Arbitrary } from "fast-check";
import { ZodFastCheckGenerationError } from "./errors";

const MIN_SUCCESS_RATE = 0.01;

/**
 * Filters an arbitrary by whether its values are valid, throwing an error if
 * hardly any of them are.
 */
export function filterArbitrary<T>(
  arbitrary: Arbitrary<T>,
  isValid: (value: T) => boolean,
  path: string
): Arbitrary<T> {
  return arbitrary.filter(
    throwIfSuccessRateBelow(
      MIN_SUCCESS_RATE,
      (value): value is typeof value => isValid(value),
      path
    )
  );
}

function throwIfSuccessRateBelow<Value, Refined extends Value>(
  rate: number,
  predicate: (value: Value) => value is Refined,
  path: string
): (value: Value) => value is Refined {
  const MIN_RUNS = 1000;

  let successful = 0;
  let total = 0;

  return (value: Value): value is Refined => {
    const isSuccess = predicate(value);

    total += 1;
    if (isSuccess) successful += 1;

    if (total > MIN_RUNS && successful / total < rate) {
      throw new ZodFastCheckGenerationError(
        "Unable to generate valid values for Zod schema. " +
          `An override is must be provided for the schema at path '${
            path || "."
          }'.`
      );
    }

    return isSuccess;
  };
}

function leastCommonMultiple(a: bigint, b: bigint): bigint {
  let [x, y] = [a, b];
  while (y !== BigInt(0)) [x, y] = [y, x % y];
  const product = (a / x) * b;
  return product < BigInt(0) ? -product : product;
}

/**
 * Divides two bigints, rounding towards positive infinity.
 * The divisor must be positive.
 */
function divideCeil(dividend: bigint, divisor: bigint): bigint {
  // Bigint division truncates towards zero.
  const quotient = dividend / divisor;
  return dividend % divisor > BigInt(0) ? quotient + BigInt(1) : quotient;
}

export function objectFromEntries<Value>(
  entries: Array<[string, Value]>
): Record<string, Value> {
  const object: Record<string, Value> = {};
  for (let i = 0; i < entries.length; i++) {
    const [key, value] = entries[i];
    object[key] = value;
  }
  return object;
}

const ZOD_EMAIL_REGEX =
  /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i;

export function createEmailArb(): Arbitrary<string> {
  return fc.emailAddress().filter((email) => ZOD_EMAIL_REGEX.test(email));
}

export function createEmojiArb(): Arbitrary<string> {
  return fc
    .array(fc.constantFrom("😀", "🎉", "❤️", "👍🏽", "👩‍👩‍👧", "🇬🇧", "☀️"), {
      minLength: 1,
    })
    .map((emojis) => emojis.join(""));
}

/**
 * Creates the length constraints for a collection or string, choosing a
 * sensible maximum if there isn't one.
 */
export function lengthConstraints(
  minLength: number,
  maxLength: number = Infinity
): { minLength: number; maxLength: number } {
  return {
    minLength,
    maxLength: maxLength === Infinity ? 2 * minLength + 10 : maxLength,
  };
}

const stringMatchingCache = new Map<string, Arbitrary<string>>();

/**
 * The same as fc.stringMatching, but reuses the arbitraries, because they can
 * take tens of milliseconds to create.
 */
export function stringMatching(regex: RegExp): Arbitrary<string> {
  const key = String(regex);
  let arbitrary = stringMatchingCache.get(key);
  if (!arbitrary) {
    arbitrary = fc.stringMatching(regex);
    stringMatchingCache.set(key, arbitrary);
  }
  return arbitrary;
}

// Matches regexes which only repeat a single character class, like /^[a-z]+$/.
const REPEATED_CLASS_REGEX = /^\^(\[(?:\\.|[^\]\\])+\]|\\[dDsSwW]|\.)([*+])\$$/;

/**
 * Creates an arbitrary for strings which match a regex. The length is only a
 * hint, so the values still need to be filtered. Returns null if the regex uses
 * features which fast-check does not support, such as lookaheads.
 */
export function createRegexArb(
  regex: RegExp,
  minLength: number,
  maxLength: number
): Arbitrary<string> | null {
  let source = regex.source;

  // Without this, it would be unlikely to generate strings with a specific
  // length from common combinations like regex(/^[a-f0-9]+$/).length(24).
  const repeated = REPEATED_CLASS_REGEX.exec(source);
  if (repeated && (minLength > 0 || maxLength < Infinity)) {
    const [, characterClass, quantifier] = repeated;
    const length = lengthConstraints(
      Math.max(minLength, quantifier === "+" ? 1 : 0),
      maxLength
    );
    if (length.minLength <= length.maxLength) {
      source = `^${characterClass}{${length.minLength},${length.maxLength}}$`;
    }
  }

  try {
    // fast-check does not support these flags, but strings which match without
    // them will also match with them.
    const flags = regex.flags.replace(/[giy]/g, "");
    return stringMatching(new RegExp(source, flags));
  } catch {
    return null;
  }
}

/**
 * Creates an arbitrary for bigints within a range (inclusive), which are
 * multiples of all the given factors.
 */
export function createBigIntArb(
  min: bigint | undefined,
  max: bigint | undefined,
  factors: bigint[]
): Arbitrary<bigint> {
  const multipleOf = factors.reduce(leastCommonMultiple, BigInt(1));

  // Generate a factor and scale it up, rather than filtering, because
  // random bigints are very unlikely to be multiples of a large number.
  const constraints: { min?: bigint; max?: bigint } = {};
  if (min !== undefined) constraints.min = divideCeil(min, multipleOf);
  if (max !== undefined) constraints.max = -divideCeil(-max, multipleOf);

  return fc.bigInt(constraints).map((factor) => factor * multipleOf);
}

/**
 * Creates an arbitrary for valid dates within a range (inclusive), given as
 * timestamps.
 */
export function createDateArb(min: number, max: number): Arbitrary<Date> {
  // fast-check 4 generates invalid dates by default, but Zod rejects them.
  const constraints: { min?: Date; max?: Date; noInvalidDate: boolean } = {
    noInvalidDate: true,
  };
  if (min > -Infinity) constraints.min = new Date(min);
  if (max < Infinity) constraints.max = new Date(max);

  return fc.date(constraints);
}

/**
 * Gets the values of an enum, excluding the reverse mappings from values to
 * names which TypeScript adds to numeric enums.
 */
export const getValidEnumValues = (
  obj: Record<string | number, string | number>
): unknown[] => {
  const validKeys = Object.keys(obj).filter(
    (key) => typeof obj[obj[key]] !== "number"
  );
  const filtered: Record<string, string | number> = {};
  for (const key of validKeys) {
    filtered[key] = obj[key];
  }
  return Object.values(filtered);
};
