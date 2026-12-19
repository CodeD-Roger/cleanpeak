import { createContext, useContext, useState, type ReactNode } from "react";
export type MoonlockTool = "dash" | "scanner" | "system" | "coach" | "vpn" | "systemList" | "coachList" | "all";
interface Navigation { tool: MoonlockTool | null; show: (tool: MoonlockTool | null) => void; busy: boolean; setBusy: (busy: boolean) => void }
const Context = createContext<Navigation | null>(null);
export function MoonlockNavigation({ children }: { children: ReactNode }) {
  const [tool, show] = useState<MoonlockTool | null>(null);
  const [busy, setBusy] = useState(false);
  return <Context.Provider value={{ tool, show, busy, setBusy }}>{children}</Context.Provider>;
}
export function useMoonlockNavigation() {
  const context = useContext(Context);
  if (!context) throw new Error("Navigation Protection absente");
  return context;
}
