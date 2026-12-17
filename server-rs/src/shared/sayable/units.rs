// Units said after a number ("12 GB", "8.8 s") and what comes after a slash ("tokens/s").
use super::numbers::G;
use std::sync::LazyLock;

/// A unit: [English one, English many, German one, German many], and the German gender of one.
pub type Unit = ([&'static str; 4], Option<G>);
const M: Option<G> = Some(G::M);
const F: Option<G> = Some(G::F);
/// Units after a number, in the TypeScript's order (the longest are tried first, the order kept among equals).
pub const UNITS: [(&str, Unit); 51] = [
    ("TB", (["terabyte", "terabytes", "Terabyte", "Terabyte"], None)),
    ("GB", (["gigabyte", "gigabytes", "Gigabyte", "Gigabyte"], None)),
    ("MB", (["megabyte", "megabytes", "Megabyte", "Megabyte"], None)),
    ("kB", (["kilobyte", "kilobytes", "Kilobyte", "Kilobyte"], None)),
    ("KB", (["kilobyte", "kilobytes", "Kilobyte", "Kilobyte"], None)),
    ("GiB", (["gibibyte", "gibibytes", "Gibibyte", "Gibibyte"], None)),
    ("MiB", (["mebibyte", "mebibytes", "Mebibyte", "Mebibyte"], None)),
    ("Gbit", (["gigabit", "gigabits", "Gigabit", "Gigabit"], None)),
    ("Mbit", (["megabit", "megabits", "Megabit", "Megabit"], None)),
    ("Gbps", (["gigabit per second", "gigabits per second", "Gigabit pro Sekunde", "Gigabit pro Sekunde"], None)),
    ("Mbps", (["megabit per second", "megabits per second", "Megabit pro Sekunde", "Megabit pro Sekunde"], None)),
    ("GHz", (["gigahertz", "gigahertz", "Gigahertz", "Gigahertz"], None)),
    ("MHz", (["megahertz", "megahertz", "Megahertz", "Megahertz"], None)),
    ("kHz", (["kilohertz", "kilohertz", "Kilohertz", "Kilohertz"], None)),
    ("Hz", (["hertz", "hertz", "Hertz", "Hertz"], None)),
    ("ns", (["nanosecond", "nanoseconds", "Nanosekunde", "Nanosekunden"], F)),
    ("µs", (["microsecond", "microseconds", "Mikrosekunde", "Mikrosekunden"], F)),
    ("μs", (["microsecond", "microseconds", "Mikrosekunde", "Mikrosekunden"], F)),
    ("ms", (["millisecond", "milliseconds", "Millisekunde", "Millisekunden"], F)),
    ("s", (["second", "seconds", "Sekunde", "Sekunden"], F)),
    ("sec", (["second", "seconds", "Sekunde", "Sekunden"], F)),
    ("Sek", (["second", "seconds", "Sekunde", "Sekunden"], F)),
    ("min", (["minute", "minutes", "Minute", "Minuten"], F)),
    ("Min", (["minute", "minutes", "Minute", "Minuten"], F)),
    ("h", (["hour", "hours", "Stunde", "Stunden"], F)),
    ("Std", (["hour", "hours", "Stunde", "Stunden"], F)),
    ("km", (["kilometer", "kilometers", "Kilometer", "Kilometer"], M)),
    ("m", (["meter", "meters", "Meter", "Meter"], M)),
    ("cm", (["centimeter", "centimeters", "Zentimeter", "Zentimeter"], M)),
    ("mm", (["millimeter", "millimeters", "Millimeter", "Millimeter"], M)),
    ("kg", (["kilogram", "kilograms", "Kilogramm", "Kilogramm"], None)),
    ("g", (["gram", "grams", "Gramm", "Gramm"], None)),
    ("mg", (["milligram", "milligrams", "Milligramm", "Milligramm"], None)),
    ("l", (["liter", "liters", "Liter", "Liter"], M)),
    ("L", (["liter", "liters", "Liter", "Liter"], M)),
    ("ml", (["milliliter", "milliliters", "Milliliter", "Milliliter"], M)),
    ("km/h", (["kilometer per hour", "kilometers per hour", "Kilometer pro Stunde", "Kilometer pro Stunde"], M)),
    ("mph", (["mile per hour", "miles per hour", "Meile pro Stunde", "Meilen pro Stunde"], F)),
    ("°C", (["degree Celsius", "degrees Celsius", "Grad Celsius", "Grad Celsius"], M)),
    ("°F", (["degree Fahrenheit", "degrees Fahrenheit", "Grad Fahrenheit", "Grad Fahrenheit"], M)),
    ("°", (["degree", "degrees", "Grad", "Grad"], M)),
    ("kWh", (["kilowatt hour", "kilowatt hours", "Kilowattstunde", "Kilowattstunden"], F)),
    ("kW", (["kilowatt", "kilowatts", "Kilowatt", "Kilowatt"], M)),
    ("W", (["watt", "watts", "Watt", "Watt"], M)),
    ("V", (["volt", "volts", "Volt", "Volt"], M)),
    ("mAh", (["milliamp hour", "milliamp hours", "Milliamperestunde", "Milliamperestunden"], F)),
    ("px", (["pixel", "pixels", "Pixel", "Pixel"], M)),
    ("fps", (["frame per second", "frames per second", "Bild pro Sekunde", "Bilder pro Sekunde"], None)),
    ("dpi", (["dot per inch", "dots per inch", "Punkt pro Zoll", "Punkte pro Zoll"], M)),
    ("%", (["percent", "percent", "Prozent", "Prozent"], None)),
    ("‰", (["per mille", "per mille", "Promille", "Promille"], None)),
];
pub fn unit(u: &str) -> Option<&'static Unit> {
    UNITS.iter().find(|(k, _)| *k == u).map(|(_, x)| x)
}
/// The units as a pattern: the longest first, escaped.
pub static UNIT_RE: LazyLock<String> = LazyLock::new(|| {
    let mut keys: Vec<&str> = UNITS.iter().map(|(k, _)| *k).collect();
    keys.sort_by_key(|k| std::cmp::Reverse(crate::base::js::len(k)));
    let esc = |k: &str| {
        k.chars()
            .map(|c| if r".*+?^${}()|[]\/".contains(c) { format!("\\{c}") } else { c.to_string() })
            .collect::<String>()
    };
    keys.into_iter().map(esc).collect::<Vec<_>>().join("|")
});
/// "per second" after a slash: tokens/s, €/Monat. [English, German].
pub const PER: [(&str, [&str; 2]); 24] = [
    ("s", ["second", "Sekunde"]),
    ("sec", ["second", "Sekunde"]),
    ("h", ["hour", "Stunde"]),
    ("min", ["minute", "Minute"]),
    ("ms", ["millisecond", "Millisekunde"]),
    ("d", ["day", "Tag"]),
    ("day", ["day", "Tag"]),
    ("Tag", ["day", "Tag"]),
    ("week", ["week", "Woche"]),
    ("Woche", ["week", "Woche"]),
    ("month", ["month", "Monat"]),
    ("mo", ["month", "Monat"]),
    ("Monat", ["month", "Monat"]),
    ("Mon", ["month", "Monat"]),
    ("year", ["year", "Jahr"]),
    ("yr", ["year", "Jahr"]),
    ("Jahr", ["year", "Jahr"]),
    ("Std", ["hour", "Stunde"]),
    ("km", ["kilometer", "Kilometer"]),
    ("kWh", ["kilowatt hour", "Kilowattstunde"]),
    ("GB", ["gigabyte", "Gigabyte"]),
    ("person", ["person", "Person"]),
    ("Person", ["person", "Person"]),
    ("Kopf", ["head", "Kopf"]),
];
