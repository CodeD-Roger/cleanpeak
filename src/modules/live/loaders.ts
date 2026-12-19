import { api } from "../../bridge/api";
import type { Analyses, AppsData, ClutterDups, Loader, Tree } from "../../app/analyses";
import type { T } from "../../i18n";
import { formatBytes, formatNumber } from "../../lib/format";
import type { ProtectionData } from "../moonlock/facts";
import type { PerformanceData } from "../PerformanceManager";
import type { FolderTarget } from "./folder";

const message = (e: unknown) => e instanceof Error ? e.message : String(e);

export const applications: Loader<AppsData> = async () => {
  const store = api.storeList().then(
    (l) => ({ l, storeError: null }),
    (e: unknown) => ({ l: [], storeError: message(e) }),
  );
  const apps = await api.appsList();
  const { l, storeError } = await store;
  return { apps: [...apps, ...l], removed: [], storeError };
};

export function performanceData(a: Analyses, restart = false): Loader<PerformanceData> {
  return async () => {
    const tasks = api.maintenanceList().then(
      (l) => ({ tasks: l, tasksError: null }),
      (e: unknown) => ({ tasks: [], tasksError: message(e) }),
    );
    const background = api.startupBackground().then(
      (l) => ({ background: l, backgroundError: null }),
      (e: unknown) => ({ background: [], backgroundError: message(e) }),
    );
    const entries = await a.startup.read(api.startupList, { restart });
    return entries && { entries, ...(await tasks), ...(await background) };
  };
}

export async function protectionData(a: Analyses, windows: boolean, restart = false): Promise<ProtectionData> {
  const clam = api.clamavStatus().then(
    (c) => ({ clam: c, clamError: null }),
    (e: unknown) => ({ clam: null, clamError: message(e) }),
  );
  const privacyErrors: string[] = [];
  const optional = <X>(p: Promise<X>) => p.catch((e: unknown) => {
    privacyErrors.push(message(e));
    return null;
  });
  const permissions = windows ? optional(api.privacyPermissions()) : null;
  const recent = windows ? optional(api.recentStatus()) : null;
  const security = windows ? await a.security.read(api.securityStatus, { restart }) : null;
  return { security, ...(await clam), permissions: await permissions, recent: await recent, privacyErrors };
}

export function tree(a: Analyses, target: FolderTarget, t: T, locale: "fr" | "en", explorer = false): Loader<Tree> {
  return async (progress) => {
    // Les numéros de nœuds ne valent que pour le dernier arbre du moteur.
    if (a.myclutter.snapshot().s !== "scanning") a.myclutter.clear();
    a.target = explorer ? "explorer" : target;
    const un = await api.onStorageProgress(([count, bytes]) =>
      progress(t("storage.progress", { count: formatNumber(count, locale), size: formatBytes(bytes, locale) })),
    );
    try {
      const summary = await api.storageScan(explorer ? "explorer" : target);
      if (!summary) return null;
      const [files, level] = await Promise.all([api.storageTopFiles(), api.storageLevel(summary.root_id)]);
      return { summary, files, level };
    } finally {
      un();
    }
  };
}

export function clutter(a: Analyses, target: FolderTarget, t: T, locale: "fr" | "en", restart = false) {
  let stopped = false;
  const load: Loader<ClutterDups> = async (progress, show) => {
    const lens = a.spacelens;
    const relay = () => {
      const p = lens.snapshot();
      if (p.s === "scanning") progress(p.progress);
    };
    const off = lens.subscribe(relay);
    const d = await lens.read(tree(a, target, t, locale), {
      restart: restart || a.target !== target || lens.data?.summary.cancelled,
      stop: api.storageCancel,
    }).finally(off);
    if (!d) return null;
    const partial = { ...d, summary: { ...d.summary, cancelled: true }, dups: null };
    if (stopped || d.summary.cancelled) return partial;
    const downloads = await api.storageFolderFiles(d.summary.scan_id, null).then(
      (f) => ({ downloads: f, downloadsError: null }),
      (e: unknown) => ({ downloads: null, downloadsError: message(e) }),
    );
    show({ ...d, dups: null, ...downloads });
    let similar = false;
    const un = await api.onDuplicatesProgress(([count, bytes]) =>
      progress(similar ? t("sim.progress", { count: formatNumber(count, locale) }) : t("dup.progress", { size: formatBytes(bytes, locale) })),
    );
    try {
      if (stopped) return { ...partial, ...downloads };
      progress(t("dup.progress", { size: formatBytes(0, locale) }));
      const found = { ...d, ...downloads, dups: await api.duplicatesScan(target) };
      if (stopped || found.dups?.cancelled) return found;
      show(found);
      similar = true;
      progress(t("sim.progress", { count: 0 }));
      return { ...found, similar: await api.duplicatesScan(target, true) };
    } finally {
      un();
    }
  };
  return { load, stop: () => { stopped = true; return api.storageCancel(); } };
}
