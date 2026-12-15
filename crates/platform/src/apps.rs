//! Inventaire des applications installées. STUB.
use crate::types::{InstalledApp, PlatformError};
pub fn list() -> Result<Vec<InstalledApp>, PlatformError> {
    Err(PlatformError::Unsupported)
}
