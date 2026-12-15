//! Inventaire des programmes au démarrage, en lecture seule. STUB.
use crate::types::{PlatformError, StartupEntry};
pub fn list() -> Result<Vec<StartupEntry>, PlatformError> {
    Err(PlatformError::Unsupported)
}
