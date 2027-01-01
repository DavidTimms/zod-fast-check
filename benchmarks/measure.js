// Measures a single case, and prints the results as JSON. This runs in its own
// process, so that cases can't affect each other through caches or the JIT.

const { performance } = require("perf_hooks");
const fc = require("fast-check");
const cases = require("./cases");

const [, , libraryPath, zodModule, caseName] = process.argv;
const { ZodFastCheck } = require(libraryPath);
const { z } = require(zodModule);

const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

function time(fn) {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

/** Finds the median time for a function, after warming it up. */
function benchmark(fn, duration) {
  fn();
  const times = [];
  const end = performance.now() + duration;
  while (times.length < 3 || performance.now() < end) times.push(time(fn));
  return median(times);
}

function measure() {
  const schema = cases[caseName](z);
  const construct = () => ZodFastCheck().outputOf(schema);

  const firstConstruct = time(construct);
  const arbitrary = construct();
  // The seed is fixed so that every run does the same work.
  const sample = () => fc.sample(arbitrary, { seed: 1, numRuns: 100 });
  const sizes = sample().map((value) => JSON.stringify(value).length);

  return {
    firstConstruct,
    construct: benchmark(construct, 10),
    generate: benchmark(sample, 40),
    size: median(sizes),
  };
}

let result;
try {
  result = measure();
} catch (error) {
  result = { error: String(error.message) };
}
console.log(JSON.stringify(result));
