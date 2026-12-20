// Выложить новую версию одной командой:  npm run release -- "что изменилось"
//   --dry      всё проверить, но ничего не отправлять
//   --no-test  без автопроверок (их только что прогнали)
// Порядок: проверки → секреты → сборка → автопроверки → сайт (Vercel) → коммит и GitHub → сверка сайта.
// Нужны .vercel/ (создаёт `npx vercel link`) и вход в Vercel и GitHub на этом компьютере.
import { execFileSync, execSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { connect } from "node:net";

const SITE = "https://music-player-gamma-sooty.vercel.app";
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const message = args.filter((a) => !a.startsWith("--")).join(" ").trim();
const step = (t) => console.log(`\n— ${t}`);
const stop = (t) => {
  console.error(`\nСтоп: ${t}`);
  process.exit(1);
};
const sh = (cmd, cwd) => execSync(cmd, { stdio: "inherit", cwd });
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
const read = (f) => readFileSync(f, "utf8");

step("Готово ли к выкладке");
const changed = git("status", "--porcelain").trim();
if (changed && !message) stop('напишите, что изменилось: npm run release -- "текст"');
if (git("branch", "--show-current").trim() !== "main") stop("выкладываем только с ветки main");
if (!existsSync(".vercel/project.json")) stop("сайт не привязан: npx vercel link");
const busy = await new Promise((ok) => {
  const s = connect(3000, "127.0.0.1", () => (s.destroy(), ok(true)));
  s.on("error", () => ok(false));
});
if (busy) stop("запущен npm run dev — остановите его, он мешает сборке");
const version = JSON.parse(read("package.json")).version;
if (read("lib/changelog.ts").match(/version: "([\d.]+)"/)[1] !== version) stop("в package.json и lib/changelog.ts разные версии");
const worker = (s) => s.match(/lira-v\d+/)?.[0];
/** Сеть иногда обрывается на полуслове — это ещё не поломка сайта */
const online = async (path) => {
  for (let i = 0; ; i++) {
    try {
      return await fetch(`${SITE}/${path}?${Date.now()}`);
    } catch (e) {
      if (i === 4) stop(`сайт не отвечает: ${e.message}`);
      await new Promise((ok) => setTimeout(ok, 3000));
    }
  }
};
if (worker(await (await online("sw.js")).text()) === worker(read("public/sw.js"))) stop("поднимите VERSION в public/sw.js, иначе установленные приложения не обновятся");

step("Секреты");
git("add", "-A");
const secrets = existsSync(".env.local")
  ? [...read(".env.local").matchAll(/^\s*(\w+)\s*=\s*(.+?)\s*$/gm)].filter((m) => !m[1].startsWith("NEXT_PUBLIC")).map((m) => m[2].replace(/^["']|["']$/g, "")).filter((v) => v.length > 5)
  : [];
// смотрим только добавленное: и ещё не закоммиченное, и ещё не отправленное
const added = (git("diff", "--cached") + git("log", "-p", "--format=%B", "origin/main..HEAD")).split("\n").filter((l) => !l.startsWith("-")).join("\n");
if (secrets.some((v) => added.includes(v)) || /sbp_\w{20}|gh[pousr]_\w{30}|sb_secret_\w{10}/.test(added)) stop("в изменениях есть пароль или ключ");
const mail = git("config", "user.email").trim();
if (/[\w.+-]+@(gmail|yandex|mail|outlook|icloud)\.\w+/i.test(added) || (mail && !mail.includes("noreply") && added.includes(mail))) stop("в изменениях есть адрес почты");
console.log("чисто");

step("Код и сборка");
sh("npx tsc --noEmit -p .");
sh("npx eslint .");
sh("npm run build");
if (!args.includes("--no-test")) {
  step("Автопроверки");
  sh("npm test");
}
if (dry) {
  console.log(`\nВсё готово к выкладке ${version}. Ничего не отправлено (--dry).`);
  process.exit(0);
}

step("Сайт");
rmSync("out/.vercel", { recursive: true, force: true });
cpSync(".vercel", "out/.vercel", { recursive: true });
sh("npx --yes vercel@latest deploy --prod --yes", "out");

step("GitHub");
if (changed) execFileSync("git", ["commit", "-q", "-m", message], { stdio: "inherit" });
sh("git push origin main");

step("Сверка");
if (worker(await (await online("sw.js")).text()) !== worker(read("public/sw.js"))) stop("на сайте пока старая версия — проверьте Vercel");
for (const p of ["", "library/", "playlists/", "settings/", "receive/"]) {
  const r = await online(p);
  if (!r.ok) stop(`страница /${p} отвечает ${r.status}`);
}
console.log(`Выложено: ${version}, ${SITE}`);
