#![forbid(unsafe_code)]
pub mod domain;
pub mod error;
pub mod model;
pub mod ports;
pub use error::{AppError, Result};
pub use model::*;
