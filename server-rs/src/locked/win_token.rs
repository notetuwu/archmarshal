// The token a locked program runs with on Windows: the person's own, with every privilege taken away, restricted to
// what's open to everyone (so the person's own files, which are open to them alone, aren't), and marked low, which
// Windows itself keeps from changing anything of the person's. And the job it runs in.
use crate::base::*;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Security::*;
use windows::Win32::System::JobObjects::*;
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

/// A handle closed when it goes.
pub struct Owned(pub HANDLE);
impl Drop for Owned {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            // SAFETY: a handle of this process's, closed once.
            unsafe {
                let _ = CloseHandle(self.0);
            }
        }
    }
}
// SAFETY: a kernel handle may be used from any thread.
unsafe impl Send for Owned {}
// SAFETY: the same: waiting on one and ending it may happen at once.
unsafe impl Sync for Owned {}

/// A well-known SID, in a buffer of its own.
pub(super) fn known(kind: WELL_KNOWN_SID_TYPE) -> Res<Vec<u8>> {
    let mut buf = vec![0u8; 68];
    let mut size = buf.len() as u32;
    // SAFETY: a buffer as large as it says.
    unsafe { CreateWellKnownSid(kind, None, Some(PSID(buf.as_mut_ptr().cast())), &mut size)? };
    buf.truncate(size as usize);
    Ok(buf)
}
fn sid(b: &mut [u8]) -> PSID {
    PSID(b.as_mut_ptr().cast())
}
/// The logon session's SID of a token (what the desktop is open to), copied out.
fn logon_sid(token: HANDLE) -> Option<Vec<u8>> {
    let mut size = 0u32;
    // SAFETY: asked for its size first, then into a buffer of that size, aligned for TOKEN_GROUPS.
    unsafe {
        let _ = GetTokenInformation(token, TokenGroups, None, 0, &mut size);
        let mut buf = vec![0u64; (size as usize).div_ceil(8)];
        GetTokenInformation(token, TokenGroups, Some(buf.as_mut_ptr().cast()), size, &mut size).ok()?;
        let groups = &*(buf.as_ptr() as *const TOKEN_GROUPS);
        let all = std::slice::from_raw_parts(groups.Groups.as_ptr(), groups.GroupCount as usize);
        let hit = all.iter().find(|g| g.Attributes & 0xC000_0000 == 0xC000_0000)?;
        let n = GetLengthSid(hit.Sid) as usize;
        Some(std::slice::from_raw_parts(hit.Sid.0 as *const u8, n).to_vec())
    }
}

/// The restricted token, marked low. Err when Windows won't make one.
pub fn locked_token() -> Res<Owned> {
    // SAFETY: handles and buffers of this function's own; each SID lives until the token is made.
    unsafe {
        let mut me = HANDLE::default();
        OpenProcessToken(
            GetCurrentProcess(),
            TOKEN_DUPLICATE | TOKEN_QUERY | TOKEN_ASSIGN_PRIMARY | TOKEN_ADJUST_DEFAULT,
            &mut me,
        )?;
        let me = Owned(me);
        // (Restricted to these: what's open to everyone, to the users of this computer, to restricted code, and to this
        // logon — the desktop, without which Windows won't start a program at all. Not the person: their files are
        // open to them alone.)
        let mut sids = vec![known(WinRestrictedCodeSid)?, known(WinWorldSid)?, known(WinBuiltinUsersSid)?];
        if let Some(l) = logon_sid(me.0) {
            sids.push(l);
        }
        let restrict: Vec<SID_AND_ATTRIBUTES> =
            sids.iter_mut().map(|s| SID_AND_ATTRIBUTES { Sid: sid(s), Attributes: 0 }).collect();
        let mut out = HANDLE::default();
        CreateRestrictedToken(me.0, DISABLE_MAX_PRIVILEGE, None, None, Some(&restrict), &mut out)?;
        let out = Owned(out);
        let mut low = known(WinLowLabelSid)?;
        let label = TOKEN_MANDATORY_LABEL { Label: SID_AND_ATTRIBUTES { Sid: sid(&mut low), Attributes: 0x20 } };
        let size = std::mem::size_of::<TOKEN_MANDATORY_LABEL>() + low.len();
        SetTokenInformation(out.0, TokenIntegrityLevel, (&raw const label).cast(), size as u32)?;
        Ok(out)
    }
}

/// An ACL, freed when it goes.
pub(super) struct LocalAcl(pub *mut ACL);
impl Drop for LocalAcl {
    fn drop(&mut self) {
        // SAFETY: one Windows allocated (SetEntriesInAclW), freed once.
        unsafe {
            let _ = windows::Win32::Foundation::LocalFree(Some(windows::Win32::Foundation::HLOCAL(self.0.cast())));
        }
    }
}
/// `dacl` with `access` granted to the SID besides.
pub(super) fn granted(dacl: *const ACL, sid: &mut [u8], access: u32) -> Res<LocalAcl> {
    use windows::Win32::Security::Authorization::*;
    let ea = EXPLICIT_ACCESS_W {
        grfAccessPermissions: access,
        grfAccessMode: GRANT_ACCESS,
        grfInheritance: NO_INHERITANCE,
        Trustee: TRUSTEE_W {
            TrusteeForm: TRUSTEE_IS_SID,
            TrusteeType: TRUSTEE_IS_WELL_KNOWN_GROUP,
            ptstrName: windows::core::PWSTR(sid.as_mut_ptr().cast()),
            ..Default::default()
        },
    };
    let mut new = std::ptr::null_mut();
    // SAFETY: the SID lives meanwhile; the new ACL is Windows' own copy.
    let r = unsafe { SetEntriesInAclW(Some(&[ea]), (!dacl.is_null()).then_some(dacl), &mut new) };
    if r.is_err() {
        bail!("Windows didn't make the list of who may use it ({}).", r.0);
    }
    Ok(LocalAcl(new))
}
pub(super) const GENERIC_READ_EXECUTE: u32 = 0x8000_0000 | 0x2000_0000;

/// The job it runs in: at most `memory` MB, one process, killed when Archmarshal goes (its handle closes), and no
/// clipboard, desktop or system settings.
pub fn locked_job(memory: u64) -> Res<Owned> {
    // SAFETY: structures of the sizes Windows asks for.
    unsafe {
        let job = Owned(CreateJobObjectW(None, None)?);
        let mut ext = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        ext.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            | JOB_OBJECT_LIMIT_ACTIVE_PROCESS
            | JOB_OBJECT_LIMIT_PROCESS_MEMORY
            | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
        ext.BasicLimitInformation.ActiveProcessLimit = 1;
        ext.ProcessMemoryLimit = (memory as usize) << 20;
        let n = std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32;
        SetInformationJobObject(job.0, JobObjectExtendedLimitInformation, (&raw const ext).cast(), n)?;
        let ui = JOBOBJECT_BASIC_UI_RESTRICTIONS { UIRestrictionsClass: JOB_OBJECT_UILIMIT(0xFF) };
        let n = std::mem::size_of::<JOBOBJECT_BASIC_UI_RESTRICTIONS>() as u32;
        SetInformationJobObject(job.0, JobObjectBasicUIRestrictions, (&raw const ui).cast(), n)?;
        Ok(job)
    }
}
