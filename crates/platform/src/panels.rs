//! Ouverture de panneaux système depuis une liste fermée. STUB.
use crate::types::{PlatformError, SystemPanel};
use std::path::Path;
pub fn open(_panel: SystemPanel) -> Result<(), PlatformError> { Err(PlatformError::Unsupported) }
/// Affiche un fichier ou dossier dans l'explorateur (sélectionné).
pub fn reveal(_path: &Path) -> Result<(), PlatformError> { Err(PlatformError::Unsupported) }
