import { pathToFileURL } from "node:url";

const adapterEntry = process.argv[2];

if (adapterEntry === undefined) {
  throw new Error("claude-launcher requires the claude-agent-acp entry path");
}

// Loaded by file URL because the adapter's package exports hide this module.
const adapterUrl = pathToFileURL(adapterEntry);
const sessionTitlesUrl = new URL("./session-titles.js", adapterUrl);
const sessionTitles = await import(sessionTitlesUrl.href);

sessionTitles.SessionTitles.prototype.canRequest = () => false;

for (const stream of [process.stdin, process.stdout, process.stderr]) {
  stream?.on("error", (error) => {
    if (error?.code === "EPIPE" || error?.code === "ECONNRESET") {
      return;
    }

    throw error;
  });
}

await import(adapterUrl.href);
