// (Being ported.)
/// A header on every answer of the share server, so the Funnel setup can tell it answers at the public address and not
/// something else Tailscale serves (funnel/'s reaches).
pub const SHARE_MARK: &str = "X-Archmarshal-Share";
