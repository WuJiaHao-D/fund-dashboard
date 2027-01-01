import { copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const output = join(process.cwd(), "dist");
await copyFile(join(output, "index.html"), join(output, "404.html"));
await writeFile(join(output, ".nojekyll"), "");
