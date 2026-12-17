//! Gemeinsame Typen der Rust-Crates: Hinweise (`Issue`) und Fehler an der Grenze zu Python/JS (`ApiError`).
//! Alles, was über die Grenze geht, ist JSON (siehe docs/architektur.md, Abschnitt 1).

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

/// Ein Hinweis zu einer Konfiguration. `message` ist Deutsch (Oberfläche), `code` englisch und stabil.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Issue {
    pub level: Level,
    pub code: String,
    /// Pfad im Stil `sites[0].floors[2]`, leer = ganze Konfiguration.
    #[serde(default)]
    pub path: String,
    pub message: String,
    #[serde(default)]
    pub node: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Error,
    Warning,
}

impl Issue {
    pub fn error(code: &str, path: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            level: Level::Error,
            code: code.into(),
            path: path.into(),
            message: message.into(),
            node: None,
        }
    }

    pub fn warning(code: &str, path: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            level: Level::Warning,
            code: code.into(),
            path: path.into(),
            message: message.into(),
            node: None,
        }
    }

    pub fn with_node(mut self, node: impl Into<String>) -> Self {
        self.node = Some(node.into());
        self
    }
}

/// Fehler an der Grenze. Python bekommt `ValueError(to_json())`, JS einen `Error` mit dieser Nachricht.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ApiError {
    pub code: String,
    pub message: String,
    #[serde(default)]
    pub issues: Vec<Issue>,
}

impl ApiError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            issues: Vec::new(),
        }
    }

    /// Fehler „ungültig“ mit allen Hinweisen der Stufe `error`.
    pub fn invalid(issues: Vec<Issue>) -> Self {
        let n = issues.iter().filter(|i| i.level == Level::Error).count();
        Self {
            code: "invalid".into(),
            message: format!("{n} Fehler in der Konfiguration"),
            issues,
        }
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| format!("{{\"code\":\"{}\"}}", self.code))
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.to_json())
    }
}

impl std::error::Error for ApiError {}

pub type ApiResult<T = String> = Result<T, ApiError>;

/// JSON-Text einlesen; Fehlermeldung nennt, was gelesen werden sollte.
pub fn parse<T: DeserializeOwned>(what: &str, json: &str) -> ApiResult<T> {
    serde_json::from_str(json).map_err(|e| ApiError::new("bad_json", format!("{what}: {e}")))
}

/// Wert als JSON-Text (kann für unsere Typen nicht scheitern).
pub fn to_json<T: Serialize>(value: &T) -> String {
    serde_json::to_string(value).expect("serialisierbar")
}

/// Sind unter den Hinweisen Fehler (nicht nur Warnungen)?
pub fn has_errors(issues: &[Issue]) -> bool {
    issues.iter().any(|i| i.level == Level::Error)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_json_roundtrip() {
        let err = ApiError::invalid(vec![
            Issue::error("x", "a[0]", "kaputt"),
            Issue::warning("y", "", "naja"),
        ]);
        assert_eq!(err.message, "1 Fehler in der Konfiguration");
        let back: ApiError = serde_json::from_str(&err.to_json()).unwrap();
        assert_eq!(back, err);
    }
}
