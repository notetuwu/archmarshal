// The share server's tests, as tests/drive-share*.test.ts had them: kit.rs is what they share. Those that need Drive's
// functions (another group's, stubs until merged) are marked so; those that need the real locked program are run with
// ARCHMARSHAL_EXE naming a built archmarshal.exe.
mod applinks;
mod basics;
mod edit_holes;
mod funnel;
mod guest_drive;
mod guest_edit;
mod holes;
mod holes_add;
mod holes_dos;
mod holes_read;
mod holes_who;
mod kit;
mod locked;
mod overrides;
mod owner;
mod perms;
mod speed;
