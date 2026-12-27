export const REQUIRED_CONSUMER_PEERS = [
  "@anthropic-ai/sdk",
  "@modelcontextprotocol/sdk",
];

/**
 * @param {object} lock package-lock.json
 * @returns {Set<string>}
 */
export function listLockfilePackageNames(lock) {
  const names = new Set();
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    if (!key || key === "") {
      continue;
    }
    const name =
      typeof entry === "object" && entry && "name" in entry && entry.name
        ? String(entry.name)
        : key
            .replace(/^node_modules\//, "")
            .split("node_modules/")
            .pop();
    if (name) {
      names.add(name);
    }
  }
  return names;
}

/**
 * @param {Set<string>} packageNames
 * @returns {string[]}
 */
export function missingConsumerPeers(packageNames) {
  return REQUIRED_CONSUMER_PEERS.filter((name) => !packageNames.has(name));
}
