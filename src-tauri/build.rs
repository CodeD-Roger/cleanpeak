// Les commandes de l'application sont déclarées : seules celles autorisées par
// `capabilities/default.json` sont appelables depuis l'interface.
const COMMANDS: &[&str] = &[
    "app_info",
    "set_appearance",
    "deletion_mode_set",
    "auto_purge_set",
    "quarantine_purge",
    "system_snapshot",
    "scan_start",
    "scan_cancel",
    "cleanup_execute",
    "quarantine_list",
    "quarantine_restore",
    "quarantine_reveal",
    "history_list",
    "settings_get",
    "exclusion_add",
    "exclusion_remove",
    "rule_set_enabled",
    "storage_scan",
    "storage_cancel",
    "storage_level",
    "storage_top_files",
    "storage_reveal",
    "duplicates_scan",
    "duplicates_reveal",
    "personal_trash",
    "apps_list",
    "app_uninstall",
    "leftovers_clean",
    "registry_backups_reveal",
    "startup_list",
    "startup_set_enabled",
    "security_status",
    "defender_scan",
    "defender_cancel",
    "clamav_status",
    "clamav_install",
    "clamav_update",
    "clamav_scan",
    "clamav_cancel",
    "clamav_quarantine",
    "recycle_bin_status",
    "recycle_bin_empty",
    "open_panel",
    "update_check",
    "update_install",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("échec de tauri-build");
}
