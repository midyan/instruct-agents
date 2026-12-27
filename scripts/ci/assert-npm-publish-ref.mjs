#!/usr/bin/env node
/**
 * Validates refs allowed to publish @yannunes/instruct-agents (trusted publishing gate).
 *
 * Usage:
 *   node scripts/ci/assert-npm-publish-ref.mjs --ref v1.2.3
 *   node scripts/ci/assert-npm-publish-ref.mjs --ref refs/tags/v1.2.3
 */

import { readFileSync } from "node:fs";
import { runCommand } from "./run-command.mjs";

const args = parseArgs(process.argv.slice(2));
const rawRef = args.ref;
if (!rawRef) {
  console.error("Missing required --ref");
  process.exit(2);
}

const tag = normalizeTag(rawRef);
if (!tag) {
  fail(
    `Ref must be an annotated version tag v* (got ${JSON.stringify(rawRef)})`,
  );
}

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const expectedTag = `v${pkg.version}`;
if (tag !== expectedTag) {
  fail(
    `Tag ${tag} does not match package.json version ${pkg.version} (expected ${expectedTag})`,
  );
}

const commit = (
  await runCommand({
    command: "git",
    args: ["rev-parse", `${tag}^{commit}`],
  })
).stdout.trim();

const onMain = await isAncestorOfMain(commit);
if (!onMain) {
  fail(`Tag ${tag} (${commit.slice(0, 7)}) is not on branch main`);
}

console.log(`Publish ref OK: ${tag} -> ${commit} (package ${pkg.version})`);

/**
 * @param {string} message
 */
function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

/**
 * @param {string} ref
 * @returns {string | null}
 */
function normalizeTag(ref) {
  if (/^v\d+\.\d+\.\d+(-[\w.]+)?$/.test(ref)) {
    return ref;
  }
  const tagMatch = ref.match(/^refs\/tags\/(v\d+\.\d+\.\d+(-[\w.]+)?)$/);
  if (tagMatch) {
    return tagMatch[1];
  }
  if (/^refs\/heads\//.test(ref) || /^[0-9a-f]{7,40}$/i.test(ref)) {
    return null;
  }
  return null;
}

/**
 * @param {string[]} argv
 */
function parseArgs(argv) {
  /** @type {{ ref?: string }} */
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--ref") {
      out.ref = argv[++i];
    }
  }
  return out;
}

/**
 * @param {string} commit
 */
async function isAncestorOfMain(commit) {
  await runCommand({
    command: "git",
    args: ["fetch", "origin", "main", "--depth", "1"],
  }).catch(() => undefined);

  const mainTip = (
    await runCommand({
      command: "git",
      args: ["rev-parse", "origin/main"],
    })
  ).stdout.trim();

  const mergeBase = (
    await runCommand({
      command: "git",
      args: ["merge-base", commit, mainTip],
    })
  ).stdout.trim();

  return mergeBase === commit;
}
