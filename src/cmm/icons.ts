// Icônes modules extraites du CAR CleanMyMac X 4.15.15 (512×512 PNG)
import SmartScanModuleIcon from "./icons/SmartScanModuleIcon.png";
import SystemJunkModuleIcon from "./icons/SystemJunkModuleIcon.png";
import MailAttachmentsModuleIcon from "./icons/MailAttachmentsModuleIcon.png";
import PhotoJunkModuleIcon from "./icons/PhotoJunkModuleIcon.png";
import TrashBinsModuleIcon from "./icons/TrashBinsModuleIcon.png";
import LAOFModuleIcon from "./icons/LAOFModuleIcon.png";
import MalwaresModuleIcon from "./icons/MalwaresModuleIcon.png";
import PrivacyModuleIcon from "./icons/PrivacyModuleIcon.png";
import MaintenanceModuleIcon from "./icons/MaintenanceModuleIcon.png";
import OptimizationModuleIcon from "./icons/OptimizationModuleIcon.png";
import UninstallerModuleIcon from "./icons/UninstallerModuleIcon.png";
import UpdaterModuleIcon from "./icons/UpdaterModuleIcon.png";
import ExtensionsModuleIcon from "./icons/ExtensionsModuleIcon.png";
import FileManagerModuleIcon from "./icons/FileManagerModuleIcon.png";
import ShredderModuleIcon from "./icons/ShredderModuleIcon.png";

export const MODULE_ICONS = {
  home:         SmartScanModuleIcon,
  "system-junk": SystemJunkModuleIcon,
  mail:         MailAttachmentsModuleIcon,
  photos:       PhotoJunkModuleIcon,
  trash:        TrashBinsModuleIcon,
  laof:         LAOFModuleIcon,
  malware:      MalwaresModuleIcon,
  privacy:      PrivacyModuleIcon,
  maintenance:  MaintenanceModuleIcon,
  optimization: OptimizationModuleIcon,
  apps:         UninstallerModuleIcon,
  updater:      UpdaterModuleIcon,
  extensions:   ExtensionsModuleIcon,
  files:        FileManagerModuleIcon,
  shredder:     ShredderModuleIcon,
} as const;
