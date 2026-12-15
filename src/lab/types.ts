import type { ComponentType } from "react";
import type { ScanFeed, Tier, tiers } from "../motion-engine";

export type ParamDef =
  | { kind: "number"; label: string; min: number; max: number; step: number; unit?: string }
  | { kind: "choice"; label: string; options: string[] }
  | { kind: "bool"; label: string };

export type ParamValues = Record<string, number | string | boolean>;

export interface SceneProps {
  params: ParamValues;
  feed: ScanFeed;
  tier: Tier;
  caps: (typeof tiers)[Tier];
}

export interface SceneDef {
  id: string;
  group: string;
  title: string;
  /** D'où vient la scène, ce qu'elle montre, ce qui la pilote. */
  note: string;
  schema: Record<string, ParamDef>;
  defaults: ParamValues;
  Component: ComponentType<SceneProps>;
}
