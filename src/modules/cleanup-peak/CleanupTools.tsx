import { useState } from "react";
import { Disc3, Mail, MonitorCog, Search, Shredder, Smartphone } from "lucide-react";
import { api, ApiError } from "../../bridge/api";
import type { DiskAction, FileTool, ToolReport, ToolRow } from "../../bridge/types";
import { Dialog } from "../../components/ui";
import { useI18n, type T } from "../../i18n";
import { Manager, type MItem } from "../../peak/Manager";
import { ExecCard } from "../../peak/Exec";

const icons = { apple: Smartphone, system: MonitorCog, mail: Mail, images: Disc3, shred: Shredder };
type Tool = FileTool | "system";
const tools = Object.keys(icons) as Tool[];
const actions: DiskAction[] = ["logs", "updates", "delivery", "thumbnails", "previous"];
const key = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function toolItem(r: ToolRow, t: T, tool: Tool): MItem {
  const d = r.device;
  const unknown = t("common.unknown");
  const blocked = d?.unreadable ? t("tools.unreadable") : r.blocked
    ? tool === "images" && r.blocked === "protected" ? t("tools.refused") : t("skip." + r.blocked)
    : undefined;
  const name = d ? d.name ?? t("tools.apple") : r.name?.split(/[\\/]/).pop() ?? unknown;
  const detail = d ? [
    d.model ?? unknown, "iOS / iPadOS " + (d.version ?? unknown),
    t(d.encrypted === null ? "tools.unknown" : d.encrypted ? "tools.encrypted" : "tools.plain"),
    d.last && t("tools.last"),
  ].filter(Boolean).join(" · ") : r.name;
  return { id: r.id, name, size: r.size, blocked,
    sub: [blocked, detail].filter(Boolean).join(" · "),
    date: d ? (d.date ? Date.parse(d.date) / 1000 : null) : r.modified,
    note: d && !d.date ? unknown : undefined,
  };
}

export function CleanupTools({ enabled, demo, working }: { enabled: boolean; demo: boolean; working: (value: boolean) => void }) {
  const { t } = useI18n();
  const [tool, setTool] = useState<Tool>("apple");
  const [query, setQuery] = useState("");
  const [report, setReport] = useState<ToolReport | null>(null);
  const [available, setAvailable] = useState<DiskAction[] | null>(null);
  const [selected, setSelected] = useState(new Set<string>());
  const [busy, setBusy] = useState<"scan" | "apply" | null>(null);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [ack, setAck] = useState(false);
  const clear = () => {
    setReport(null);
    setAvailable(null);
    setSelected(new Set());
    setMessage("");
  };
  const error = (e: unknown) => setMessage(e instanceof ApiError && e.code === "busy" ? t("tools.busy") : e instanceof Error ? e.message : String(e));
  const scan = async () => {
    clear();
    setBusy("scan");
    working(true);
    try {
      if (tool === "system") setAvailable(await api.systemCleaners());
      else setReport(await api.toolScan(tool));
    } catch (e) { error(e); }
    finally { setBusy(null); working(false); }
  };
  const apply = async () => {
    if (!confirm || busy) return;
    setConfirm(null);
    setBusy("apply");
    working(true);
    clear();
    try {
      if (tool === "system") {
        await api.systemClean(actions.filter((a) => confirm.includes(a)), ack);
        setMessage(t("tools.done"));
      } else if (report) {
        const o = await api.toolApply(report.session, confirm, ack);
        setMessage([t("tools.result", { done: o.moved, total: o.requested }), ...o.skipped.map((s) => s.count + " " + t("skip." + s.reason)), o.warning].filter(Boolean).join(" "));
      }
    } catch (e) { error(e); }
    finally { setBusy(null); working(false); }
  };
  const Icon = icons[tool];
  const name = t("tools." + tool);
  const read = t(tool === "system" ? "tools.list" : tool === "shred" ? "tools.pick" : "cm.btn.scan");
  const run = t(tool === "system" ? "tools.run" : tool === "shred" ? "tools.erase" : tool === "images" ? "tools.trash" : "tools.quarantine");
  const warning = confirm?.includes("previous") ? t("tools.rollback") :
    report?.rows.some((r) => confirm?.includes(r.id) && r.device?.last) ? t("tools.warn") : null;
  const list = tools.map((id) => {
    const Icon = icons[id];
    return { id, name: t("tools." + id), sub: t("tools." + id + ".note"), glyph: <Icon aria-hidden /> };
  }).filter((g) => key(g.name + " " + g.sub).includes(key(query)));
  const items = available ? actions.map((id) => ({
    id, name: t("tools." + id), blocked: available.includes(id) ? undefined : t("common.unavailable"),
    sub: !available.includes(id) ? t("common.unavailable") : id === "previous" ? t("tools.rollback") : undefined,
  })) : report?.rows.map((r) => toolItem(r, t, tool)) ?? [];
  const loaded = !!report || !!available;
  if (busy === "apply") return <section className="cc5"><ExecCard hero="cleanup" title={run} done={false} rows={[{ id: tool, label: name, state: "run" }]} /></section>;
  return <section className={loaded ? "cc5 ct" : "cc5 ct ct-start"}>
    <Manager key={tool} title={name} text={t("tools." + tool + ".text")}
      groups={{ title: t("tools.title"), text: t("tools.side"), list, active: tool,
        header: <>
          <label className="ct-search"><Search aria-hidden /><input type="search" aria-label={t("tools.search")} placeholder={t("tools.search")} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          {!list.length && <p>{t("tools.none")}</p>}
        </>,
        onActive: (id) => { if (!busy && id !== tool) { clear(); setTool(id as Tool); } },
      }}
      head={<div className="ct-head" role="status">
        {!loaded && <Icon aria-hidden />}
        {!enabled && <p>{t(demo ? "app.demo" : "common.unavailable")}</p>}
        {message && <p>{message}</p>}
        {!!report?.issues.length && <p>{t("tools.partial")} {report.issues.map((s) => t("skip." + s)).join(", ")}</p>}
        {loaded && <button className="btn small" onClick={scan}>{read}</button>}
      </div>}
      items={items} selected={selected} onSelected={setSelected} sorts={tool === "system" ? ["given"] : ["size", "name", "date"]}
      empty={busy ? t("common.loading") : loaded && !report?.issues.length ? t("tools.empty") : ""}
      action={loaded ? { label: run, disabled: !selected.size || !enabled, onClick: () => { setAck(false); setConfirm([...selected]); } }
        : { label: busy ? t("common.loading") : read, disabled: !enabled || !!busy, onClick: scan }}
      summary={!loaded ? t("tools." + tool + ".note") : undefined}
    />
    {confirm && <Dialog title={t("tools.confirm", { count: confirm.length })} onClose={() => setConfirm(null)}
      actions={<><button className="btn" autoFocus onClick={() => setConfirm(null)}>{t("common.cancel")}</button>
        <button className="btn danger" disabled={!!warning && !ack} onClick={apply}>{run}</button></>}>
      <p>{t("tools." + tool + ".text")}</p>
      <ul className="ct-confirm">{items.filter((i) => selected.has(i.id)).map((i) => <li key={i.id}>{i.name} {i.sub}</li>)}</ul>
      {warning && <><p><strong>{warning}</strong></p><label><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> {t("tools.ack")}</label></>}
    </Dialog>}
  </section>;
}
