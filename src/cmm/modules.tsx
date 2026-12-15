// 14 modules secondaires de CleanMyMac X — textes extraits des localization strings.
import { ModuleView, type ModuleDef } from "./ModuleView";
import { MODULE_ICONS } from "./icons";

const DEFS: Record<string, ModuleDef> = {
  "system-junk": {
    id: "system-junk",
    title: "System Junk",
    description: "Files left behind by your system",
    scanLabel: "Scanning system logs and caches...",
    buttonLabel: "Scan",
    cleanLabel: "Clean",
    nothingLabel: "No junk found",
    icon: MODULE_ICONS["system-junk"],
    accentColor: "#4B9EF5",
  },
  mail: {
    id: "mail",
    title: "Mail Attachments",
    description: "Attachments stored in Apple Mail",
    scanLabel: "Scanning your Mail...",
    buttonLabel: "Scan",
    cleanLabel: "Clean",
    nothingLabel: "No attachments found",
    icon: MODULE_ICONS.mail,
    accentColor: "#5AC8FA",
  },
  photos: {
    id: "photos",
    title: "Photo Junk",
    description: "Similar photos and other junk",
    scanLabel: "Analyzing photos library...",
    buttonLabel: "Scan",
    cleanLabel: "Clean",
    nothingLabel: "No photo junk found",
    icon: MODULE_ICONS.photos,
    accentColor: "#FF9500",
  },
  trash: {
    id: "trash",
    title: "Trash Bins",
    description: "Trash across all drives",
    scanLabel: "Calculating Trash size...",
    buttonLabel: "Scan",
    cleanLabel: "Empty",
    nothingLabel: "Trash is already empty",
    icon: MODULE_ICONS.trash,
    accentColor: "#FF3B30",
  },
  laof: {
    id: "laof",
    title: "Large & Old Files",
    description: "Files taking up most space",
    scanLabel: "Looking for heavy old stuff...",
    buttonLabel: "Scan",
    cleanLabel: "Remove",
    nothingLabel: "Nothing found",
    icon: MODULE_ICONS.laof,
    accentColor: "#FF6B35",
  },
  malware: {
    id: "malware",
    title: "Malware Removal",
    description: "Protects your Mac from threats",
    scanLabel: "Scanning for threats...",
    buttonLabel: "Scan",
    cleanLabel: "Remove",
    nothingLabel: "No threats found",
    icon: MODULE_ICONS.malware,
    accentColor: "#FF3B30",
  },
  privacy: {
    id: "privacy",
    title: "Privacy",
    description: "Remove your digital footprints",
    scanLabel: "Scanning browsers and apps...",
    buttonLabel: "Scan",
    cleanLabel: "Remove",
    nothingLabel: "No traces found",
    icon: MODULE_ICONS.privacy,
    accentColor: "#5856D6",
  },
  maintenance: {
    id: "maintenance",
    title: "Maintenance",
    description: "Optimize and speed up your Mac",
    scanLabel: "Running maintenance scripts...",
    buttonLabel: "View Tasks",
    cleanLabel: "Run",
    nothingLabel: "All tasks up to date",
    icon: MODULE_ICONS.maintenance,
    accentColor: "#34C759",
  },
  optimization: {
    id: "optimization",
    title: "Optimization",
    description: "Free up memory and speed up login",
    scanLabel: "Analyzing startup items...",
    buttonLabel: "Scan",
    cleanLabel: "Run",
    nothingLabel: "Everything is optimized",
    icon: MODULE_ICONS.optimization,
    accentColor: "#30B0C7",
  },
  apps: {
    id: "apps",
    title: "Applications",
    description: "Remove apps and their leftovers",
    scanLabel: "Scanning installed apps...",
    buttonLabel: "Scan",
    cleanLabel: "Uninstall",
    nothingLabel: "No leftovers found",
    icon: MODULE_ICONS.apps,
    accentColor: "#FF9500",
  },
  updater: {
    id: "updater",
    title: "Updater",
    description: "Keep your apps up to date",
    scanLabel: "Checking for updates...",
    buttonLabel: "Check",
    cleanLabel: "Update",
    nothingLabel: "All apps are up to date",
    icon: MODULE_ICONS.updater,
    accentColor: "#34C759",
  },
  extensions: {
    id: "extensions",
    title: "Extensions",
    description: "Manage browser and system extensions",
    scanLabel: "Scanning extensions...",
    buttonLabel: "Scan",
    cleanLabel: "Disable",
    nothingLabel: "No unused extensions",
    icon: MODULE_ICONS.extensions,
    accentColor: "#5AC8FA",
  },
  files: {
    id: "files",
    title: "File Manager",
    description: "Review and clean up large files",
    scanLabel: "Scanning disk space...",
    buttonLabel: "Scan",
    cleanLabel: "Remove",
    nothingLabel: "Nothing to remove",
    icon: MODULE_ICONS.files,
    accentColor: "#4B9EF5",
  },
  shredder: {
    id: "shredder",
    title: "Shredder",
    description: "Securely destroy sensitive files",
    scanLabel: "Shredding files...",
    buttonLabel: "Select Files",
    cleanLabel: "Shred",
    nothingLabel: "No files selected",
    icon: MODULE_ICONS.shredder,
    accentColor: "#8E8E93",
  },
};

export function SystemJunk()   { return <ModuleView def={DEFS["system-junk"]} />; }
export function Mail()         { return <ModuleView def={DEFS.mail} />; }
export function Photos()       { return <ModuleView def={DEFS.photos} />; }
export function Trash()        { return <ModuleView def={DEFS.trash} />; }
export function Laof()         { return <ModuleView def={DEFS.laof} />; }
export function Malware()      { return <ModuleView def={DEFS.malware} />; }
export function Privacy()      { return <ModuleView def={DEFS.privacy} />; }
export function Maintenance()  { return <ModuleView def={DEFS.maintenance} />; }
export function Optimization() { return <ModuleView def={DEFS.optimization} />; }
export function Apps()         { return <ModuleView def={DEFS.apps} />; }
export function Updater()      { return <ModuleView def={DEFS.updater} />; }
export function Extensions()   { return <ModuleView def={DEFS.extensions} />; }
export function Files()        { return <ModuleView def={DEFS.files} />; }
export function Shredder()     { return <ModuleView def={DEFS.shredder} />; }
