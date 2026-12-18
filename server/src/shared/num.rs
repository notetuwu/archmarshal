// Numbers written as JavaScript writes them: a whole one without ".0" (serde_json writes 3.0 for an f64 of 3).
use serde::Serializer;

/// `#[serde(serialize_with = "crate::shared::num::f")]` on an f64 field.
pub fn f<S: Serializer>(v: &f64, s: S) -> Result<S::Ok, S::Error> {
    if v.is_finite() && v.fract() == 0.0 && v.abs() < 9_007_199_254_740_992.0 {
        s.serialize_i64(*v as i64)
    } else {
        s.serialize_f64(*v)
    }
}
/// The same on an Option<f64> field.
pub fn opt<S: Serializer>(v: &Option<f64>, s: S) -> Result<S::Ok, S::Error> {
    match v {
        Some(v) => f(v, s),
        None => s.serialize_none(),
    }
}
/// A number that serializes as `f` does.
pub struct N(pub f64);
impl serde::Serialize for N {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        f(&self.0, s)
    }
}
/// The same on a list of numbers.
pub fn list<S: Serializer>(v: &[f64], s: S) -> Result<S::Ok, S::Error> {
    s.collect_seq(v.iter().map(|x| N(*x)))
}
/// The same on a list of pairs ([lat, lng]).
pub fn pairs<S: Serializer>(v: &[(f64, f64)], s: S) -> Result<S::Ok, S::Error> {
    s.collect_seq(v.iter().map(|(a, b)| (N(*a), N(*b))))
}
