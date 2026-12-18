// The pipes a locked program speaks over on Windows: its end of each inherited, Archmarshal's not.
use super::win_token::Owned;
use crate::base::*;
use std::os::windows::io::{FromRawHandle, OwnedHandle};
use windows::Win32::Foundation::*;
use windows::Win32::Security::SECURITY_ATTRIBUTES;
use windows::Win32::System::Pipes::CreatePipe;

/// A pipe: (Archmarshal's end, the child's end, which it inherits). `child_reads`: which way it goes.
pub fn pipe(child_reads: bool) -> Res<(Owned, Owned)> {
    let sa = SECURITY_ATTRIBUTES {
        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: std::ptr::null_mut(),
        bInheritHandle: true.into(),
    };
    let (mut r, mut w) = (HANDLE::default(), HANDLE::default());
    // SAFETY: two handles to fill; Archmarshal's end isn't inherited.
    unsafe {
        CreatePipe(&mut r, &mut w, Some(&sa), 1 << 20)?;
        let (mine, theirs) = if child_reads { (Owned(w), Owned(r)) } else { (Owned(r), Owned(w)) };
        SetHandleInformation(mine.0, HANDLE_FLAG_INHERIT.0, HANDLE_FLAGS(0))?;
        Ok((mine, theirs))
    }
}
pub fn handed(h: Owned) -> OwnedHandle {
    let raw = h.0.0;
    std::mem::forget(h);
    // SAFETY: a handle this process owns, handed over whole.
    unsafe { OwnedHandle::from_raw_handle(raw) }
}
