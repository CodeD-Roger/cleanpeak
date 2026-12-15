//! Résolution des dossiers connus. STUB.
use ardoise_core::scan::Roots;
use std::path::PathBuf;
/// Racines des règles de nettoyage (`%LOCALAPPDATA%`, `%TEMP%`).
pub fn cleanup_roots() -> Roots { Roots::default() }
/// Dossier de données d'Ardoise (`%LOCALAPPDATA%\Ardoise`).
pub fn data_dir() -> Option<PathBuf> { None }
/// Dossier personnel de l'utilisateur (point de départ du module Stockage).
pub fn home_dir() -> Option<PathBuf> { None }
