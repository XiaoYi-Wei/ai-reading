import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

const json = async (file) => JSON.parse(await readFile(file, "utf8"));
const manifest = await json("manifest.json");
const versions = await json("versions.json");
assert.equal(manifest.id, "ai-reading");
assert.equal((await json("package.json")).version, manifest.version);
assert.equal(versions[manifest.version], manifest.minAppVersion);
if (process.env.VERSION) assert.equal(process.env.VERSION, manifest.version);

const files = ["main.js", "manifest.json", "styles.css"];
const zip = unzipSync(await readFile("dist/ai-reading.zip"));
const names = files.map((name) => manifest.id + "/" + name);
assert.deepEqual(Object.keys(zip).sort(), names.slice().sort());
for (const [i, path] of names.entries()) {
  const asset = await readFile("dist/" + path);
  assert.ok(asset.length > 0, path + " is empty");
  assert.ok(
    asset.equals(await readFile(files[i])),
    path + " differs from the build",
  );
  assert.ok(asset.equals(zip[path]), path + " differs from the ZIP");
}
console.log("Verified release", manifest.version);
