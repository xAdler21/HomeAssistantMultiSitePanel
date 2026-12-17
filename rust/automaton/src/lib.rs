//! Multi-Site Panel: Automaton (reine Logik, ohne Home Assistant).
//!
//! Blockkatalog, Modell, Prüfung, Engine und Probelauf; Semantik in docs/automaton.md,
//! Schnittstelle in docs/architektur.md 2.3. Die Hüllen nutzen nur [`api`].

pub mod api;
pub mod catalog;
pub mod engine;
pub mod model;
pub mod simulate;
pub mod validate;

pub use api::*;
