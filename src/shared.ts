import { Arbitrary } from "fast-check";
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

export function leastCommonMultiple(a: bigint, b: bigint): bigint {
  let [x, y] = [a, b];
  while (y !== BigInt(0)) [x, y] = [y, x % y];
  const product = (a / x) * b;
  return product < BigInt(0) ? -product : product;
}

/**
 * Divides two bigints, rounding towards positive infinity.
 * The divisor must be positive.
 */
export function divideCeil(dividend: bigint, divisor: bigint): bigint {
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
