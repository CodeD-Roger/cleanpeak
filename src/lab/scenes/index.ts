import type { SceneDef } from "../types";
import { scanRing } from "./ScanRing";
import { mineralStrata } from "./MineralStrata";
import { slateScan } from "./SlateScan";

export const cleanPeakScenes: SceneDef[] = [slateScan, scanRing, mineralStrata];
