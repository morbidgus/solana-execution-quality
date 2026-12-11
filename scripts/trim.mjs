// Copy a JSON response, keeping only the first N items of `data` (if it is an array). Meta kept as-is.
import { readFileSync, writeFileSync } from "node:fs";
const [, , src, dst, n] = process.argv;
const j = JSON.parse(readFileSync(src, "utf8"));
if (Array.isArray(j.data) && n) j.data = j.data.slice(0, Number(n));
writeFileSync(dst, JSON.stringify(j, null, 2) + "\n");
