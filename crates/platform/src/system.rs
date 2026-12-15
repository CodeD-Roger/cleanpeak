//! Monitoring : CPU, mémoire, disques, batterie. STUB à implémenter (agent plateforme).
use crate::types::SystemSnapshot;

/// Échantillonneur conservé entre deux appels (le CPU se mesure sur un intervalle).
pub struct Sampler;

impl Sampler {
    pub fn new() -> Self { Sampler }
    pub fn sample(&mut self) -> SystemSnapshot { unimplemented!() }
}

impl Default for Sampler {
    fn default() -> Self { Self::new() }
}
