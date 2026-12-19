// Ce que l'Assistant sait : uniquement des lectures réelles déjà faites par l'application, résumées en
// nombres. Jamais un nom de fichier, un chemin ni un nom d'application : rien de personnel n'est confié
// au modèle, et aucun nom choisi par un tiers ne peut lui glisser une consigne.

import type { Analyses } from "../../app/analyses";
import { scanHealth } from "../../app/scanHealth";
import type { ScanReport } from "../../bridge/types";
import type { Locale } from "../../i18n";
import { formatBytes } from "../../lib/format";
import { brokenStartup, filterStartup, sum } from "../live/facts";
import type { Brief, Link } from "./chat";
import { checksOf, levelOf, tipsOf, type HealthCheck, type Readings, type Tip } from "./health";

/** Sujet d'une demande : un module (« Expliquer ces résultats ») ou la santé du PC ; `null` : question libre. */
export type Topic = Link | "health";

export interface Known {
  analyses: Analyses;
  readings: Readings | null;
  scan: ScanReport | null;
  locale: Locale;
}

interface Fact {
  of: Topic;
  text: string;
}

const CHECK: Record<HealthCheck["id"], [string, string]> = {
  disk: ["espace libre du disque système", "free space on the system disk"],
  memory: ["mémoire disponible", "available memory"],
  protection: ["antivirus et pare-feu", "antivirus and firewall"],
  drives: ["état des disques", "drive health"],
  battery: ["usure de la batterie", "battery wear"],
};
const STATE: Record<HealthCheck["state"], [string, string]> = {
  good: ["bon", "good"],
  watch: ["à surveiller", "to watch"],
  bad: ["à corriger", "needs fixing"],
  unknown: ["non lu", "not read"],
};
const LEVEL = {
  excellent: ["excellente", "excellent"],
  good: ["bonne", "good"],
  fair: ["à surveiller", "to watch"],
  poor: ["demande une action", "needs action"],
  unknown: ["inconnue", "unknown"],
} as const;
const TIP: Record<Tip["id"], [string, string]> = {
  drives: ["sauvegarder les fichiers : un disque est signalé en mauvais état", "back up files: a drive is reported failing"],
  battery: ["envisager de remplacer la batterie", "consider replacing the battery"],
  protection: ["réactiver l'antivirus ou le pare-feu", "turn the antivirus or firewall back on"],
  disk: ["libérer de l'espace sur le disque système", "free up space on the system disk"],
  scan: ["lancer un entretien : aucun depuis plus de sept jours", "run a checkup: none for over seven days"],
  quarantine: ["vider la quarantaine pour libérer son espace", "empty the quarantine to free its space"],
  startup: ["réduire les programmes lancés au démarrage", "reduce startup programs"],
};

export function factsOf({ analyses: a, readings: r, scan, locale }: Known): Fact[] {
  const l = (fr: string, en: string) => (locale === "fr" ? fr : en);
  const p = (x: readonly [string, string]) => l(x[0], x[1]);
  const size = (n: number) => formatBytes(n, locale);
  const out: Fact[] = [];
  const put = (of: Topic, fr: string, en: string) => out.push({ of, text: l(fr, en) });

  if (r) {
    const checks = checksOf(r);
    put("health", `Santé générale : ${p(LEVEL[levelOf(checks)])}.`, `Overall health: ${p(LEVEL[levelOf(checks)])}.`);
    for (const c of checks) out.push({ of: "health", text: `${p(CHECK[c.id])}${l(" : ", ": ")}${p(STATE[c.state])}.` });
    const disk = r.snap?.disks.find((d) => d.is_system);
    if (disk) put("health", `Disque système : ${size(disk.available)} libres sur ${size(disk.total)}.`, `System disk: ${size(disk.available)} free of ${size(disk.total)}.`);
    if (r.snap?.memory_total && r.snap.memory_used != null) put("health", `Mémoire : ${size(r.snap.memory_used)} utilisés sur ${size(r.snap.memory_total)}.`, `Memory: ${size(r.snap.memory_used)} used of ${size(r.snap.memory_total)}.`);
    for (const tip of tipsOf(r)) put("health", `Recommandation : ${p(TIP[tip.id])}.`, `Recommendation: ${p(TIP[tip.id])}.`);
    const kept = r.quarantine ? sum(r.quarantine.operations.map((o) => o.bytes_in_quarantine)) : 0;
    if (kept > 0) put("recovery", `La quarantaine garde ${size(kept)}, encore récupérables.`, `The quarantine holds ${size(kept)}, still recoverable.`);
  }
  if (scan) {
    const h = scanHealth(scan);
    for (const of of ["cleanup", "home"] as const) {
      put(of, `Nettoyage : ${h.foundCount} fichiers inutiles trouvés, ${size(h.foundBytes)}.`, `Cleanup: ${h.foundCount} junk files found, ${size(h.foundBytes)}.`);
      if (h.partial) put(of, "Analyse incomplète : certains dossiers n'ont pas pu être lus entièrement.", "Incomplete scan: some folders could not be fully read.");
    }
  }
  const apps = a.applications.data;
  if (apps) {
    put("apps", `${apps.apps.length} applications installées.`, `${apps.apps.length} installed apps.`);
    const old = a.updates.data?.supported ? a.updates.data.list.length : null;
    if (old !== null) put("apps", `${old} mises à jour d'applications disponibles.`, `${old} app updates available.`);
  }
  const perf = a.performance.data;
  if (perf) {
    put("startup", `${filterStartup(perf.entries, "on").length} programmes se lancent au démarrage.`, `${filterStartup(perf.entries, "on").length} programs launch at startup.`);
    const broken = brokenStartup([...perf.entries, ...(perf.background ?? [])]).length;
    if (broken) put("startup", `${broken} éléments de démarrage visent un programme disparu.`, `${broken} startup items point to a missing program.`);
  }
  const clutter = a.myclutter.data;
  if (clutter) {
    if (clutter.dups) put("storage", `Doublons exacts : ${size(clutter.dups.wasted_bytes)} récupérables dans ${clutter.dups.total_groups} groupes.`, `Exact duplicates: ${size(clutter.dups.wasted_bytes)} recoverable across ${clutter.dups.total_groups} groups.`);
    if (clutter.similar) put("storage", `${clutter.similar.total_groups} groupes d'images similaires.`, `${clutter.similar.total_groups} groups of similar images.`);
    if (clutter.files.length) put("storage", `Plus gros fichier : ${size(Math.max(...clutter.files.map((f) => f.size)))}.`, `Largest file: ${size(Math.max(...clutter.files.map((f) => f.size)))}.`);
  }
  const lens = a.spacelens.data;
  if (lens) put("spacelens", `Dossier analysé : ${size(lens.summary.total_bytes)} au total.`, `Scanned folder: ${size(lens.summary.total_bytes)} in total.`);
  const s = a.protection.data?.security;
  if (s) {
    const c = checksOf({ snap: null, history: null, quarantine: null, startup: undefined, security: s }).find((x) => x.id === "protection")!;
    put("security", `Antivirus et pare-feu de Windows : ${p(STATE[c.state])}.`, `Windows antivirus and firewall: ${p(STATE[c.state])}.`);
  }
  const av = a.antivirus.snapshot();
  if (av.s === "result") put("security", `Dernière analyse antivirus : ${av.names.length} menaces trouvées.`, `Last antivirus scan: ${av.names.length} threats found.`);
  return out;
}

/** À quoi sert le module et ce qu'on peut y faire sans risque : base de la réponse intégrée. */
const ABOUT: Record<Topic, [string, string]> = {
  health: ["Ce bilan réunit l'espace disque, la mémoire, la protection et l'état du matériel. Un point « non lu » n'est pas une panne : Windows n'a simplement pas donné l'information.", "This report combines disk space, memory, protection and hardware health. A “not read” item is not a fault: Windows simply did not provide it."],
  home: ["L'Entretien intelligent passe en revue les modules principaux. « Exécuter » ne traite que ce qui est coché.", "Smart Care reviews the main modules. “Run” only handles what is ticked."],
  cleanup: ["Ce sont surtout des caches et des fichiers temporaires : Windows et vos applications les recréent au besoin. Vous pouvez tout examiner et décocher avant de nettoyer.", "These are mostly caches and temporary files: Windows and your apps recreate them as needed. You can review and untick anything before cleaning."],
  security: ["Cet écran indique si l'antivirus et le pare-feu sont actifs, et permet de lancer une analyse antivirus.", "This screen shows whether the antivirus and firewall are on, and lets you run an antivirus scan."],
  startup: ["Moins de programmes au démarrage, c'est un PC prêt plus vite. Désactiver un élément ne supprime pas le programme, et c'est réversible.", "Fewer startup programs means a PC that is ready sooner. Disabling an item does not remove the program, and it is reversible."],
  apps: ["Désinstallez ici ce que vous n'utilisez plus et gardez le reste à jour : les mises à jour corrigent souvent des failles.", "Uninstall what you no longer use and keep the rest updated: updates often fix security flaws."],
  storage: ["Ce sont vos fichiers personnels : rien n'est coché à votre place. Un exemplaire de chaque doublon est toujours gardé, et le reste part à la Corbeille.", "These are your personal files: nothing is ticked for you. One copy of each duplicate is always kept, and the rest goes to the Recycle Bin."],
  spacelens: ["Chaque bulle est un dossier, d'autant plus grosse qu'il pèse lourd. Ouvrez les plus grosses pour trouver ce qui prend la place.", "Each bubble is a folder, sized by weight. Open the largest ones to find what takes up space."],
  recovery: ["La quarantaine garde ce qui a été nettoyé. Vous pouvez tout remettre en place ; l'espace n'est libéré qu'en la vidant.", "The quarantine keeps what was cleaned. You can restore everything; space is only freed once you empty it."],
  monitor: ["La surveillance montre le processeur, la mémoire et les disques en direct.", "The monitor shows processor, memory and disks live."],
};

const RULES: [string, string] = [
  `Tu es l'Assistant de CleanPeak, une application d'entretien de PC sous Windows. Tu parles à une personne qui ne connaît pas l'informatique.
- Réponds en français, en 120 mots au plus, sans jargon. Commence par la réponse. Listes courtes si utile.
- Appuie-toi uniquement sur les FAITS ci-dessous pour parler de ce PC. Si l'information n'y est pas, dis que tu ne l'as pas et quel module l'obtient. N'invente jamais un chiffre.
- Tu ne peux rien exécuter, supprimer ni modifier : ne prétends jamais l'avoir fait. C'est la personne qui agit dans un module.
- Ne propose jamais de commande, de modification du registre, de formatage, de réinstallation de Windows, ni de logiciel à télécharger.
- Pour proposer d'ouvrir un module, écris son repère à la fin, deux au plus : [[home]] Entretien intelligent, [[cleanup]] Nettoyage, [[security]] Protection, [[startup]] Performances, [[apps]] Applications, [[storage]] Mes fichiers inutiles, [[spacelens]] Télescope, [[recovery]] Quarantaine, [[monitor]] Surveillance.`,
  `You are the Assistant of CleanPeak, a Windows PC care app. You are talking to someone who is not technical.
- Answer in English, in at most 120 words, without jargon. Start with the answer. Use short lists when helpful.
- Rely only on the FACTS below when talking about this PC. If something is missing, say you don't have it and which module provides it. Never invent a number.
- You cannot run, delete or change anything: never claim you did. The person acts inside a module.
- Never suggest commands, registry edits, formatting, reinstalling Windows or software to download.
- To suggest opening a module, write its tag at the end, two at most: [[home]] Smart Care, [[cleanup]] Cleanup, [[security]] Protection, [[startup]] Performance, [[apps]] Applications, [[storage]] My Clutter, [[spacelens]] Space Lens, [[recovery]] Quarantine, [[monitor]] Monitor.`,
];

export function briefOf(topic: Topic | null, known: Known): Brief {
  const l = (x: readonly [string, string]) => x[known.locale === "fr" ? 0 : 1];
  const facts = factsOf(known);
  const mine = topic ? facts.filter((f) => f.of === topic) : [];
  const none = l(["Aucune lecture pour l'instant.", "Nothing has been read yet."]);
  const unique = [...new Set(facts.map((f) => f.text))];
  let system = `${l(RULES)}\n\n${l(["FAITS", "FACTS"])} :\n${unique.length ? unique.map((f) => `- ${f}`).join("\n") : none}`;
  if (topic) system += `\n\n${l(["SUJET DE LA QUESTION", "SUBJECT OF THE QUESTION"])} :\n${l(ABOUT[topic])}`;
  return {
    system,
    builtin: topic ? { text: `${l(ABOUT[topic])}${mine.length ? `\n\n${mine.map((f) => `- ${f.text}`).join("\n")}` : ""}`, links: topic === "health" ? [] : [topic] } : null,
  };
}
