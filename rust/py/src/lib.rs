//! Python-Modul `multisite_core`: dünne Hülle um die Rust-Logik für die HA-Integration.
use pyo3::prelude::*;

#[pymodule]
fn multisite_core(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add("__version__", env!("CARGO_PKG_VERSION"))?;
    Ok(())
}
