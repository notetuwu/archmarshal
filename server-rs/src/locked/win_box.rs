// The box a locked program runs in on Windows besides its token: an AppContainer with no capabilities, so it has no
// network at all (not even this computer's own addresses) and reaches only what's open to every app; and its program
// file opened to it, which in the person's own folders is open to them alone.
use super::win_token::{GENERIC_READ_EXECUTE, granted, known};
use crate::base::*;
use windows::Win32::Security::*;
use windows::core::{HRESULT, PCWSTR};

#[link(name = "userenv")]
unsafe extern "system" {
    fn CreateAppContainerProfile(
        name: PCWSTR,
        display: PCWSTR,
        about: PCWSTR,
        caps: *const SID_AND_ATTRIBUTES,
        count: u32,
        sid: *mut PSID,
    ) -> HRESULT;
    fn DeriveAppContainerSidFromAppContainerName(name: PCWSTR, sid: *mut PSID) -> HRESULT;
}
/// The box's name: one for all of Archmarshal's locked programs. Windows keeps it registered for the person (made the
/// first time; it has a folder of its own under AppData\Local\Packages, which it may write in, and nothing else).
const NAME: &str = "Archmarshal.Locked";

/// The AppContainer's SID, copied out.
pub fn container_sid() -> Res<Vec<u8>> {
    let name: Vec<u16> = NAME.encode_utf16().chain([0]).collect();
    // SAFETY: Windows allocates the SID, which is copied and freed here.
    unsafe {
        let mut s = PSID::default();
        let n = PCWSTR(name.as_ptr());
        let made = CreateAppContainerProfile(n, n, n, std::ptr::null(), 0, &mut s);
        // (There already: HRESULT_FROM_WIN32(ERROR_ALREADY_EXISTS).)
        if made.0 as u32 == 0x8007_00B7 {
            DeriveAppContainerSidFromAppContainerName(n, &mut s).ok()?;
        } else {
            made.ok()?;
        }
        let n = GetLengthSid(s) as usize;
        let out = std::slice::from_raw_parts(s.0 as *const u8, n).to_vec();
        FreeSid(s);
        Ok(out)
    }
}

/// Lets the locked programs read and run `exe`: granted to RESTRICTED, which only restricted tokens carry, and to the
/// box: to nobody else. (Granting it again changes nothing; a file that can't be changed, as one in Program Files, is
/// open to every app anyway.)
pub fn open_to_locked(exe: &std::path::Path, container: &[u8]) -> Res {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Foundation::{HLOCAL, LocalFree};
    use windows::Win32::Security::Authorization::*;
    let path: Vec<u16> = exe.as_os_str().encode_wide().chain([0]).collect();
    let file = PCWSTR(path.as_ptr());
    for mut sid in [known(WinRestrictedCodeSid)?, container.to_vec()] {
        // SAFETY: the DACL read belongs to `sd`, freed here; the new one is freed with `new`.
        unsafe {
            let (mut dacl, mut sd) = (std::ptr::null_mut(), PSECURITY_DESCRIPTOR::default());
            let info = DACL_SECURITY_INFORMATION;
            let r = GetNamedSecurityInfoW(file, SE_FILE_OBJECT, info, None, None, Some(&mut dacl), None, &mut sd);
            if r.is_err() {
                bail!("Windows didn't say who may read the program ({}).", r.0);
            }
            let set = granted(dacl, &mut sid, GENERIC_READ_EXECUTE)
                .map(|n| SetNamedSecurityInfoW(file, SE_FILE_OBJECT, info, None, None, Some(n.0), None));
            let _ = LocalFree(Some(HLOCAL(sd.0)));
            let r = set?;
            if r.is_err() {
                bail!("Windows didn't let the locked programs read the program ({}).", r.0);
            }
        }
    }
    Ok(())
}
