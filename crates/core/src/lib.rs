//! Moteur de CleanPeak : analyse en lecture seule et nettoyage réversible par quarantaine.
//! Aucune dépendance à une interface graphique ; tout est testable en ligne de commande.

mod backup;
pub mod engine;
pub mod history;
pub mod journal;
pub mod leftovers;
pub mod model;
pub mod personal;
pub mod quarantine;
pub mod rules;
pub mod safefs;
pub mod scan;
pub mod similar;
pub mod storage;

pub use engine::{Engine, EngineError, Settings};
