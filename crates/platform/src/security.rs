//! État de Windows Security, Defender et pare-feu, en lecture seule. STUB.
use crate::types::{PlatformError, SecurityStatus};
pub fn status() -> Result<SecurityStatus, PlatformError> {
    Err(PlatformError::Unsupported)
}
