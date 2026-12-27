import { FileRunStore } from "../../src/runner/file-store.ts";

const [storeRoot, runId] = process.argv.slice(2);
if (!storeRoot || !runId) {
  process.exit(2);
}
const store = new FileRunStore(storeRoot);
const lease = await store.lease(runId, 30_000);
if (!lease) {
  process.stdout.write("blocked");
  process.exit(0);
}
process.stdout.write("held");
await lease.release();
process.exit(0);
