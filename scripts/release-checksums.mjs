import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const folder = process.argv[2] ?? "release";
const files = (await readdir(folder, { withFileTypes: true }))
  .filter((entry) => entry.isFile() && /^POE2Planner-[a-zA-Z0-9._-]+\.(exe|dmg|AppImage)$/.test(entry.name))
  .map(({ name }) => name)
  .sort();
if (!files.length) throw new Error("No POE2Planner release artifacts found.");

const lines = [];
for (const name of files) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path.join(folder, name))) hash.update(chunk);
  lines.push(`${hash.digest("hex")}  ${name}`);
}
await writeFile(path.join(folder, "SHA256SUMS.txt"), `${lines.join("\n")}\n`);
