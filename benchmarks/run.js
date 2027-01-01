// Compares the performance of the local build with a published release, and
// prints the results as Markdown.
//
//   npm run benchmark             # compare with the latest release
//   npm run benchmark -- 0.11.0   # compare with a specific version
//
// Both use the locally installed versions of Zod and fast-check. Slower results
// are marked, but do not cause a failure, because timings are too variable.

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const cases = require("./cases");

const ROUNDS = 5;
// Results are marked if they are slower by both this ratio, and the minimum
// difference for the metric in milliseconds.
const SLOWER_RATIO = 1.3;
const METRICS = [
  { key: "firstConstruct", title: "First construction", minDifference: 3 },
  { key: "construct", title: "Construction", minDifference: 0.05 },
  { key: "generate", title: "Generating 100 values", minDifference: 0.2 },
];
const ZOD_VERSIONS = [
  { name: "Zod 3", module: "zod/v3" },
  { name: "Zod 4", module: "zod/v4" },
];

const root = path.join(__dirname, "..");

/** Downloads a release to where it will resolve our installed dependencies. */
function downloadRelease(version) {
  const directory = path.join(root, "node_modules/.cache/benchmark-baseline");
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  execFileSync(
    "npm",
    ["pack", `zod-fast-check@${version}`, "--pack-destination", directory],
    { cwd: root, stdio: ["ignore", "ignore", "inherit"] }
  );
  const [tarball] = fs.readdirSync(directory);
  execFileSync("tar", ["-xzf", tarball], { cwd: directory });
  return path.join(directory, "package");
}

function measure(libraryPath, zodModule, caseName) {
  const args = [path.join(__dirname, "measure.js"), libraryPath, zodModule];
  return JSON.parse(
    execFileSync(process.execPath, [...args, caseName], { encoding: "utf8" })
  );
}

const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

function summarise(results) {
  const failure = results.find((result) => result.error !== undefined);
  if (failure) return failure;
  const summary = {};
  for (const key of Object.keys(results[0])) {
    summary[key] = median(results.map((result) => result[key]));
  }
  return summary;
}

/** Measures a case for both libraries, alternating which one goes first. */
function compare(baseline, current, caseName) {
  const results = [[], []];
  for (let round = 0; round < ROUNDS; round++) {
    for (const i of round % 2 === 0 ? [0, 1] : [1, 0]) {
      const { library, zodModule } = [baseline, current][i];
      results[i].push(measure(library, zodModule, caseName));
    }
  }
  return results.map(summarise);
}

const formatMs = (ms) => `${ms.toFixed(ms < 1 ? 3 : 1)}ms`;

function formatTime(before, after, { key, minDifference }) {
  if (before.error !== undefined) return formatMs(after[key]);
  const ratio = after[key] / before[key];
  const isSlower =
    ratio > SLOWER_RATIO && after[key] - before[key] > minDifference;
  const change = `${formatMs(before[key])} → ${formatMs(after[key])}`;
  return isSlower ? `⚠️ ${change} (${ratio.toFixed(1)}x)` : change;
}

function formatRow(caseName, before, after) {
  if (after.error !== undefined) {
    const label = before.error === undefined ? "⚠️ now fails" : "not supported";
    return [caseName, label, "", "", ""];
  }
  return [
    before.error === undefined ? caseName : `${caseName} (new)`,
    ...METRICS.map((metric) => formatTime(before, after, metric)),
    before.error === undefined ? `${before.size} → ${after.size}` : after.size,
  ];
}

const printRow = (cells) => console.log(`| ${cells.join(" | ")} |`);

function main() {
  const release = downloadRelease(process.argv[2] || "latest");
  const { version } = require(path.join(release, "package.json"));

  console.log(`## Performance compared with ${version}\n`);
  console.log(
    `Each time is the median of ${ROUNDS} processes. ⚠️ marks results which ` +
      `are more than ${SLOWER_RATIO}x slower, ignoring tiny differences. ` +
      `Size is the median length of the generated values as JSON.`
  );

  for (const zod of ZOD_VERSIONS) {
    // Releases before 0.12.0 only support Zod 3, so for those, compare Zod 4
    // schemas with the equivalent Zod 3 schemas.
    const isSupported =
      measure(release, zod.module, "wide object").error === undefined;
    const baselineZod = isSupported ? zod : ZOD_VERSIONS[0];

    console.log(
      `\n### ${zod.name}${
        isSupported ? "" : ` (compared with ${baselineZod.name} in ${version})`
      }\n`
    );
    printRow(["Schema", ...METRICS.map((metric) => metric.title), "Size"]);
    printRow(["---", "---", "---", "---", "---"]);

    for (const caseName of Object.keys(cases)) {
      const [before, after] = compare(
        { library: release, zodModule: baselineZod.module },
        { library: root, zodModule: zod.module },
        caseName
      );
      printRow(formatRow(caseName, before, after));
    }
  }
}

main();
