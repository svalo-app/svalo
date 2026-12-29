//! What a person lets a coach or an AI see. Everything is off until it was switched on.
use super::{auth::Person, fail::Fail};
use serde::Deserialize;

/// Body weight stands with the workouts, so it is never open without them.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
pub struct Share {
    pub history: bool,
    #[serde(default)]
    pub weight: bool,
}
impl Share {
    pub fn checked(self) -> Result<Self, Fail> {
        if self.weight && !self.history {
            return Err(Fail::invalid("Body weight stands with the workouts. Share those first"));
        }
        Ok(self)
    }
}

/// A change of it. What is left out stays as it is.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Switch {
    history: Option<bool>,
    weight: Option<bool>,
}
impl Switch {
    /// Opening something needs a recent passkey: a borrowed unlocked phone must not be enough. Closing works at once.
    /// `more`: a switch that only this kind of access has.
    pub fn may(&self, p: &Person, more: Option<bool>) -> Result<(), Fail> {
        if self.history.is_none() && self.weight.is_none() && more.is_none() {
            return Err(Fail::invalid("Say what to switch"));
        }
        if [self.history, self.weight, more].contains(&Some(true)) { p.confirmed() } else { Ok(()) }
    }
    pub fn closes(&self) -> bool {
        self.history == Some(false) || self.weight == Some(false)
    }
    /// Closing the workouts closes body weight too, so that it does not come back unasked when they are opened again.
    pub fn after(&self, had: Share) -> Result<Share, Fail> {
        let history = self.history.unwrap_or(had.history);
        let weight = self.weight.unwrap_or(had.weight && history);
        Share { history, weight }.checked()
    }
}
