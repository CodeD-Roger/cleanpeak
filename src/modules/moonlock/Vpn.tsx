import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../../bridge/api";
import type { VpnLocation, VpnProvider, VpnProviderId, VpnStatus } from "../../bridge/types";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { ScanButton } from "../../peak/ScanButton";
import "./vpn.css";

const unknown: VpnStatus = { state: "unknown", observed_since: null };
const message = (e: unknown) => e instanceof Error ? e.message : String(e);
export function elapsed(since: number | null, now: number) {
  const seconds = since == null ? 0 : Math.max(0, Math.floor(now / 1000) - since);
  return `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
}
function Sheet({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); return () => ref.current?.close(); }, []);
  return <dialog ref={ref} className="vpn-sheet" onCancel={close} aria-label={title}>
    <header><h2>{title}</h2><button type="button" aria-label="Fermer / Close" onClick={close}>×</button></header>{children}
  </dialog>;
}
function Balloon() {
  return <svg className="vpn-balloon" viewBox="0 0 400 320" aria-hidden="true">
    <defs>
      <radialGradient id="vpn-glass" cx="33%" cy="20%" r="85%"><stop stopColor="#e6f9ff" stopOpacity=".56"/><stop offset=".22" stopColor="#b7d4e4" stopOpacity=".22"/><stop offset=".62" stopColor="#8dd8fb" stopOpacity=".06"/><stop offset="1" stopColor="#a5d9fa" stopOpacity=".3"/></radialGradient>
      <linearGradient id="vpn-rim" x1="0" y1="0" x2=".2" y2="1"><stop stopColor="#e5e7db" stopOpacity=".9"/><stop offset=".18" stopColor="#a7b3bd" stopOpacity=".65"/><stop offset=".55" stopColor="#6b83a6" stopOpacity=".25"/><stop offset=".85" stopColor="#0a1531"/><stop offset="1" stopColor="#c5d6e5" stopOpacity=".7"/></linearGradient>
      <linearGradient id="vpn-active" x1=".2" y1="0" x2=".5" y2="1"><stop stopColor="#6096ff" stopOpacity=".85"/><stop offset=".35" stopColor="#4e8ded" stopOpacity=".65"/><stop offset=".8" stopColor="#152655" stopOpacity=".9"/><stop offset="1" stopColor="#050d2e" stopOpacity=".9"/></linearGradient>
      <linearGradient id="vpn-edge" x2=".8" y2="1"><stop stopColor="#fff" stopOpacity=".9"/><stop offset=".4" stopColor="#a8d1df" stopOpacity=".15"/><stop offset=".85" stopColor="#effbff" stopOpacity=".55"/><stop offset="1" stopColor="#96d1f3" stopOpacity=".12"/></linearGradient>
      <radialGradient id="vpn-glow"><stop stopColor="#3aabff" stopOpacity=".9"/><stop offset="1" stopColor="#2c55ff" stopOpacity="0"/></radialGradient>
      <linearGradient id="vpn-silk" x1="0" x2="1"><stop stopColor="#9db9ca"/><stop offset=".25" stopColor="#fff"/><stop offset=".45" stopColor="#89abc3"/><stop offset=".72" stopColor="#e9f7fe"/><stop offset="1" stopColor="#8baec8"/></linearGradient>
      <filter id="vpn-blur"><feGaussianBlur stdDeviation="9"/></filter>
    </defs>
    <ellipse className="vpn-aura" cx="200" cy="165" rx="172" ry="150" fill="url(#vpn-glow)" filter="url(#vpn-blur)"/>
    <g className="vpn-float">
      <path d="M200 37C266 34 321 88 318 155C315 227 277 274 210 281C144 290 89 251 81 184C68 109 118 42 200 37Z" fill="url(#vpn-glass)" stroke="url(#vpn-rim)" strokeWidth="7"/>
      <path className="vpn-blue-glass" d="M200 37C266 34 321 88 318 155C315 227 277 274 210 281C144 290 89 251 81 184C68 109 118 42 200 37Z" fill="url(#vpn-active)" stroke="url(#vpn-edge)" strokeWidth="1.5"/>
      <path d="M103 109C114 69 151 47 191 45" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".55"/>
      <path d="M99 201C118 259 171 281 221 270" fill="none" stroke="#cdf0ff" opacity=".45" strokeWidth="1.5"/>
      <g fill="none" stroke="url(#vpn-silk)" strokeWidth="7">
        <path d="M199 77C149 78 145 121 171 148L192 173H207L229 148C255 116 245 78 199 77Z"/>
        <path d="M199 78C175 86 177 128 194 171M201 78C225 89 223 131 205 171M200 79V172"/>
        <path d="M192 175L194 190H206L208 175M193 193H207L205 204H196Z" strokeWidth="2.5"/>
      </g>
      <ellipse cx="198" cy="237" rx="37" ry="5" fill="#030b28" opacity=".2" filter="url(#vpn-blur)"/>
    </g>
  </svg>;
}
export function Vpn() {
  const { locale } = useI18n();
  const { demo } = useStore();
  const fr = locale === "fr";
  const txt = (a: string, b: string) => fr ? a : b;
  const [providers, setProviders] = useState<VpnProvider[] | null>(null);
  const [id, setId] = useState<VpnProviderId | "">("");
  const [locations, setLocations] = useState<VpnLocation[] | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [cityBusy, setCityBusy] = useState<string | null>(null);
  const [cityError, setCityError] = useState<string | null>(null);
  const [location, setLocation] = useState<string>();
  const [status, setStatus] = useState(unknown);
  const [error, setError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"providers" | "locations" | null>(null);
  const [draft, setDraft] = useState<string>();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<"connected" | "disconnected" | null>(null);
  const pendingRef = useRef<{ target: string; deadline: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const provider = providers?.find(p => p.id === id);
  const defaultLabel = provider?.default_optimal ? txt("Emplacement optimal", "Optimal location") : txt("Emplacement de l’application", "App location");
  const generation = useRef(0);
  const selected = locations?.find(l => l.id === location);
  useEffect(() => {
    let alive = true;
    api.vpnList().then(rows => {
      if (!alive) return;
      setProviders(rows);
      let stored: string | null = null;
      try { stored = localStorage.getItem("cleanpeak.vpn.provider"); } catch (e) { setError(message(e)); }
      setId(rows.find(p => p.id === stored && p.level !== "absent")?.id ?? rows.find(p => p.level !== "absent")?.id ?? "");
    }, e => { if (alive) setError(message(e)); });
    return () => { alive = false; generation.current++; };
  }, []);
  useEffect(() => {
    let alive = true;
    setLocations(null); setLocation(undefined); setLocationError(null); setExpanded(new Set()); setCityBusy(null); setCityError(null);
    if (provider?.level === "control") api.vpnLocations(provider.id).then(rows => { if (alive) setLocations(rows); }, e => { if (alive) setLocationError(message(e)); });
    return () => { alive = false; };
  }, [provider]);
  useEffect(() => {
    const g = ++generation.current;
    setStatus(unknown); pendingRef.current = null; setPending(null);
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!provider || provider.level === "absent" || provider.profiles && !location) return;
      try {
        const s = await api.vpnStatus(provider.id, provider.profiles ? location : undefined);
        if (g !== generation.current) return;
        setStatus(s); setPollError(null);
        const p = pendingRef.current;
        if (p && (p.target === s.state || Date.now() > p.deadline)) {
          pendingRef.current = null; setPending(null);
          if (p.target !== s.state) setError(txt("La transition n’a pas été confirmée. Vérifie l’application du fournisseur.", "The transition was not confirmed. Check your VPN app."));
        }
      } catch (e) { if (g === generation.current) { setStatus(unknown); setPollError(message(e)); } }
      if (g === generation.current) {
        if (pendingRef.current && Date.now() > pendingRef.current.deadline) {
          pendingRef.current = null; setPending(null);
          setError(txt("La transition n’a pas été confirmée. Vérifie l’application du fournisseur.", "The transition was not confirmed. Check your VPN app."));
        }
        timer = setTimeout(poll, 3000);
      }
    };
    void poll();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { generation.current++; clearTimeout(timer); clearInterval(clock); };
  }, [provider, location, fr]);
  const choose = (p: VpnProvider) => {
    setId(p.id); setSheet(null); setError(null);
    try { localStorage.setItem("cleanpeak.vpn.provider", p.id); } catch (e) { setError(message(e)); }
  };
  const browseCities = async (country: VpnLocation) => {
    if (!provider || cityBusy) return;
    if (expanded.has(country.id)) { setExpanded(old => new Set([...old].filter(id => id !== country.id))); return; }
    if (locations?.some(l => l.id.startsWith(country.id + "."))) { setExpanded(old => new Set(old).add(country.id)); return; }
    const g = generation.current;
    setCityBusy(country.id); setCityError(null);
    try {
      const rows = await api.vpnLocations(provider.id, country.id);
      if (g !== generation.current) return;
      setLocations(old => old?.flatMap(row => row.id === country.id ? [row, ...rows] : [row]) ?? rows);
      setExpanded(old => new Set(old).add(country.id));
    } catch (e) { if (g === generation.current) setCityError(message(e)); }
    finally { if (g === generation.current) setCityBusy(null); }
  };
  const action = async (opening = false) => {
    if (!provider || busy) return;
    const g = generation.current;
    setBusy(true); setError(null);
    try {
      if (opening) await api.vpnOpen(provider.id);
      else {
        const target = status.state === "connected" ? "disconnected" : "connected";
        setPending(target);
        if (target === "connected") await api.vpnConnect(provider.id, location);
        else await api.vpnDisconnect(provider.id, provider.profiles ? location : undefined);
        if (generation.current === g) pendingRef.current = { target, deadline: Date.now() + 45000 };
      }
    } catch (e) { if (generation.current === g) { setError(message(e)); setPending(null); pendingRef.current = null; } }
    finally { setBusy(false); }
  };
  const connected = status.state === "connected";
  const transition = pending !== null || status.state === "connecting" || status.state === "disconnecting";
  const canAct = !demo && provider?.level === "control" && (connected || status.state === "disconnected") && (!provider.profiles || !!location) && !busy && !transition;
  return <section className={`vpn-stage${connected ? " vpn-on" : ""}`} aria-label="VPN">
    <button className="vpn-provider" type="button" disabled={busy || transition} onClick={() => setSheet("providers")}>
      {provider?.name ?? txt("Choisir un fournisseur", "Choose a provider")} <span aria-hidden="true">⌄</span>
    </button>
    <Balloon />
    <div className="vpn-copy">
      <h1>{connected ? txt("VPN activé", "VPN active") : "VPN"}</h1>
      <p className="vpn-status" role="status">{transition ? pending === "disconnected" || status.state === "disconnecting" ? txt("Arrêt du VPN…", "Stopping VPN…") : txt("Attache ta ceinture virtuelle, on décolle.", "Fasten your virtual seatbelt.") : connected ? txt(`Connexion constatée depuis ${elapsed(status.observed_since, now)}`, `Connection observed for ${elapsed(status.observed_since, now)}`) : provider?.level === "open" || provider?.level === "control" && status.state === "unknown" ? txt("État inconnu", "Unknown status") : txt("Démarre le VPN pour remplacer ton adresse IP par une autre dans le monde.", "Start your VPN to use another IP address around the world.")}</p>
      {transition && <progress aria-label={txt("Connexion au VPN", "VPN connection")}/>}
      {selected && <p className="vpn-requested">{txt("Emplacement demandé", "Requested location")} · {selected.label}</p>}
      {provider?.level === "control" && <button className="vpn-location" type="button" disabled={!locations?.length || busy || transition || connected} onClick={() => { setDraft(location); setQuery(""); setSheet("locations"); }}>
        <span aria-hidden="true">◎</span> {selected?.label ?? (provider.profiles ? txt("Choisir un profil VPN", "Choose a VPN profile") : defaultLabel)} <span aria-hidden="true">⌄</span>
      </button>}
      {provider?.error && <p className="vpn-error" role="alert">{provider.error}</p>}
      {provider?.level === "control" && provider.can_open && <button className="vpn-open" type="button" disabled={demo || busy} onClick={() => void action(true)}>{txt(`Ouvrir ${provider.name}`, `Open ${provider.name}`)}</button>}
      {locationError && <p className="vpn-error" role="alert">{locationError}</p>}
      {pollError && <p className="vpn-error" role="alert">{pollError}</p>}
      {error && <p className="vpn-error" role="alert">{error}</p>}
      {!provider && <p className="vpn-note">{providers ? txt("Aucun VPN installé détecté. Installe et configure ton fournisseur, puis rouvre cet écran.", "No installed VPN detected. Install and configure your provider, then reopen this screen.") : txt("Recherche des applications installées…", "Looking for installed apps…")}</p>}
      {provider?.level === "open" && <p className="vpn-note">{txt("Le pilotage complet n’est pas disponible pour cette application sur ce système.", "Full control is unavailable for this app on this system.")}</p>}
    </div>
    {provider?.level === "open" ? <ScanButton module="protection" className="vpn-start" label={txt(`Ouvrir ${provider.name}`, `Open ${provider.name}`)} disabled={demo || !provider.can_open || busy} reason={!provider.can_open ? txt("Exécutable officiel introuvable", "Official executable not found") : undefined} onClick={() => void action(true)}/> :
      <ScanButton module="protection" className="vpn-start" label={connected ? txt("Arrêter", "Stop") : txt("Démarrer", "Start")} disabled={!canAct} onClick={() => void action()} live={!connected} reason={!provider ? txt("Non installé", "Not installed") : undefined} />}
    {sheet === "providers" && <Sheet title={txt("Ton fournisseur VPN", "Your VPN provider")} close={() => setSheet(null)}>
      <p>{txt("Le compte se configure dans l’application du fournisseur.", "Set up your account in the provider’s app.")}</p>
      <div className="vpn-options" tabIndex={0}>{providers?.map(p => <button type="button" key={p.id} disabled={p.level === "absent"} onClick={() => choose(p)}><span>{p.name}</span><small>{p.level === "control" ? txt("Pilotable", "Controllable") : p.level === "open" ? txt("Détecté seulement", "Detected only") : txt("Non installé", "Not installed")}</small></button>)}</div>
    </Sheet>}
    {sheet === "locations" && <Sheet title={txt("Sélecteur d’emplacement", "Location selector")} close={() => setSheet(null)}>
      <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={txt("Rechercher", "Search")} aria-label={txt("Rechercher un emplacement", "Search locations")}/>
      <div className="vpn-options" role="radiogroup" aria-label={txt("Emplacement", "Location")}>
        {!provider?.profiles && <label><input type="radio" name="vpn-location" checked={draft === undefined} onChange={() => setDraft(undefined)}/>{defaultLabel}</label>}
        {locations?.filter(l => (!l.id.includes(".") || expanded.has(l.id.split(".")[0])) && l.label.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(l => <div className={`vpn-location-row${l.id.includes(".") ? " vpn-city" : ""}`} key={l.id}>
          <label><input type="radio" name="vpn-location" checked={draft === l.id} onChange={() => setDraft(l.id)}/>{l.label}</label>
          {l.children && <button type="button" aria-label={txt(`Villes de ${l.label}`, `Cities in ${l.label}`)} aria-expanded={expanded.has(l.id)} disabled={cityBusy !== null} onClick={() => void browseCities(l)}>{cityBusy === l.id ? "…" : expanded.has(l.id) ? "−" : txt("Villes", "Cities")}</button>}
        </div>)}
      </div>
      {cityError && <p role="alert">{cityError}</p>}
      <footer><button type="button" disabled={provider?.profiles && !draft} onClick={() => { setLocation(draft); setSheet(null); }}>{txt("Enregistrer", "Save")}</button></footer>
    </Sheet>}
  </section>;
}
