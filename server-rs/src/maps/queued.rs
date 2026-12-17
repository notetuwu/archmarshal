// One thing in the queue of map data, as maps.json keeps it: { piece }, { area }, { move, to } or { photon }.
use crate::base::*;
use crate::shared::maps::*;
use serde::{Deserialize, Serialize};

/// How setting up search finds its Java.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum How {
    Found,
    Portable,
    Install,
}
/// One thing in the queue: a piece, an area of the height map, a piece's files to another folder, or setting up search.
#[derive(Clone, Debug, PartialEq)]
pub enum Queued {
    Piece(MapPiece),
    Area(String),
    Move(MapPlace, Option<String>),
    Photon(How),
}
impl Queued {
    /// The same job (a move is the same move whatever its folder).
    pub fn same(&self, b: &Queued) -> bool {
        match (self, b) {
            (Queued::Piece(a), Queued::Piece(b)) => a == b,
            (Queued::Area(a), Queued::Area(b)) => a == b,
            (Queued::Move(a, _), Queued::Move(b, _)) => a == b,
            (Queued::Photon(_), Queued::Photon(_)) => true,
            _ => false,
        }
    }
    pub fn is_download(&self) -> bool {
        matches!(self, Queued::Piece(_) | Queued::Area(_))
    }
}
impl Serialize for Queued {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        match self {
            Queued::Piece(p) => json!({ "piece": p }),
            Queued::Area(a) => json!({ "area": a }),
            Queued::Move(p, to) => json!({ "move": p, "to": to }),
            Queued::Photon(h) => json!({ "photon": h }),
        }
        .serialize(s)
    }
}
impl<'de> Deserialize<'de> for Queued {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let v = Value::deserialize(d)?;
        fn get<T: serde::de::DeserializeOwned>(v: &Value, k: &str) -> Option<T> {
            v.get(k).cloned().and_then(|x| serde_json::from_value(x).ok())
        }
        if let Some(p) = get::<MapPiece>(&v, "piece") {
            return Ok(Queued::Piece(p));
        }
        if let Some(a) = v.get("area").and_then(Value::as_str) {
            return Ok(Queued::Area(a.into()));
        }
        if let Some(p) = get::<MapPlace>(&v, "move") {
            return Ok(Queued::Move(p, v.get("to").and_then(Value::as_str).map(Into::into)));
        }
        if let Some(h) = get::<How>(&v, "photon") {
            return Ok(Queued::Photon(h));
        }
        Err(serde::de::Error::custom("not a job of the queue"))
    }
}
