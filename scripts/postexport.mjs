// После `next build` (output: "export").
// Next 16 кладёт данные сегментов как  library/__next.library/__PAGE__.txt,
// а клиент при предзагрузке просит     library/__next.library.__PAGE__.txt.
// Кладём копии по второму пути — тогда работает на любом статическом хостинге.
import { readdir, copyFile, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const OUT = path.resolve(process.argv[2] ?? "out");
let made = 0;

async function walk(dir) {
  for (const name of await readdir(dir)) {
    const full = path.join(dir, name);
    if (!(await stat(full)).isDirectory()) continue;
    if (name.startsWith("__next.")) await flatten(full, dir, name);
    else await walk(full);
  }
}

/** Все .txt внутри папки «__next.X» → копии «__next.X.<путь через точки>.txt» рядом с ней. */
async function flatten(segDir, parent, prefix) {
  const files = [];
  const collect = async (d, rel) => {
    for (const n of await readdir(d)) {
      const f = path.join(d, n);
      if ((await stat(f)).isDirectory()) await collect(f, [...rel, n]);
      else if (n.endsWith(".txt")) files.push({ f, rel: [...rel, n] });
    }
  };
  await collect(segDir, []);
  for (const { f, rel } of files) {
    await copyFile(f, path.join(parent, `${prefix}.${rel.join(".")}`));
    made++;
  }
}

await walk(OUT);
console.log(`postexport: создано копий сегментов: ${made}`);

// Список этих данных — в service worker: разделы открываются и без сети.
const payload = [];
async function collect(dir, url) {
  for (const n of await readdir(dir)) {
    if (/^(_next|_not-found|404|admin|fonts|icons|\.)/.test(n)) continue;
    const full = path.join(dir, n);
    if ((await stat(full)).isDirectory()) {
      if (!n.startsWith("__next.")) await collect(full, `${url}${n}/`);
    } else if (n.endsWith(".txt")) payload.push(url + n);
  }
}
await collect(OUT, "/");
const sw = path.join(OUT, "sw.js");
const code = await readFile(sw, "utf8");
if (!code.includes("const PAYLOAD = [];")) throw new Error("sw.js: нет места для списка PAYLOAD");
if (!code.includes('const APP = "";')) throw new Error("sw.js: нет места для номера версии");
const { version } = JSON.parse(await readFile("package.json", "utf8"));
await writeFile(sw, code.replace("const PAYLOAD = [];", `const PAYLOAD = ${JSON.stringify(payload)};`).replace('const APP = "";', `const APP = "${version}";`));
console.log(`postexport: данных страниц для работы без сети: ${payload.length}`);
