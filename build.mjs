import { build } from "esbuild";
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { zipSync } from "fflate";

const dir = "dist/ai-reading";
await mkdir(dir, { recursive: true });
const plugin = {
  entryPoints: ["src/main.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "es2022",
  external: ["obsidian"],
};
await build({
  ...plugin,
  define: { __DEFAULT_LANGUAGE__: JSON.stringify("en") },
  outfile: dir + "/main.js",
});
const files = {};
for (const name of ["manifest.json", "styles.css", "main.js"]) {
  if (name !== "main.js") await copyFile(name, dir + "/" + name);
  files["ai-reading/" + name] = await readFile(dir + "/" + name);
}
await copyFile(dir + "/main.js", "main.js");
await writeFile("dist/ai-reading.zip", zipSync(files));
const chinese = await build({
  ...plugin,
  define: { __DEFAULT_LANGUAGE__: JSON.stringify("zh-CN") },
  write: false,
});
await writeFile(
  "dist/ai-reading-zh-CN.zip",
  zipSync({ ...files, "ai-reading/main.js": chinese.outputFiles[0].contents }),
);
const demo = await build({
  entryPoints: ["demo/index.ts"],
  bundle: true,
  write: false,
  target: "es2022",
});
const html = (await readFile("demo/template.html", "utf8"))
  .replace("/*panel*/", () => files["ai-reading/styles.css"].toString())
  .replace("/*bundle*/", () => demo.outputFiles[0].text);
await writeFile("dist/交互样例.html", html);
