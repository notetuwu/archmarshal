// Small macros for the shared types: unions of strings as enums (with as_str and parse), and the `type` field a
// part carries itself ("code", "research"), so the part's struct can stand alone and still write it.

/// An enum of strings: `str_enum! { pub enum Kind { Run = "run", Read = "read" } }`. Serialized as those strings;
/// `as_str()`, `parse(&str)`, `ALL`, and the first is the default.
#[macro_export]
macro_rules! str_enum {
    ($(#[$m:meta])* $vis:vis enum $name:ident { $first:ident = $fs:literal $(, $var:ident = $s:literal)* $(,)? }) => {
        $(#[$m])*
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Default, serde::Serialize, serde::Deserialize)]
        $vis enum $name {
            #[default]
            #[serde(rename = $fs)]
            $first,
            $(#[serde(rename = $s)] $var,)*
        }
        impl $name {
            pub const ALL: &'static [$name] = &[$name::$first $(, $name::$var)*];
            pub fn as_str(self) -> &'static str {
                match self {
                    $name::$first => $fs,
                    $($name::$var => $s,)*
                }
            }
            pub fn parse(s: &str) -> Option<$name> {
                match s {
                    $fs => Some($name::$first),
                    $($s => Some($name::$var),)*
                    _ => None,
                }
            }
        }
        impl std::fmt::Display for $name {
            fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str(self.as_str())
            }
        }
    };
}

/// A `type` field that is always the same string: `tag!(CodeTag, "code")`. Written as that string; read from
/// whatever is there (the part was picked by it already).
#[macro_export]
macro_rules! tag {
    ($name:ident, $s:literal) => {
        #[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
        pub struct $name;
        impl $name {
            pub const NAME: &'static str = $s;
        }
        impl serde::Serialize for $name {
            fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
                s.serialize_str($s)
            }
        }
        impl<'de> serde::Deserialize<'de> for $name {
            fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
                serde::de::IgnoredAny::deserialize(d).map(|_| $name)
            }
        }
    };
}

/// For `x?: T | null`: absent is None, null is Some(None).
pub mod nullable {
    use serde::{Deserialize, Deserializer, Serialize, Serializer};
    pub fn serialize<T: Serialize, S: Serializer>(v: &Option<Option<T>>, s: S) -> Result<S::Ok, S::Error> {
        match v {
            Some(x) => x.serialize(s),
            None => s.serialize_none(),
        }
    }
    pub fn deserialize<'de, T: Deserialize<'de>, D: Deserializer<'de>>(d: D) -> Result<Option<Option<T>>, D::Error> {
        Option::<T>::deserialize(d).map(Some)
    }
}
