// Test de bout en bout : pilote la VRAIE application (tauri-driver, protocole WebDriver) avec des
// fichiers jetables, et vérifie le résultat sur le disque, dans le registre et dans la Corbeille.
// Windows (msedgedriver) et Linux (WebKitWebDriver). Pas de dépendance npm.
//
// DANGER : lance de vrais nettoyages du dossier temporaire. Refusé hors CI.
//   APP_BIN=… NATIVE_DRIVER=… node tests/e2e/run.mjs

import http from "node:http";
import zlib from "node:zlib";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

if (process.env.CI !== "true") {
  console.error("Refus : ce test nettoie réellement le dossier temporaire. À lancer en CI seulement.");
  process.exit(2);
}
const WIN = process.platform === "win32";
const OUT = path.resolve("e2e-out");
fs.mkdirSync(OUT, { recursive: true });
const BASE = "http://127.0.0.1:4444";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};

// ---------------------------------------------------------------- WebDriver

// Linux : tauri-driver lance l'application. Windows : msedgedriver n'arrive pas à la lancer lui-même
// (« DevToolsActivePort file doesn't exist », run 50308257491) ; on la lance avec un port de débogage
// et on s'y attache, méthode documentée par Microsoft pour WebView2.
const DEBUG = "127.0.0.1:9222";
const log = fs.openSync(path.join(OUT, "driver.log"), "w");
const driver = WIN
  ? spawn(process.env.NATIVE_DRIVER, ["--port=4444"], { stdio: ["ignore", log, log] })
  : spawn(process.env.TAURI_DRIVER ?? "tauri-driver", ["--native-driver", process.env.NATIVE_DRIVER], { stdio: ["ignore", log, "inherit"] });
driver.on("error", (e) => console.error("pilote non lancé :", e.message));
let session = null;
let app = null;

/** Windows : lance l'application installée et attend son port de débogage. */
async function launch() {
  // Port de débogage : posé par la stratégie machine de WebView2 dans `ci.yml`.
  app = spawn(process.env.APP_BIN, [], { stdio: ["ignore", log, log] });
  app.on("error", (e) => console.error("application non lancée :", e.message));
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`http://${DEBUG}/json/list`).catch(() => null);
    const pages = r?.ok ? await r.json() : [];
    if (pages.some((p) => p.type === "page")) return;
    await sleep(500);
  }
  const seen = ps("Get-CimInstance Win32_Process -Filter \"Name like '%webview2%' or Name like '%cleanpeak%'\" | ForEach-Object { $_.Name + ' :: ' + $_.CommandLine }");
  fs.writeFileSync(path.join(OUT, "processus.txt"), seen);
  throw new Error(`port de débogage fermé (application ${app.exitCode === null ? "lancée" : `arrêtée, code ${app.exitCode}`})`);
}

async function wd(method, url, body) {
  const r = await fetch(BASE + url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${j.value?.error} : ${j.value?.message}`.slice(0, 600));
  return j.value;
}

async function open() {
  if (WIN) await launch();
  const caps = WIN
    ? { browserName: "webview2", "ms:edgeOptions": { debuggerAddress: DEBUG } }
    : { browserName: "wry", "tauri:options": { application: process.env.APP_BIN } };
  for (let i = 0; ; i++) {
    try {
      const v = await wd("POST", "/session", {
        capabilities: { alwaysMatch: caps },
      });
      session = v.sessionId;
      break;
    } catch (e) {
      if (i >= 4) throw e;
      await sleep(1000);
    }
  }
  await wd("POST", `/session/${session}/timeouts`, { script: 80_000 });
  // Premier lancement : le film d'ouverture joue, on le passe comme un utilisateur.
  await until("la barre latérale", "document.querySelector('.cm-film button')?.click(); return !!document.querySelector('.cp-side')", [], 20_000);
  await js("window.__errs = []; addEventListener('error', e => __errs.push(String(e.message))); addEventListener('unhandledrejection', e => __errs.push(String(e.reason && e.reason.message || e.reason)));");
}
async function close() {
  if (session) await wd("DELETE", `/session/${session}`).catch((e) => console.log("fermeture :", e.message));
  session = null;
  if (app && app.exitCode === null) {
    // Fermeture normale (comme la croix), puis forcée si elle ne suffit pas.
    for (const force of [[], ["/F", "/T"]]) {
      try {
        execFileSync("taskkill", ["/PID", String(app.pid), ...force], { stdio: "ignore" });
      } catch {
        console.log(`taskkill ${force.join(" ")} : sans effet`);
      }
      for (let i = 0; i < 20 && app.exitCode === null && app.signalCode === null; i++) await sleep(250);
      if (app.exitCode !== null || app.signalCode !== null) break;
    }
  }
  app = null;
  await sleep(1500);
}

const js = (script, args = []) => wd("POST", `/session/${session}/execute/sync`, { script, args });

/** Commande IPC réelle ; rejette avec le code d'erreur du moteur. */
async function invoke(cmd, args = {}) {
  const r = await wd("POST", `/session/${session}/execute/async`, {
    script: `const done = arguments[arguments.length - 1];
      window.__TAURI_INTERNALS__.invoke(arguments[0], arguments[1]).then(
        v => done({ ok: true, v: v === undefined ? null : v }),
        e => done({ ok: false, code: e && e.code, message: e && e.message || String(e) }));`,
    args: [cmd, args],
  });
  if (r.ok) return r.v;
  throw Object.assign(new Error(`${cmd} → ${r.code} : ${r.message}`), { code: r.code });
}
async function refused(cmd, args, code) {
  try {
    await invoke(cmd, args);
  } catch (e) {
    assert(!code || e.code === code, `code attendu ${code}, reçu : ${e.message}`);
    return;
  }
  throw new Error(`${cmd} aurait dû être refusé`);
}
async function until(what, script, args = [], ms = 15_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await js(script, args);
    if (v) return v;
    if (Date.now() > end) {
      const txt = await js("return document.querySelector('.cp-main')?.innerText.slice(0, 500) ?? ''");
      throw new Error(`délai dépassé : ${what}. À l'écran : ${txt.replace(/\s+/g, " ")}`);
    }
    await sleep(200);
  }
}
// La vue sortante reste montée (inerte) pendant le fondu : on l'ignore.
const VIEW = ".cp-view:not(.cp-view-out)";
const seen = (text, ms) =>
  until(`« ${text} »`, `return [...document.querySelectorAll("${VIEW}")].some(v => v.innerText.includes(arguments[0]))`, [text], ms);
const click = (text, scope = `${VIEW}, .cm-titlebar, dialog`) =>
  until(
    `bouton « ${text} »`,
    `const b = [...document.querySelectorAll(arguments[1])].flatMap(s => [...s.querySelectorAll("button")])
       .find(b => !b.disabled && !b.closest("[inert]") && (b.textContent.trim() === arguments[0] || b.getAttribute("aria-label") === arguments[0]));
     if (b) b.click(); return !!b;`,
    [text, scope],
  );
/** Case d'une ligne du gestionnaire, par le début de son nom accessible. */
const tick = (label) =>
  until(
    `case « ${label} »`,
    `const c = [...document.querySelectorAll("${VIEW} .mg input[type=checkbox]")].find(x => !x.disabled && x.getAttribute("aria-label")?.startsWith(arguments[0])); if (c) c.click(); return !!c;`,
    [label],
  );
const unfold = () => js(`document.querySelectorAll('${VIEW} .mg-fold[aria-expanded=false]').forEach(b => b.click())`);
const nav = async (text) => {
  await click(text, ".cp-side");
  await sleep(700);
};
/** Outil de la barre de titre (Quarantaine, Surveillance, Réglages). */
const tool = async (label) => {
  await click(label, ".cm-tools");
  await sleep(700);
};
async function shot(name) {
  const b64 = await wd("GET", `/session/${session}/screenshot`);
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(b64, "base64"));
}

// ---------------------------------------------------------------- scénarios

const results = [];
async function test(name, f) {
  const t0 = Date.now();
  try {
    const note = await f();
    results.push({ name, ok: true, note: note ?? "", ms: Date.now() - t0 });
    console.log(`OK     ${name}${note ? ` — ${note}` : ""}`);
  } catch (e) {
    results.push({ name, ok: false, note: e.message, ms: Date.now() - t0 });
    console.log(`ÉCHEC  ${name} — ${e.message}`);
    if (session) await shot(`echec-${results.length}`).catch((x) => console.log("capture impossible :", x.message));
  }
}

const ps = (script) =>
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", timeout: 40_000 }).trim();

const tag = `cp-e2e-${process.pid}`;
const tmp = path.join(os.tmpdir(), tag);
/** Fichier jetable vieux de 30 jours (la règle « fichiers temporaires » exige 7 jours). */
function seed(name) {
  fs.mkdirSync(tmp, { recursive: true });
  const p = path.join(tmp, name);
  fs.writeFileSync(p, `contenu de ${name}`.padEnd(5000, "."));
  const old = new Date(Date.now() - 30 * 86_400_000);
  fs.utimesSync(p, old, old);
  return p;
}
/** Commande longue, suivie depuis la page : `invoke` a un délai trop court. */
const long = async (cmd, args, what, ms) => {
  await js("window.__c = null; window.__TAURI_INTERNALS__.invoke(arguments[0], arguments[1]).then(v => window.__c = { v }, e => window.__c = { err: e && e.message || String(e) })", [cmd, args]);
  const r = await until(what, "return window.__c", [], ms);
  if (r.err) throw new Error(`${cmd} → ${r.err}`);
  return r.v;
};

/** PNG de synthèse (dégradé, disque, grain) ; `shift` décale un peu le sujet. */
function photo(seed, shift, w = 600, h = 450) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [u, v] = [(x * 400) / w, (y * 400) / w];
      const inside = (u - (100 + seed * 90 + shift)) ** 2 + (v - (80 + seed * 50)) ** 2 < 3600;
      const c = Math.min(255, Math.floor((inside ? 200 : u / 3) + ((x * 7919 + y * 104729 + ((x * y) % 97)) % 23)));
      raw.set([c, Math.floor(c / (1 + seed)), 255 - c], y * (w * 3 + 1) + 1 + x * 3);
    }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  // Niveau 1 : le fichier dépasse la taille minimale de la recherche.
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw, { level: 1 })), chunk("IEND", Buffer.alloc(0))]);
}
/** Analyse, puis nettoie le SEUL fichier `name`. */
async function cleanOne(name, mode) {
  const r = await invoke("scan_start");
  const c = r.candidates.filter((x) => x.display_path.endsWith(name));
  assert(c.length === 1, `${name} : ${c.length} candidat(s) sur ${r.candidates.length}`);
  const out = await invoke("cleanup_execute", { sessionId: r.session_id, ids: [c[0].id], mode });
  assert(out.moved === 1, `non traité : ${JSON.stringify(out)}`);
  return out;
}

const big = path.join(os.homedir(), `${tag}-gros.bin`);

async function common() {
  await test("Démarrage, langue et thème depuis Réglages", async () => {
    const i = await invoke("app_info");
    assert(!i.engine_error, i.engine_error);
    await js("document.querySelectorAll('.cm-tools button')[2].click()");
    await click("Français");
    await seen("Réglages");
    await click("English");
    await seen("Settings");
    await click("Français");
    await click("Claire");
    await until("thème clair", "return document.documentElement.dataset.theme === 'light'");
    await click("Sombre");
    await shot("reglages");
    return `version ${i.version}, système ${i.capabilities.os}`;
  });

  await test("Assistant : IA locale jointe sur ce PC, modèle distant refusé, réponse au fil de l'eau, arrêt", async () => {
    const before = await invoke("ai_status");
    assert(!before.sources.some((e) => e.id === "ollama" && e.state === "ready"), "un Ollama tourne déjà ici");
    // Faux Ollama : seul le modèle est factice ; la liaison est celle de l'application installée.
    const asked = [];
    let auth;
    const server = http.createServer((q, r) => {
      let body = "";
      q.on("data", (d) => (body += d));
      q.on("end", async () => {
        const line = (o) => r.write(`${JSON.stringify(o)}\n`);
        if (q.url === "/api/tags") return r.end(JSON.stringify({ models: [{ name: "essai:1b", size: 5 }, { name: "loin:cloud", size: 0 }, { name: "ailleurs:1", remote_host: "https://ollama.com" }] }));
        if (q.url === "/v1/models") {
          auth = q.headers.authorization;
          return r.end(JSON.stringify({ data: [{ id: "m" }] }));
        }
        if (q.url !== "/api/chat") return r.writeHead(404).end("{}");
        asked.push(JSON.parse(body));
        line({ message: { content: "Tout va " } });
        if (body.includes("sans fin")) return;
        await sleep(300);
        line({ message: { content: "bien. [[cleanup]]" } });
        r.end(`${JSON.stringify({ done: true, done_reason: "stop", message: { content: "" } })}\n`);
      });
    });
    await new Promise((ok, no) => server.once("error", no).listen(11434, "127.0.0.1", ok));
    try {
      const st = await invoke("ai_status");
      const models = st.sources.find((e) => e.id === "ollama")?.models;
      assert(models?.length === 1 && models[0].id === "essai:1b", JSON.stringify(st));
      const ask = (run, content, model = "essai:1b") => ({ request: { run, provider: "ollama", model, messages: [{ role: "user", content }] } });
      const r = await invoke("ai_chat", ask(1, "Bonjour"));
      assert(r.text === "Tout va bien. [[cleanup]]" && !r.stopped && !r.cut, JSON.stringify(r));
      assert(asked[0].think === false && asked[0].messages[0].content === "Bonjour", JSON.stringify(asked[0]));
      await refused("ai_chat", ask(2, "Bonjour", "ailleurs:1"), "ai_missing");
      await refused("ai_connect", { provider: "custom", key: "k", url: "http://exemple.fr" }, "ai_address");
      const own = await invoke("ai_connect", { provider: "custom", key: "cle-e2e", url: "http://127.0.0.1:11434" });
      assert(own.saved && own.url === "http://127.0.0.1:11434/v1" && auth === "Bearer cle-e2e" && !JSON.stringify(own).includes("cle-e2e"), JSON.stringify(own));
      if (WIN) assert(ps("cmdkey /list").includes("CleanPeak/ia/custom"), "clé absente du coffre de Windows");
      await invoke("ai_forget", { provider: "custom" });
      if (WIN) assert(!ps("cmdkey /list").includes("CleanPeak/ia/custom"), "clé encore dans le coffre");
      await refused("ai_chat", { request: { run: 4, provider: "custom", model: "m", messages: [{ role: "user", content: "a" }] } }, "ai_key");
      await refused("ai_pull", { model: "inconnu" }, "ai_missing");
      await js("window.__ai = null; window.__TAURI_INTERNALS__.invoke('ai_chat', arguments[0]).then(v => window.__ai = v, e => window.__ai = { err: e.message })", [ask(3, "sans fin")]);
      await sleep(1200);
      await invoke("ai_cancel");
      const cut = await until("l'arrêt de la réponse", "return window.__ai", [], 5_000);
      assert(cut.stopped && cut.text === "Tout va", JSON.stringify(cut));
      // Le même échange par l'écran : question proposée, réponse écrite, lien vers le module, choix de l'IA.
      await nav("Assistant");
      await until("première question", `const b = document.querySelector("${VIEW} .ai-questions button:not(:disabled)"); if (b) b.click(); return !!b`, [], 60_000);
      await seen("Tout va bien.");
      const link = await until("réponse finie", `return [...document.querySelectorAll("${VIEW} .ai-feed button")].some(b => b.textContent.trim() === "Nettoyage")`);
      assert(link && asked.at(-1).messages[0].role === "system", JSON.stringify(asked.at(-1)).slice(0, 300));
      await shot("assistant-chat");
      await js(`document.querySelector("${VIEW} .ai-model button").click()`);
      await click("Choisir votre IA");
      await until("fenêtre des IA", `return document.querySelectorAll("dialog .ai-picker nav button").length === 4`);
      await shot("assistant-ia");
      await click("Fermer", "dialog");
      await click("Nouvelle conversation");
      return `conseillé pour cette machine : ${st.suggested?.id ?? "aucun"}`;
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
  await test("VPN : inventaire réel, refus des entrées inconnues et navigation Protection", async () => {
    const rows = await invoke("vpn_list");
    assert(rows.length === 12 && new Set(rows.map(p => p.id)).size === 12, JSON.stringify(rows));
    const dir = path.join(OUT, "vpn"); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "inventaire.json"), JSON.stringify(rows, null, 2));
    for (const name of ["vpn_status", "vpn_locations", "vpn_connect", "vpn_disconnect", "vpn_open"]) {
      await refused(name, { id: "../../cmd.exe", location: "--help" });
    }
    for (const p of rows) {
      if (p.level === "absent") {
        await refused("vpn_connect", { id: p.id });
        await refused("vpn_disconnect", { id: p.id });
        await refused("vpn_open", { id: p.id });
      }
      await refused("vpn_locations", { id: p.id, parent: "pays-inconnu" });
      await refused("vpn_connect", { id: p.id, location: "emplacement-inconnu" });
      await refused("vpn_disconnect", { id: p.id, location: "emplacement-inconnu" });
    }
    await nav("Protection");
    await click("VPN", ".cp-side");
    await seen("VPN");
    await until("inventaire visible", `return !!document.querySelector("${VIEW} .vpn-provider")`);
    if (rows.every(p => p.level === "absent")) {
      await seen("Aucun VPN installé détecté");
      assert(await js(`return document.querySelector("${VIEW} .vpn-start button").disabled`), "Démarrer doit être inactif");
    }
    await js(`document.querySelector("${VIEW} .vpn-provider").click()`);
    await until("sélecteur de fournisseurs", `return document.querySelectorAll("dialog.vpn-sheet .vpn-options button").length === 12`);
    assert(await js(`return [...document.querySelectorAll("dialog.vpn-sheet .vpn-options button")].filter(b => b.disabled).length`) === rows.filter(p => p.level === "absent").length, "fournisseurs absents désactivés");
    await shot("vpn/fournisseurs");
    await js(`document.querySelector("dialog.vpn-sheet header button").click()`);
    await shot("vpn/ecran");
    await click("Tableau de bord", ".cp-side");
    await until("Moonlock sans analyse préalable", `return !!document.querySelector("${VIEW} .ml-dash")`, [], 30000);
    await nav("Protection");
    await nav("Entretien intelligent");
    assert(await js(`return document.querySelector("#protection-tools").getAttribute("aria-hidden") === "true"`), "sous-menu replié");
    return rows.map(p => p.name + "=" + p.level).join(", ");
  });

  await test("Règles et purge automatique : enregistrées, valeurs interdites refusées", async () => {
    await invoke("rule_set_enabled", { ruleId: "user_crash_dumps", enabled: false });
    await invoke("auto_purge_set", { days: 14 });
    assert(await invoke("explorer_take") === null, "demande Explorateur inattendue");
    await refused("explorer_set", {verb: "invalid", enabled: true, french: true});
    const s = await invoke("settings_get");
    assert(s.disabled_rules.includes("user_crash_dumps") && s.auto_purge_days === 14, JSON.stringify(s));
    await refused("auto_purge_set", { days: 0 }, "invalid");
    await refused("rule_set_enabled", { ruleId: "inconnue", enabled: false }, "invalid");
    await refused("exclusion_remove", { path: "/inconnu" }, "invalid");
  });

  await test("Surveillance : processeur, mémoire, disque système", async () => {
    await tool("Surveillance");
    await until("une mesure du processeur", `return /\\d+ %/.test(document.querySelector("${VIEW} .stat-value")?.innerText ?? "")`);
    const s = await invoke("system_snapshot");
    assert(s.memory_total > 0 && s.memory_used > 0, "mémoire absente");
    assert(s.disks.some((d) => d.is_system && d.total > 0), `disque système absent : ${JSON.stringify(s.disks)}`);
    await shot("surveillance");
    return `${s.os_name}, ${s.disks.length} disque(s), batterie ${s.battery ? "oui" : "non"}`;
  });

  fs.closeSync(fs.openSync(big, "w"));
  fs.truncateSync(big, 3 * 2 ** 30);
  for (const [entry, id] of [
    ["Télescope", "telescope"],
    ["Mes fichiers inutiles", "fichiers"],
  ]) {
    await test(`${entry} : analyse réelle du dossier personnel`, async () => {
      await nav(entry);
      await click("Analyser");
      await until("les résultats", `return !!document.querySelector("${VIEW} :is(.lb, .sl)")`, [], 80_000);
      await shot(`${id}-resultats`);
      if (id === "fichiers") {
        await click("Examiner les plus gros");
        await seen(path.basename(big));
        await shot(`${id}-examen`);
        await click("Retour");
      } else {
        const l = await invoke("storage_level", { id: 0 });
        assert(l.children.length > 0, "aucun dossier");
        const sum = l.children.reduce((a, c) => a + c.size, 0) + l.own_files_bytes;
        assert(sum === l.crumbs[0].size, "la somme des dossiers ne fait pas le total");
        await seen(l.children[0].name);
        const deep = l.children.find((c) => c.has_children);
        await until("la bulle", `const b = [...document.querySelectorAll(".sl-list li > button")].find(x => x.innerText.includes(arguments[0])); if (b) { b.click(); } return !!b;`, [deep.name]);
        await click("Ouvrir");
        await until("le sous-dossier", "return document.querySelectorAll('.sl-crumbs span').length === 2");
        await shot(`${id}-sous-dossier`);
      }
      if (id === "telescope") {
        await until("la date du relevé", "const d = document.querySelector('[data-analysed-at]'); if (d) window.__lensDate = d.dataset.analysedAt; return !!d");
      }
    });
  }
  await test("Mémoire de Télescope après un passage par Mes fichiers inutiles", async () => {
    await nav("Télescope");
    assert(await js(`return document.querySelectorAll("${VIEW} .sl-crumbs span").length === 2 &&
      document.querySelector("[data-analysed-at]")?.dataset.analysedAt === window.__lensDate`), "nouvelle analyse ou sous-dossier oublié");
    await shot("telescope-repris");
  });
  await test("Télescope : un fichier du dossier ouvert part à la Corbeille, les autres restent", async () => {
    const dir = path.join(os.homedir(), `Tri ${tag}`);
    fs.mkdirSync(dir);
    for (const n of ["a-jeter.bin", "a-garder.bin"]) fs.writeFileSync(path.join(dir, n), Buffer.alloc(200_000, 1));
    const sum = await invoke("storage_scan", { target: "home" });
    const node = (await invoke("storage_level", { id: 0 })).children.find((c) => c.name === `Tri ${tag}`);
    const l = await invoke("storage_folder_files", { scanId: sum.scan_id, id: node.id });
    assert(l.files.length === 2 && !l.partial, JSON.stringify(l));
    const out = l.files.find((f) => f.name === "a-jeter.bin");
    if (WIN) {
      assert(out.removable, "non retirable");
      const r = await invoke("personal_trash", { source: "largest", scanId: sum.scan_id, ids: [out.id] });
      assert(r.gone.length === 1 && r.outcome.moved === 1, JSON.stringify(r));
      assert(!fs.existsSync(path.join(dir, out.name)) && fs.existsSync(path.join(dir, "a-garder.bin")), "mauvais fichier");
    }
    await refused("storage_folder_files", { scanId: "autre", id: node.id }, "plan_invalid");
    await refused("storage_folder_files", { scanId: sum.scan_id, id: 4_000_000_000 }, "invalid");
  });
  await test("Stockage : arrêt pendant l'analyse, puis nouvelle analyse possible", async () => {
    await js("window.__p = window.__TAURI_INTERNALS__.invoke('storage_scan', { target: 'home' }).then(v => window.__r = v, e => window.__r = { err: e })");
    await invoke("storage_cancel");
    const r = await until("la fin de l'analyse", "return window.__r", [], 60_000);
    assert(!r.err, JSON.stringify(r));
    assert((await invoke("storage_scan", { target: "home" })).total_bytes > 0, "seconde analyse vide");
    return r.cancelled ? "arrêtée en cours" : "terminée avant l'arrêt";
  });

  await test("Barre latérale : analyse quittée en cours signalée, puis non vue, puis vue", async () => {
    const dot = (kind) => `return !!document.querySelector('.cp-item[title="Mes fichiers inutiles"] .cp-dot.cm-badge-${kind}')`;
    await nav("Mes fichiers inutiles");
    await click("Recommencer");
    await click("Nettoyage", ".cp-side");
    await until("la pastille « en cours »", `${dot("progress")} && !document.querySelector('.cp-item[title="Mes fichiers inutiles"]').classList.contains("active")`);
    await shot("pastille-en-cours");
    await until("la pastille « non vu »", dot("unseen"), [], 90_000);
    await shot("pastille-non-vu");
    await nav("Mes fichiers inutiles");
    await nav("Nettoyage");
    assert(await js(`return !document.querySelector('.cp-item[title="Mes fichiers inutiles"] .cp-dot')`), "pastille encore là après la visite");
  });

  await test("Toutes les entrées du menu s'ouvrent, sans erreur JavaScript", async () => {
    const names = await js("return [...document.querySelectorAll('.cp-side .cp-item:not(.cp-subitem) .cp-label')].map(x => x.textContent.trim())");
    const battery = WIN && (await invoke("battery_status")).cells.length > 0; // entrée présente seulement avec une batterie
    assert(names.length === (battery ? 11 : 10), names.join());
    for (const n of names) {
      await nav(n);
      await until(`du contenu dans ${n}`, `return (document.querySelector("${VIEW}")?.innerText ?? "").length > 20`);
      await shot(`menu-${names.indexOf(n)}`);
    }
    const errs = await js("return window.__errs");
    assert(errs.length === 0, errs.join(" | "));
  });
}

/** ClamAV réel : installation (Windows), base officielle, analyse, fichier d'essai EICAR détecté. */
async function clam() {
  const downloads = path.join(os.homedir(), "Downloads");
  const eicar = path.join(downloads, `${tag}-essai.com`);
  const sain = path.join(downloads, `${tag}-sain.txt`);
  await test("ClamAV : moteur et base officielle en place", async () => {
    let s = await invoke("clamav_status");
    if (!s.installed) s = await long("clamav_install", {}, "l'installation de ClamAV", 240_000);
    assert(s.installed && s.version, JSON.stringify(s));
    s = await long("clamav_update", {}, "la base de signatures", 240_000);
    assert(s.database && s.age_days < 15, JSON.stringify(s));
    return s.version.trim();
  });
  await test("ClamAV : fichier d'essai EICAR détecté, fichier sain ignoré", async () => {
    fs.mkdirSync(downloads, { recursive: true });
    fs.writeFileSync(sain, "bonjour");
    // Fichier d'essai standard des antivirus, inoffensif, assemblé ici pour ne pas figurer dans le dépôt.
    fs.writeFileSync(eicar, ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$", "EICAR-STANDARD-ANTIVIRUS-TEST-FILE", "!$H+H*"].join(""));
    try {
      const r = await long("clamav_scan", { mode: "quick", options: { archives: true, unwanted: false } }, "l'analyse ClamAV", 300_000);
      const hit = r.detections.find((d) => d.path.endsWith(`${tag}-essai.com`));
      assert(hit && /eicar/i.test(hit.signature), `non détecté : ${JSON.stringify(r).slice(0, 400)}`);
      assert(!r.detections.some((d) => d.path.endsWith(`${tag}-sain.txt`)), "faux positif");
      if (process.platform !== "win32") return `${hit.signature}, ${r.scanned} fichiers lus`;
      assert(hit.id, "détection non traitable");
      const out = await invoke("clamav_quarantine", { ids: [hit.id] });
      assert(out.moved === 1 && !fs.existsSync(eicar), JSON.stringify(out));
      await refused("clamav_quarantine", { ids: [hit.id] });
      return `${hit.signature}, ${r.scanned} fichiers lus, mis en quarantaine`;
    } finally {
      fs.rmSync(eicar, { force: true });
      fs.rmSync(sain, { force: true });
    }
  });
}

async function windows() {
  await test("Assistant : santé lue sur ce PC, détail sans lecture manquante inventée", async () => {
    await nav("Assistant");
    await until("le verdict", "return !!document.querySelector('.as-level button')", [], 30_000);
    await js("document.querySelector('.as-level button').click()");
    const rows = await until("le détail", "const l = [...document.querySelectorAll('#as-why li')].map(x => x.innerText.replace(/\\s+/g, ' ')); return l.length > 0 && l");
    // Disques et batterie : une ligne seulement si Windows les a donnés.
    const h = await invoke("hardware_status");
    const want = ["Espace libre", "Mémoire", "Antivirus", ...(h.drives.length ? ["État des disques"] : []), ...(h.battery_percent === null ? [] : ["Usure de la batterie"])];
    assert(rows.length === want.length && want.every((w, i) => rows[i].startsWith(w)), `${rows.join(" · ")} pour ${JSON.stringify(h)}`);
    await shot("assistant");
    return rows.join(" · ");
  });
  const RUN = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  const UNINST = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
  ps(`$ErrorActionPreference='Stop'
    New-Item '${UNINST}\\${tag}' -Force | Out-Null
    Set-ItemProperty '${UNINST}\\${tag}' DisplayName 'Appli ${tag}'
    Set-ItemProperty '${UNINST}\\${tag}' EstimatedSize 2048 -Type DWord
    Set-ItemProperty '${UNINST}\\${tag}' UninstallString '"C:\\Windows\\System32\\reg.exe" delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${tag}" /f'
    if (-not (Test-Path '${RUN}')) { New-Item '${RUN}' -Force | Out-Null }
    Set-ItemProperty '${RUN}' '${tag}-on' 'C:\\x.exe'
    Set-ItemProperty '${RUN}' '${tag}-off' 'C:\\y.exe'
    $a='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'
    if (-not (Test-Path $a)) { New-Item $a -Force | Out-Null }
    Set-ItemProperty $a '${tag}-off' ([byte[]](3,0,0,0,0,0,0,0,0,0,0,0)) -Type Binary`);

  await test("Applications : une application inscrite au registre apparaît", async () => {
    await nav("Applications");
    await click("Analyser");
    await seen("applications sur votre PC");
    await shot("applications-resultats");
    await click("Gérer mes applications");
    await seen(`Appli ${tag}`);
    const a = (await invoke("apps_list")).find((x) => x.name === `Appli ${tag}`);
    assert(a.estimated_size === 2048 * 1024 && a.source === "user", JSON.stringify(a));
    await shot("applications");
  });
  await test("Applications : désinstallation confirmée, lancée et vérifiée", async () => {
    const rest = [process.env.APPDATA, process.env.LOCALAPPDATA].map((d) => path.join(d, `Appli ${tag}`));
    for (const d of rest) {
      fs.mkdirSync(d);
      fs.writeFileSync(path.join(d, "reglages.ini"), "x");
    }
    // Raccourci mort et réglages à son nom ; un raccourci qui marche encore ne doit pas être proposé.
    const menu = path.join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs");
    const lnk = path.join(menu, `Appli ${tag}`, `Appli ${tag}.lnk`);
    fs.mkdirSync(path.dirname(lnk));
    ps(`$w = New-Object -ComObject WScript.Shell
      foreach ($x in @(@('${lnk}', 'C:\\cp-e2e-absent\\appli.exe'), @('${path.join(menu, `Vivant ${tag}.lnk`)}', 'C:\\Windows\\notepad.exe'))) { $s = $w.CreateShortcut($x[0]); $s.TargetPath = $x[1]; $s.Save() }
      New-Item 'HKCU:\\Software\\Appli ${tag}\\sous' -Force | Out-Null
      Set-ItemProperty 'HKCU:\\Software\\Appli ${tag}\\sous' langue 'fr'`);
    const key = () => ps(`Test-Path 'HKCU:\\Software\\Appli ${tag}'`);
    const left = async () => (await invoke("apps_list")).some((x) => x.name === `Appli ${tag}`);
    await tick(`Choisir Appli ${tag}`);
    await click("Désinstaller", VIEW);
    await until("la confirmation", "return !!document.querySelector('dialog[open]')");
    assert(await left(), "désinstallée avant confirmation");
    await shot("desinstallation-confirmation");
    await click("Désinstaller", "dialog");
    await seen("est désinstallée", 60_000);
    assert(!(await left()), "toujours inscrite au registre");
    // Ses restes : proposés, non cochés ; seul celui qu'on coche part, en quarantaine.
    await shot("desinstallation-finie");
    await click("Examiner les restes (1)");
    await seen(`Restes de « Appli ${tag} »`);
    await unfold();
    await until("les restes dépliés", `return document.querySelectorAll("${VIEW} .mg-kids li").length > 0`);
    await shot("restes");
    const offered = await js("return [...document.querySelectorAll('.mg-kids li')].map(l => l.innerText.replace(/\\s+/g, ' '))");
    assert(offered.length === 4 && !offered.some((x) => x.includes("Vivant")), `proposés : ${offered.join(" | ")}`);
    await js("[...document.querySelectorAll('.mg-kids li')].filter(l => /Roaming|HKCU/.test(l.innerText)).forEach(l => l.querySelector('input').click())");
    await click("Retirer les restes", VIEW);
    await click("Retirer les restes", "dialog");
    await seen("2 fichier(s) mis en quarantaine");
    await seen("1 clé(s) de registre");
    await shot("restes-retires");
    assert(!fs.existsSync(path.dirname(lnk)), "raccourci ou son dossier resté");
    assert(key() === "False", "clé de registre restée");
    const backups = path.join(process.env.LOCALAPPDATA, "CleanPeakData", "registry-backups");
    const copy = fs.readdirSync(backups).filter((f) => f.includes(tag));
    assert(copy.length === 1, `copies : ${copy}`);
    execFileSync("reg.exe", ["import", path.join(backups, copy[0])], { stdio: "ignore" });
    assert(ps(`(Get-ItemProperty 'HKCU:\\Software\\Appli ${tag}\\sous').langue`) === "fr", "la copie ne restaure pas la clé");
    assert(!fs.existsSync(rest[0]) && fs.existsSync(rest[1]), "mauvais dossier retiré");
    const op = (await invoke("quarantine_list")).operations[0];
    const back = await invoke("quarantine_restore", { operationId: op.operation_id, items: null });
    assert(back.restored === 2 && fs.existsSync(lnk) && fs.existsSync(path.join(rest[0], "reglages.ini")), `non restauré : ${JSON.stringify(back)}`);
    await refused("app_uninstall", { id: "user:..\\..\\x" }, "platform");
  });
  await test("Assistant : Ollama installé par l'application, vrai modèle téléchargé, vraie réponse", async () => {
    /** Commande longue : lancée sans attendre la page, puis relue. */
    const long = async (cmd, args, ms) => {
      await js("window.__job = null; window.__TAURI_INTERNALS__.invoke(arguments[0], arguments[1]).then(v => window.__job = { v }, e => window.__job = { err: e.message })", [cmd, args]);
      const r = await until(cmd, "return window.__job", [], ms);
      if (r.err) throw new Error(`${cmd} : ${r.err}`);
      return r.v;
    };
    if (!(await invoke("app_updates")).supported) return "winget absent de cette machine : installation non essayée";
    await long("ai_install", {}, 600_000);
    await long("ai_start", {}, 60_000);
    const model = "qwen3.5:2b";
    await long("ai_pull", { model }, 600_000);
    const st = await invoke("ai_status");
    assert(st.sources.find((e) => e.id === "ollama")?.models.some((m) => m.id === model), JSON.stringify(st));
    const system = "Tu es l'Assistant de CleanPeak, une application d'entretien de PC. Réponds en français, en 60 mots au plus, uniquement d'après les FAITS.\n\nFAITS :\n- Disque système : 12 Go libres sur 256 Go.\n- Nettoyage : 3120 fichiers inutiles trouvés, 8,4 Go.";
    const t0 = Date.now();
    const r = await long("ai_chat", { request: { run: 9, provider: "ollama", model, messages: [{ role: "system", content: system }, { role: "user", content: "Mon PC est presque plein, que faire ?" }] } }, 300_000);
    assert(r.text.length > 20 && !r.text.includes("<think>"), JSON.stringify(r));
    return `${Math.round((Date.now() - t0) / 1000)} s : ${r.text.replace(/\s+/g, " ").slice(0, 600)}`;
  });
  await test("Performances : état activé / désactivé exact", async () => {
    // Les entrées d’essai ont été créées après la première visite de l’Assistant.
    await nav("Assistant");
    await click("Recommencer", ".cm-titlebar");
    await until("la nouvelle lecture", "return !!document.querySelector('.as-level button')");
    await nav("Performances");
    await click("Analyser");
    await seen("avec votre PC");
    await shot("performances-resultats");
    await click("Voir tous les éléments");
    await seen(`${tag}-on`);
    const l = await invoke("startup_list");
    const st = (n) => l.find((x) => x.name === `${tag}-${n}`)?.enabled;
    assert(st("on") === true && st("off") === false, `on=${st("on")} off=${st("off")}`);
    await shot("performances");
    return `${l.length} éléments`;
  });
  await test("Performances : l'interrupteur désactive puis réactive vraiment", async () => {
    const sw = `[...document.querySelectorAll('${VIEW} [role=switch]')].find(b => b.getAttribute("aria-label").includes(arguments[0]))`;
    for (const want of [false, true]) {
      await until("l'interrupteur", `const b = ${sw}; if (!b || b.disabled) return false; b.click(); return true;`, [`${tag}-on`]);
      await until("le nouvel état", `return ${sw}?.getAttribute("aria-checked") === arguments[1]`, [`${tag}-on`, String(want)]);
      const raw = ps(`(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run').'${tag}-on'[0]`);
      assert(raw === (want ? "2" : "3"), `registre : ${raw}`);
    }
  });
  await test("Performances : tâche planifiée au programme disparu, trouvée puis désactivée", async () => {
    const name = `${tag}-tache`;
    execFileSync("schtasks.exe", ["/Create", "/F", "/TN", name, "/SC", "ONLOGON", "/TR", "C:\\cp-e2e-absent\\x.exe"], { stdio: "ignore" });
    try {
      const find = async () => (await invoke("startup_background")).find((x) => x.name === name);
      const before = await find();
      assert(before?.broken === true && before.enabled === true && before.source === "task", JSON.stringify(before));
      const after = await invoke("startup_set_enabled", { id: before.id, enabled: false });
      assert(after.enabled === false, JSON.stringify(after));
      assert(ps(`(Get-ScheduledTask -TaskName '${name}').State`) === "Disabled", "toujours active dans Windows");
      await refused("startup_set_enabled", { id: "task:\\absente", enabled: false }, "platform");
    } finally {
      execFileSync("schtasks.exe", ["/Delete", "/F", "/TN", name], { stdio: "ignore" });
    }
  });
  await test("Matériel et alertes : lus ou dits illisibles, réglage enregistré", async () => {
    const h = await invoke("hardware_status");
    assert(Array.isArray(h.drives) && h.drives.every((d) => ["healthy", "warning", "unhealthy", "unknown"].includes(d.health)), JSON.stringify(h));
    assert(h.battery_percent === null || h.battery_percent <= 100, JSON.stringify(h));
    await invoke("notifications_set", { enabled: false, alert: "memory" });
    assert((await invoke("settings_get")).muted.includes("memory"), "alerte mémoire non coupée");
    await invoke("notifications_set", { enabled: true, alert: "memory" });
    await invoke("notifications_set", { enabled: false });
    assert((await invoke("settings_get")).notifications === false, "réglage non enregistré");
    await invoke("notifications_set", { enabled: true });
    return JSON.stringify(h);
  });
  await test("Applications : Store et winget lus ou refusés avec leur motif, rien d'inventé", async () => {
    const read = (cmd) => invoke(cmd).then((v) => ({ v }), (e) => ({ e: e.message }));
    const [store, up] = [await read("store_list"), await read("app_updates")];
    assert(store.e || store.v.every((x) => x.source === "store" && x.name), JSON.stringify(store).slice(0, 300));
    assert(up.e || (typeof up.v.supported === "boolean" && up.v.list.every((x) => x.id && x.available)), JSON.stringify(up).slice(0, 300));
    await refused("app_update", { id: "Inconnue.Application" }, "platform");
    return `Store : ${store.e ?? store.v.length} ; winget : ${up.e ?? `${up.v.supported}, ${up.v.list.length}`}`;
  });
  await test("Performances : une tâche d'entretien réellement exécutée par Windows", async () => {
    const tasks = await invoke("maintenance_list");
    assert(tasks.length === 4 && tasks.find((x) => x.id === "dns")?.available, JSON.stringify(tasks));
    await until("le groupe", `const b = document.querySelector('${VIEW} .mg-side button[title^="Tâches"]'); if (b) b.click(); return !!b;`);
    await seen("Vider le cache DNS");
    await tick("Optimiser le disque");
    await seen("1 tâche sélectionnée");
    await shot("entretien");
    await click("Exécuter", VIEW);
    await seen("Vos tâches d'entretien sont terminées", 70_000);
    await shot("entretien-fini");
    await click("Terminé");
    await refused("maintenance_run", { id: "inconnue" });
  });
  await test("Protection : antivirus, Defender et pare-feu lus", async () => {
    await nav("Protection");
    await click("Analyser");
    await until("les cartes", `return document.querySelectorAll("${VIEW} .lb-card").length > 0`, [], 80_000);
    await shot("protection-cartes");
    await click("Ouvrir le tableau de bord");
    await until("le tableau de bord", `return !!document.querySelector("${VIEW} .ml-dash")`, [], 10_000);
    await sleep(600);
    await seen("Recommandations");
    await shot("protection-resultats");
    await click("Analyse antivirus");
    await until("l'écran d'analyse", `return !!document.querySelector("${VIEW} .ml-octa")`, [], 10_000);
    await sleep(600);
    await shot("protection-analyse");
    await click("Retour");
    await until("le tableau de bord", `return !!document.querySelector("${VIEW} .ml-dash")`, [], 10_000);
    await sleep(600);
    await click("Examiner : Pare-feu");
    await seen("Pare-feu");
    const s = await invoke("security_status");
    assert(s.firewall.length === 3, JSON.stringify(s));
    await shot("protection");
    return s.errors.length ? `non lu ici : ${s.errors.join(" ; ")}` : "tout est lu";
  });
  await test("Protection du système : réglages lus dans Windows, jamais devinés", async () => {
    const l = await invoke("hardening_check");
    const of = (id) => l.find((x) => x.id === id)?.state;
    assert(l.length === 17, `${l.length} réglages`);
    const adv = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced";
    const before = ps(`(Get-ItemProperty '${adv}').HideFileExt`);
    try {
      for (const [v, want] of [[1, "attention"], [0, "ok"]]) {
        ps(`Set-ItemProperty '${adv}' HideFileExt ${v} -Type DWord`);
        const s = (await invoke("hardening_check")).find((x) => x.id === "file_extensions").state;
        assert(s === want, `extensions : ${s} au lieu de ${want}`);
      }
    } finally {
      ps(before === "" ? `Remove-ItemProperty '${adv}' HideFileExt` : `Set-ItemProperty '${adv}' HideFileExt ${before} -Type DWord`);
    }
    const uac = ps("(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System').EnableLUA");
    assert(of("uac") === (uac === "0" ? "attention" : "ok"), `UAC ${uac} lu ${of("uac")}`);
    await refused("hardening_open", { id: "ms-settings:x" });
    await nav("Nettoyage");
    await nav("Protection");
    await seen("Pare-feu");
    await click("Retour");
    await sleep(700);
    await click("Ouvrir Protection du système");
    await click("Lancer");
    await until("le bilan", `return !!document.querySelector("${VIEW} .ml-after")`, [], 40_000);
    await shot("protection-systeme");
    await click("Examiner");
    await until("la liste", `return document.querySelectorAll("${VIEW} .gd .mg-side li").length === 16`);
    await shot("protection-systeme-liste");
    return `non lus ici : ${l.filter((x) => x.state === "unknown").map((x) => x.id).join(", ") || "aucun"}`;
  });
  await test("Images similaires : deux photos proches réunies, une seule part à la Corbeille", async () => {
    const dir = path.join(os.homedir(), "Pictures", `${tag}-photos`);
    fs.mkdirSync(dir, { recursive: true });
    try {
      const names = ["a.png", "b.png", "autre.png"];
      [[0, 0], [0, 4], [2, 0]].forEach(([seed, shift], i) => fs.writeFileSync(path.join(dir, names[i]), photo(seed, shift)));
      const r = await long("duplicates_scan", { target: "home", similar: true }, "les images similaires", 120_000);
      const g = r.groups.find((x) => x.files.some((f) => f.folder.includes(tag)));
      assert(g, JSON.stringify(r).slice(0, 400));
      const mine = g.files.filter((f) => f.folder.includes(tag));
      assert(mine.map((f) => f.name).sort().join() === "a.png,b.png", JSON.stringify(g));
      const all = await invoke("personal_trash", { source: "similar", scanId: r.scan_id, ids: g.files.map((f) => f.id) });
      assert(all.gone.length === 0, "le dernier exemplaire est parti");
      const one = await invoke("personal_trash", { source: "similar", scanId: r.scan_id, ids: [mine[1].id] });
      assert(one.gone.length === 1 && fs.existsSync(path.join(dir, mine[0].name)) && !fs.existsSync(path.join(dir, mine[1].name)), JSON.stringify(one));
      return `${r.total_groups} groupe(s)`;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  await test("Doublons : un exemplaire à la Corbeille depuis l'écran, l'autre gardé", async () => {
    const dir = path.join(os.homedir(), `${tag}-doublons`);
    fs.mkdirSync(dir);
    const [a, b] = [path.join(dir, "photo.jpg"), path.join(dir, "photo (1).jpg")];
    const data = Buffer.alloc(300 * 1024, tag);
    fs.writeFileSync(a, data);
    fs.writeFileSync(b, data);
    try {
      await nav("Mes fichiers inutiles");
      await click("Recommencer", ".cm-titlebar");
      await until("la carte des doublons", `const b = [...document.querySelectorAll("${VIEW} .lb-card")].find(c => c.innerText.includes("doublons"))?.querySelector("button"); if (!b || b.closest("[inert]")) return false; b.click(); return true;`, [], 80_000);
      await until("le groupe", `const b = document.querySelector('${VIEW} .dp .mg-side button[title^="photo"]'); if (b) b.click(); return !!b;`);
      await tick(`Choisir photo (1).jpg dans ${tag}-doublons`);
      await shot("doublons");
      await click("Mettre à la Corbeille", VIEW);
      await click("Mettre à la Corbeille", "dialog");
      await seen("1 fichier(s) mis à la Corbeille");
      assert(fs.existsSync(a) && !fs.existsSync(b), "mauvais fichier retiré");
      const bin = ps("(New-Object -ComObject Shell.Application).NameSpace(10).Items() | ForEach-Object { $_.ExtendedProperty('System.Recycle.DeletedFrom') + '|' + $_.Name }");
      // Le dernier exemplaire est refusé par le moteur, même demandé directement.
      fs.writeFileSync(b, data);
      const r = await invoke("duplicates_scan", { target: "home", similar: false });
      const g = r.groups.find((x) => x.files.some((f) => f.name === "photo (1).jpg" && f.folder.endsWith(`${tag}-doublons`)));
      const out = await invoke("personal_trash", { source: "duplicates", scanId: r.scan_id, ids: g.files.map((f) => f.id) });
      assert(out.outcome.moved === 0 && out.outcome.skipped[0].reason === "last_copy", JSON.stringify(out));
      assert(fs.existsSync(a) && fs.existsSync(b), "dernier exemplaire touché");
      // Extension d'image mais pas une image ; dossier jamais choisi : refusés tous les deux.
      await refused("duplicates_preview", { id: g.files[0].id, similar: false }, "invalid");
      await refused("storage_scan", { target: "picked" }, "invalid");
      await refused("personal_trash", { source: "duplicates", scanId: "perime", ids: [0] }, "plan_invalid");
      assert(bin.includes(`${tag}-doublons`), `absent de la Corbeille vue par Windows : ${bin.slice(0, 300)}`);
      return "vu par l'Explorateur dans la Corbeille";
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  await test("Protection : analyse Defender lancée puis arrêtée", async () => {
    await js("window.__d = null; window.__TAURI_INTERNALS__.invoke('defender_scan').then(v => window.__d = v, e => window.__d = { err: e.message })");
    await sleep(4000);
    await invoke("defender_cancel");
    const r = await until("la fin de l'analyse", "return window.__d", [], 60_000);
    // Les machines de CI coupent souvent Defender : un refus expliqué est accepté, pas un « PC sain ».
    assert(r.err || r.cancelled || Array.isArray(r.threats), JSON.stringify(r));
    return r.err ? `refus de Defender ici : ${r.err}` : r.cancelled ? "arrêtée" : `terminée, ${r.threats.length} menace(s)`;
  });
  await test("Vie privée : caméra, micro, éléments récents et navigateurs lus, rien de forcé", async () => {
    const l = await invoke("privacy_permissions");
    assert(Array.isArray(l) && l.every((p) => p.id.length === 64 && !/[\\#]/.test(p.name)), JSON.stringify(l).slice(0, 300));
    await refused("privacy_revoke", { id: "inconnu" });
    await refused("privacy_open", { device: "cmd.exe" });
    await refused("browser_close", { id: "explorer" });
    await refused("browsers_open", { names: ["explorer"] });
    const doc = path.join(os.tmpdir(), `${tag}-recent.txt`);
    fs.writeFileSync(doc, "x");
    ps(`Add-Type -Namespace W -Name S -MemberDefinition '[DllImport("shell32.dll", CharSet=CharSet.Unicode)] public static extern void SHAddToRecentDocs(uint f, string p);'; [W.S]::SHAddToRecentDocs(3, '${doc}'); Start-Sleep 2`);
    const before = await invoke("recent_status");
    const left = await invoke("recent_clear");
    assert(left <= before && fs.existsSync(doc), `avant ${before}, après ${left}`);
    if (before > 0) assert(left === 0, `${left} raccourci(s) restant(s)`);
    return `${l.length} accès, éléments récents ${before} puis ${left}`;
  });
  await test("Menu près de l'horloge : activation et désactivation enregistrées", async () => {
    await tool("Réglages");
    await click("Menu", ".set-tabs");
    const sw = (v) => until(`l'interrupteur à ${v}`, `return document.querySelector("${VIEW} .wm-switch")?.getAttribute("aria-checked") === "${v}"`);
    await sw(false);
    await js(`document.querySelector("${VIEW} .wm-switch").click()`);
    await sw(true);
    assert((await invoke("settings_get")).tray === true, "réglage non enregistré");
    await shot("reglages-menu");
    await js(`document.querySelector("${VIEW} .wm-switch").click()`);
    await sw(false);
    assert((await invoke("settings_get")).tray === false, "réglage non retiré");
  });
  await test("Réglages : les panneaux de Windows s'ouvrent", async () => {
    for (const panel of ["storage_settings", "recycle_bin", "installed_apps", "startup_apps", "windows_security", "windows_update", "battery_usage"]) await invoke("open_panel", { panel });
    await refused("open_panel", { panel: "cmd.exe" });
  });
  await test("Nettoyage à la demande, lectures et refus sans UAC", async () => {
    for (const tool of ["apple", "mail"]) {
      const report = await invoke("tool_scan", { tool });
      assert(report.session && Array.isArray(report.rows) && Array.isArray(report.issues), "rapport absent");
      assert(report.rows.every((r) => tool !== "apple" || (r.name === null && !("key" in r.device))), "identité exposée");
      await refused("tool_apply", { session: report.session, ids: ["invalide"], confirmed: true, lastAck: false }, "plan_invalid");
    }
    await refused("tool_scan", { tool: "C:\\Windows" });
    await refused("tool_apply", { session: "inconnue", ids: ["id"], confirmed: false, lastAck: false });
    // Les éditions Server Core peuvent ne pas avoir cleanmgr.
    if (fs.existsSync(path.join(process.env.SystemRoot, "System32", "cleanmgr.exe"))) {
      const actions = await invoke("system_cleaners");
      assert(actions.every((a) => ["logs", "updates", "delivery", "thumbnails", "previous"].includes(a)), "action inattendue");
    } else await refused("system_cleaners", {});
    await refused("system_clean", { actions: ["previous"], confirmed: true, rollback: false }, "invalid");
    await refused("system_clean", { actions: ["logs"], confirmed: false, rollback: false }, "invalid");
    await refused("system_clean", { actions: ["DownloadsFolder"], confirmed: false, rollback: false });
  });
  await test("Batterie : lecture réelle ; sans batterie, ni page ni réglage", async () => {
    const b = await invoke("battery_status");
    assert(Array.isArray(b.cells) && b.chosen === null && !b.full_once && b.maker, JSON.stringify(b));
    assert(b.cells.every((c) => c.percent === null || (c.percent >= 0 && c.percent <= 100)), JSON.stringify(b.cells));
    const shown = await js(`return !!document.querySelector('.cp-foot [title="Batterie"]')`);
    assert(shown === b.cells.length > 0, "entrée Batterie");
    assert((b.limit === "available") === !!b.controls, "capacités incohérentes");
    for (const [resume, percent] of [[49, 80], [79, 80], [85, 80], [60, 101]]) {
      await refused("battery_limit", { enabled: true, resume, percent, fullOnce: false });
    }
    await refused("battery_limit", { enabled: false, resume: 60, percent: 80, fullOnce: true });
    if (!b.cells.length) await refused("battery_limit", { enabled: true, resume: 60, percent: 80, fullOnce: false });
    assert((await invoke("battery_status")).chosen === null, "un choix refusé a été enregistré");
  });

  await test("Nettoyage en quarantaine d'un seul fichier, puis restauration à l'identique", async () => {
    const a = seed("quarantaine.tmp");
    const keep = seed("garder.tmp");
    const before = fs.readFileSync(a, "utf8");
    const out = await cleanOne("quarantaine.tmp", "quarantine");
    assert(!fs.existsSync(a) && fs.existsSync(keep), "mauvais fichier déplacé");
    assert(out.bytes_freed === 0, "la quarantaine ne libère pas d'espace");
    const r = await invoke("quarantine_restore", { operationId: out.operation_id, items: null });
    assert(r.restored === 1 && fs.readFileSync(a, "utf8") === before, JSON.stringify(r));
  });
  await test("Restauration sans écraser un fichier recréé entre-temps", async () => {
    const a = seed("collision.tmp");
    const out = await cleanOne("collision.tmp", "quarantine");
    fs.writeFileSync(a, "nouveau");
    const r = await invoke("quarantine_restore", { operationId: out.operation_id, items: null });
    assert(r.renamed_on_collision === 1 && fs.readFileSync(a, "utf8") === "nouveau", JSON.stringify(r));
  });
  await test("Suppression définitive : le fichier disparaît, l'espace est compté", async () => {
    const a = seed("definitif.tmp");
    const out = await cleanOne("definitif.tmp", "permanent");
    assert(!fs.existsSync(a) && out.bytes_freed === 5000, JSON.stringify(out));
  });
  await test("Corbeille : visible dans Windows et restaurable par Windows", async () => {
    const a = seed("corbeille.tmp");
    const before = fs.readFileSync(a, "utf8");
    await cleanOne("corbeille.tmp", "recycle_bin");
    assert(!fs.existsSync(a), "toujours en place");
    const r = ps(`$i = (New-Object -ComObject Shell.Application).Namespace(10).Items() | Where-Object { $_.Name -like 'corbeille*' }
      if (@($i).Count -ne 1) { "vus: $(@($i).Count)"; exit }
      $i.InvokeVerb('undelete'); Start-Sleep 3; 'fait'`);
    assert(r === "fait", `Corbeille Windows : ${r}`);
    assert(fs.existsSync(a) && fs.readFileSync(a, "utf8") === before, "non restauré par Windows");
  });
  await test("Journaux : un vieux journal .NET est trouvé, un récent est laissé", async () => {
    const dir = path.join(process.env.LOCALAPPDATA, "Microsoft", "CLR_v4.0", "UsageLogs");
    fs.mkdirSync(dir, { recursive: true });
    const [a, recent] = ["vieux", "recent"].map((n) => path.join(dir, `${tag}-${n}.exe.log`));
    for (const f of [a, recent]) fs.writeFileSync(f, "journal jetable");
    const old = new Date(Date.now() - 30 * 86_400_000);
    fs.utimesSync(a, old, old);
    const r = await invoke("scan_start");
    const c = r.candidates.filter((x) => x.rule_id === "dotnet_logs" && x.display_path.includes(tag));
    assert(c.length === 1 && c[0].display_path.endsWith("vieux.exe.log"), JSON.stringify(c));
    const out = await invoke("cleanup_execute", { sessionId: r.session_id, ids: [c[0].id], mode: "permanent" });
    assert(out.moved === 1 && !fs.existsSync(a) && fs.existsSync(recent), JSON.stringify(out));
    fs.rmSync(recent);
  });
  await test("Parcours à la souris : vider la Corbeille depuis Nettoyage, après confirmation", async () => {
    seed("a-vider.tmp");
    await cleanOne("a-vider.tmp", "recycle_bin");
    const seenBin = await invoke("recycle_bin_status");
    assert(seenBin.items >= 1 && seenBin.bytes >= 5000, JSON.stringify(seenBin));
    await refused("recycle_bin_empty", { seen: { items: seenBin.items + 1, bytes: seenBin.bytes } }, "platform");
    assert((await invoke("recycle_bin_status")).items === seenBin.items, "vidée malgré le refus");
    await nav("Nettoyage");
    // Protection peut avoir laissé un rapport partagé. La Corbeille a changé depuis.
    if (await js(`return [...document.querySelectorAll(".cm-titlebar button")].some(b => b.textContent.trim() === "Recommencer" || b.getAttribute("aria-label") === "Recommencer")`)) {
      await click("Recommencer", ".cm-titlebar");
    } else await click("Analyser");
    await click("Vider la Corbeille");
    await until("la confirmation", "return !!document.querySelector('dialog[open]')");
    assert((await invoke("recycle_bin_status")).items === seenBin.items, "vidée avant confirmation");
    await shot("corbeille-confirmation");
    await click("Vider définitivement", "dialog");
    await seen("Corbeille vidée", 30_000);
    await shot("corbeille-videe");
    assert((await invoke("recycle_bin_status")).items === 0, "non vide");
    const left = ps("@((New-Object -ComObject Shell.Application).Namespace(10).Items()).Count");
    assert(left === "0", `Windows y voit encore ${left} élément(s)`);
    return `${seenBin.items} élément(s)`;
  });
  await test("Purge de la quarantaine : seul l'élément confirmé part", async () => {
    seed("purge.tmp");
    const out = await cleanOne("purge.tmp", "quarantine");
    const p = await invoke("quarantine_purge", { items: [{ operation_id: out.operation_id, n: 0 }] });
    assert(p.purged === 1, JSON.stringify(p));
    await refused("quarantine_purge", { items: [] }, "invalid");
  });
  await test("Ignorer depuis les résultats : le fichier n'est plus proposé, puis l'est de nouveau", async () => {
    const f = seed("a-ignorer.tmp");
    const r = await invoke("scan_start");
    const c = r.candidates.find((x) => x.display_path.endsWith("a-ignorer.tmp"));
    assert(c, "fichier non trouvé");
    const before = (await invoke("settings_get")).excluded_paths;
    await refused("candidate_ignore", { sessionId: r.session_id, ids: ["inconnu"] });
    await invoke("candidate_ignore", { sessionId: r.session_id, ids: [c.id] });
    const added = (await invoke("settings_get")).excluded_paths.filter((p) => !before.includes(p));
    assert(added.length === 1 && added[0].endsWith("a-ignorer.tmp"), JSON.stringify(added));
    assert(!(await invoke("scan_start")).candidates.some((x) => x.display_path.endsWith("a-ignorer.tmp")), "encore proposé");
    await invoke("exclusion_remove", { path: added[0] });
    assert((await invoke("scan_start")).candidates.some((x) => x.display_path.endsWith("a-ignorer.tmp")), "jamais reproposé");
    fs.rmSync(f);
  });
  await test("Stop pendant un nettoyage : le reste n'est pas touché, le bilan est exact", async () => {
    const files = Array.from({ length: 1500 }, (_, i) => seed(`stop-${i}.tmp`));
    const r = await invoke("scan_start");
    const ids = r.candidates.filter((c) => /stop-\d+\.tmp$/.test(c.display_path)).map((c) => c.id);
    assert(ids.length === 1500, `${ids.length} candidats`);
    await js(`window.__c = null; window.__TAURI_INTERNALS__.invoke('cleanup_execute', { sessionId: arguments[0], ids: arguments[1], mode: 'permanent' }).then(v => window.__c = v, e => window.__c = { err: e })`, [r.session_id, ids]);
    await sleep(60);
    await invoke("cleanup_cancel");
    const o = await until("le bilan", "return window.__c", [], 60_000);
    assert(!o.err, JSON.stringify(o));
    const left = files.filter((f) => fs.existsSync(f));
    assert(left.length === 1500 - o.moved, `${left.length} restants pour ${o.moved} retirés`);
    const stopped = o.skipped.find((k) => k.reason === "stopped")?.count ?? 0;
    assert(left.length === 0 || stopped > 0, JSON.stringify(o.skipped));
    for (const f of left) fs.rmSync(f);
    return left.length ? `arrêté après ${o.moved} fichiers` : "terminé avant l'arrêt";
  });
  await test("Plan périmé ou identifiant inventé : refusé", async () => {
    await refused("cleanup_execute", { sessionId: "faux", ids: ["c0"], mode: "permanent" });
  });

  await test("Parcours à la souris : Entretien intelligent → Exécuter → Quarantaine → tout restaurer", async () => {
    const a = seed("parcours.tmp");
    // Ce fichier est postérieur au rapport partagé par Protection et Nettoyage.
    await nav("Nettoyage");
    await click("Recommencer", ".cm-titlebar");
    await until("le nouveau rapport", `return !!document.querySelector("${VIEW} .cc5-results")`, [], 80000);
    await nav("Entretien intelligent");
    await click("Analyser");
    await seen("Vos tâches sont prêtes", 60_000);
    await until("les quatre autres cartes lues", "const c = [...document.querySelectorAll('.scg-card')]; return c.length === 5 && c.every(x => !x.classList.contains('scg-off') && x.querySelector('.scg-value strong')?.textContent)", [], 80_000);
    await shot("smart-care-resultats");
    await click("Examiner", `${VIEW} .scg-performance`);
    await seen("Voir tous les éléments");
    await nav("Entretien intelligent");
    await click("Exécuter");
    await seen("Afficher l'historique", 60_000);
    assert(!fs.existsSync(a), "fichier non nettoyé");
    await shot("smart-care-bilan");
    await click("Afficher l'historique");
    await click("Tout restaurer");
    await click("Confirmer", "dialog");
    for (let i = 0; i < 40 && !fs.existsSync(a); i++) await sleep(250);
    assert(fs.existsSync(a), "fichier non restauré");
    await shot("quarantaine");
  });
  await test("Parcours à la souris : mode définitif → confirmation demandée avant suppression", async () => {
    const a = seed("confirmation.tmp");
    await tool("Réglages");
    await click("Nettoyage", ".set-tabs");
    await until("le choix définitif", `const r = document.querySelectorAll("${VIEW} input[name=deletion-mode]")[2]; if (r) r.click(); return !!r;`);
    await until("le mode enregistré", `return document.querySelectorAll("${VIEW} input[name=deletion-mode]")[2].checked`);
    await nav("Entretien intelligent");
    await click("Recommencer", ".cm-titlebar");
    await seen("Vos tâches sont prêtes", 60_000);
    await click("Exécuter");
    await until("la confirmation", "return !!document.querySelector('dialog[open]')");
    assert(fs.existsSync(a), "supprimé avant confirmation");
    await shot("confirmation");
    await click("Supprimer définitivement", "dialog");
    await seen("Afficher l'historique", 60_000);
    assert(!fs.existsSync(a), "non supprimé");
    await invoke("deletion_mode_set", { mode: "quarantine" });
  });
  await test("Arrêt d'une analyse : aucun plan exécutable", async () => {
    await js("window.__s = null; window.__TAURI_INTERNALS__.invoke('scan_start').then(v => window.__s = v, e => window.__s = { err: e })");
    await invoke("scan_cancel");
    const r = await until("la fin", "return window.__s", [], 60_000);
    assert(!r.err, JSON.stringify(r));
    if (r.cancelled) await refused("cleanup_execute", { sessionId: r.session_id, ids: ["c0"], mode: "quarantine" });
    return r.cancelled ? "arrêtée en cours" : "terminée avant l'arrêt";
  });
  await test("Historique : chaque type d'opération est journalisé", async () => {
    const kinds = new Set((await invoke("history_list")).entries.map((e) => e.kind));
    for (const k of ["scan", "cleanup", "restore", "purge", "empty_bin"]) assert(kinds.has(k), `${k} absent`);
  });
  await test("Recherche de mise à jour (dépôt public)", async () => {
    const u = await invoke("update_check");
    return u.available ? `proposée : ${u.available.version}` : `à jour (${u.current})`;
  });
}

async function linux() {
  await test("Linux : les fonctions Windows sont désactivées avec leur motif, pas simulées", async () => {
    const c = (await invoke("app_info")).capabilities;
    assert(!c.cleanup && !c.apps && !c.startup && !c.security && !c.panels, JSON.stringify(c));
    for (const n of ["Performances", "Applications"]) {
      await nav(n);
      await seen("Disponible sous Windows uniquement");
    }
    for (const cmd of ["apps_list", "startup_list", "security_status"]) await refused(cmd, {}, "unsupported");
  });
  await test("Linux : Entretien intelligent n'annonce rien de nettoyable", async () => {
    await nav("Entretien intelligent");
    await click("Analyser");
    await seen("Vos tâches sont prêtes", 30_000);
    await shot("smart-care");
    const r = await invoke("scan_start");
    assert(r.candidates.length === 0, `${r.candidates.length} candidats`);
    const off = await js(`return [...document.querySelectorAll("${VIEW} .cm-scan-btn")].every(b => b.disabled)`);
    assert(off, "Exécuter actif sans nettoyage disponible");
  });
}

let fatal = null;
try {
  await open();
  await common();
  await (WIN ? windows() : linux());
  await test("Entretien intelligent → Examiner → résultats mémorisés", async () => {
    await nav("Entretien intelligent");
    await click("Examiner", `${VIEW} .scg-${WIN ? "performance" : "myclutter"}`);
    await until("les cartes du module", `return !!document.querySelector("${VIEW} .lb")`);
    await shot("examen-memorise");
  });
  await clam();
  await test("Redémarrage : les réglages sont conservés", async () => {
    await close();
    await open();
    const s = await invoke("settings_get");
    assert(s.auto_purge_days === 14 && s.disabled_rules.includes("user_crash_dumps"), JSON.stringify(s));
    assert((await invoke("app_info")).locale === "fr", "langue perdue");
  });
} catch (e) {
  fatal = e;
  console.error("ARRÊT :", e);
} finally {
  await close();
  driver.kill();
  fs.rmSync(big, { force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
}
const bad = results.filter((r) => !r.ok).length;
const md = [
  `## Bout en bout ${WIN ? "Windows" : "Linux"} : ${results.length - bad}/${results.length}${fatal ? ` — interrompu : ${fatal.message}` : ""}`,
  "",
  "| | Scénario | Détail |",
  "|---|---|---|",
  ...results.map((r) => `| ${r.ok ? "✅" : "❌"} | ${r.name} | ${r.note.replace(/[|\n\r]+/g, " ")} |`),
].join("\n");
fs.writeFileSync(path.join(OUT, "rapport.md"), md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
process.exit(bad || fatal ? 1 : 0);
