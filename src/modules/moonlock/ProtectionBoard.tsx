// Résultats de Protection (démonstration, 14 min 58 s) : état du PC à gauche, accès à la caméra et au
// micro, fichiers temporaires des navigateurs, éléments récents. Le tableau de bord et l'analyse au
// dessin de Moonlock s'ouvrent depuis ces cartes. Une carte sans lecture réelle n'existe pas.

import { Camera, Mic } from "lucide-react";
import { useState } from "react";
import { api } from "../../bridge/api";
import type { AppPermission, CandidateView, DeletionMode, PrivacyDevice } from "../../bridge/types";
import { useStore } from "../../app/store";
import { BROWSER_NAME, BROWSER_OF, browsersOf, useCloseApps } from "../../cmm5/CloseApps";
import type { Job } from "../../cmm5/job";
import { Manager } from "../../cmm5/Manager";
import { BULLET_ICONS } from "../../cmm5/modules";
import { Dialog, ErrorNote } from "../../components/ui";
import { useI18n, type T } from "../../i18n";
import { formatBytes, formatDay, formatNumber } from "../../lib/format";
import { Board, type BoardCard } from "../live/Board";
import { activeAntivirus, sum } from "../live/facts";
import { protectionLevel, type ProtectionData } from "./facts";

const icon = (n: string) => BULLET_ICONS(`${n}.png`);

/** Applications autorisées (une application qui a les deux accès compte une fois). */
export const allowedApps = (l: readonly AppPermission[]) => new Set(l.filter((p) => p.allowed === true).map((p) => p.name)).size;

export const browserFiles = (l: readonly CandidateView[]) => l.filter((c) => c.rule_id in BROWSER_OF);

export function browserJob(t: T, locale: "fr" | "en", files: CandidateView[], stop: () => void, go: (ids: string[]) => Promise<{ moved: number; requested: number; bytes_moved: number }>): Job {
  const of = (r: string) => files.filter((f) => f.rule_id === r);
  const rules = [...new Set(files.map((f) => f.rule_id))];
  return {
    title: t("pb.browsers.running"),
    history: t("exec.history", { module: t("cm.card.protection") }),
    rows: rules.map((r) => ({ id: r, label: BROWSER_NAME[BROWSER_OF[r]], icon: icon("privacy-check"), detail: formatBytes(sum(of(r).map((f) => f.size)), locale) })),
    stop,
    go: async ({ set, stopped }) => {
      const off = await api.onCleanProgress((steps) => {
        for (const s of steps)
          if (s.seen > 0) set(s.rule_id, s.seen < s.total ? "run" : s.moved === s.total ? "ok" : "skip", formatBytes(s.bytes, locale));
      });
      try {
        if (stopped()) throw new Error(t("cm.sc.cancelledTitle"));
        const o = await go(files.map((f) => f.id));
        const ok = o.moved === o.requested;
        return {
          ok,
          title: ok ? t("pb.browsers.done", { size: formatBytes(o.bytes_moved, locale) }) : t("pb.browsers.partial"),
          text: ok ? undefined : t("pb.browsers.partialText", { count: formatNumber(o.requested - o.moved, locale) }),
        };
      } finally {
        off();
      }
    },
  };
}

export function ProtectionBoard({ data, review, update, run }: { data: ProtectionData; review: (key: string) => void; update: (f: (d: ProtectionData) => ProtectionData) => void; run: (key: string, job: Job) => void }) {
  const { t, locale } = useI18n();
  const { info, demo, go, scan, clean, stopClean, cleaning, freshDeletionMode, planExpired } = useStore();
  const { ask, dialog } = useCloseApps();
  const [confirm, setConfirm] = useState<"recent" | { files: CandidateView[]; session: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const level = protectionLevel(data);
  const n = (x: number) => formatNumber(x, locale);
  const files = scan.report ? browserFiles(scan.report.candidates) : [];
  const off = demo || !info.capabilities.cleanup || cleaning;

  const launch = (list: CandidateView[], mode: DeletionMode) => run("browsers", browserJob(t, locale, list, stopClean, (ids) => clean(mode, ids)));
  const cleanBrowsers = async () => {
    setError(null);
    if (planExpired()) return setError(new Error(t("cm.sc.runDisabledExpired")));
    try {
      const session = scan.report?.session_id ?? "";
      if (!(await ask(files.map((f) => f.rule_id)))) return;
      // Relu au dernier moment : le mode a pu changer dans Réglages.
      const mode = await freshDeletionMode();
      if (mode === "permanent") setConfirm({ files, session });
      else launch(files, mode);
    } catch (e) {
      setError(e);
    }
  };
  const clearRecent = () =>
    run("recent", {
      title: t("pb.recent.running"),
      history: t("exec.history", { module: t("cm.card.protection") }),
      rows: [{ id: "recent", label: t("pb.recent.row"), icon: icon("reveal-hidden-files"), detail: n(data.recent ?? 0) }],
      go: async ({ set }) => {
        set("recent", "run");
        const left = await api.recentClear();
        update((d) => ({ ...d, recent: left }));
        set("recent", left === 0 ? "ok" : "skip");
        return { ok: left === 0, title: t(left === 0 ? "pb.recent.done" : "pb.recent.partial"), text: left === 0 ? undefined : t("pb.recent.partialText", { count: n(left) }) };
      },
    });

  const apps = data.permissions ? allowedApps(data.permissions) : 0;
  const av = data.security ? activeAntivirus(data.security)[0] : undefined;
  const names = browsersOf(files.map((f) => f.rule_id)).map((b) => BROWSER_NAME[b]);
  const cards: BoardCard[] = [
    {
      id: "state",
      title: t(`cm.care.pr.${level}`),
      text: av ? t("pb.state.av", { name: av }) : t(`ml.level.${level}.text`),
      icons: [icon("malware-removal"), icon("security-check")],
      actions: [
        { label: t("pb.dash"), onClick: () => review("dash") },
        { label: t("cm.btn.scan"), onClick: () => review("scanner"), primary: true },
      ],
    },
    ...(data.permissions && data.permissions.length > 0
      ? [
          {
            id: "devices",
            title: t(apps === 1 ? "pb.devices.one" : "pb.devices", { count: n(apps) }),
            text: t("pb.devices.text"),
            icons: [icon("apps-permissions")],
            actions: [{ label: t("pb.review"), onClick: () => review("camera") }],
          },
        ]
      : []),
    ...(files.length > 0
      ? [
          {
            id: "browsers",
            title: t("pb.browsers", { size: formatBytes(sum(files.map((f) => f.size)), locale) }),
            text: names.join(", "),
            icons: [icon("privacy-check")],
            actions: [
              { label: t("pb.review"), onClick: () => go("cleanup") },
              { label: t("pb.delete"), onClick: () => void cleanBrowsers(), primary: true, disabled: off || planExpired() },
            ],
          },
        ]
      : []),
    ...(data.recent
      ? [
          {
            id: "recent",
            title: t(data.recent === 1 ? "pb.recent.one" : "pb.recent", { count: n(data.recent) }),
            text: t("pb.recent.text"),
            icons: [icon("reveal-hidden-files")],
            actions: [{ label: t("pb.erase"), onClick: () => setConfirm("recent"), primary: true, disabled: demo }],
          },
        ]
      : []),
  ];
  return (
    <>
      <Board
        title={t(`pb.title.${level}`)}
        action={{ label: t("pb.open"), onClick: () => review("dash") }}
        cards={cards}
        note={error ? <ErrorNote error={error} /> : files.length && planExpired() ? t("cm.sc.runDisabledExpired") : data.privacyErrors?.length ? t("pb.partial", { message: data.privacyErrors[0] }) : undefined}
      />
      {dialog}
      {confirm === "recent" && (
        <Dialog
          title={t("pb.recent.confirm")}
          onClose={() => setConfirm(null)}
          actions={
            <>
              <button className="btn" autoFocus onClick={() => setConfirm(null)}>
                {t("common.cancel")}
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  setConfirm(null);
                  clearRecent();
                }}
              >
                {t("pb.recent.go")}
              </button>
            </>
          }
        >
          <p>{t("pb.recent.confirmText")}</p>
        </Dialog>
      )}
      {confirm && confirm !== "recent" && (
        <Dialog
          title={t("cm.sc.confirm.title")}
          onClose={() => setConfirm(null)}
          actions={
            <>
              <button className="btn" autoFocus onClick={() => setConfirm(null)}>
                {t("common.cancel")}
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  setConfirm(null);
                  if (scan.report?.session_id === confirm.session && !planExpired()) launch(confirm.files, "permanent");
                  else setError(new Error(t("cm.sc.runDisabledExpired")));
                }}
              >
                {t("cm.sc.confirm.go")}
              </button>
            </>
          }
        >
          <p>{t("cm.sc.confirm.body", { count: n(confirm.files.length), size: formatBytes(sum(confirm.files.map((f) => f.size)), locale) })}</p>
        </Dialog>
      )}
    </>
  );
}

/** Feuille « Caméra et micro » : lecture seule, Windows ne documente aucun moyen de retirer l'accès d'une
 *  application depuis une autre ; le bouton ouvre donc la page de Windows où il se retire. */
export function DevicesSheet({ list, active, onActive }: { list: AppPermission[]; active: PrivacyDevice; onActive: (d: PrivacyDevice) => void }) {
  const { t, locale } = useI18n();
  const { demo } = useStore();
  const [error, setError] = useState<unknown>(null);
  const of = (d: PrivacyDevice) => list.filter((p) => p.device === d);
  const rows = of(active);
  const order = (p: AppPermission) => (p.in_use ? 0 : p.allowed === true ? 1 : p.allowed === null ? 2 : 3);
  const Icon = active === "camera" ? Camera : Mic;
  return (
    <Manager
      key={active}
      title={t(`pb.${active}`)}
      text={t(`pb.${active}.text`)}
      groups={{
        title: t("pb.devices.mgr"),
        text: t("pb.devices.mgrText"),
        active,
        onActive: (id) => onActive(id as PrivacyDevice),
        list: (["camera", "microphone"] as const).map((d) => ({
          id: d,
          name: t(`pb.${d}`),
          icon: icon("apps-permissions"),
          badge: n(of(d).length, locale),
        })),
      }}
      items={[...rows].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, locale)).map((p) => ({
        id: p.id,
        name: p.name,
        sub: p.last_used ? t("pb.lastUsed", { date: formatDay(p.last_used, locale) }) : undefined,
        icon: icon("apps-permissions"),
        right: (
          <span className={`pill ${p.in_use ? "warn" : p.allowed === true ? "ok" : ""}`}>
            {p.in_use && <Icon aria-hidden style={{ width: "1em", height: "1em", marginRight: "0.4em" }} />}
            {t(p.in_use ? "pb.inUse" : p.allowed === true ? "pb.allowed" : p.allowed === false ? "pb.denied" : "common.unknown")}
          </span>
        ),
      }))}
      sorts={["given"]}
      empty={t("pb.devices.none")}
      head={error ? <ErrorNote error={error} /> : undefined}
      summary={t("pb.devices.summary", { count: n(allowedApps(rows), locale) })}
      action={{
        label: t("pb.devices.open"),
        disabled: demo,
        reason: demo ? t("app.demo") : undefined,
        onClick: () => {
          setError(null);
          api.privacyOpen(active).catch(setError);
        },
      }}
    />
  );
}
const n = (x: number, locale: "fr" | "en") => formatNumber(x, locale);
