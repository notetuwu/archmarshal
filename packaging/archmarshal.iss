; Windows installer (Inno Setup 6), from release\win. Built by `npm run package` when Inno Setup is here, or by hand:
;   iscc /DAppVersion=0.2.0 packaging\archmarshal.iss   ->   release\Archmarshal-0.2.0-windows-x64-setup.exe
; Installs for the current user only (no admin rights needed). Chats and settings live in %APPDATA%\Archmarshal and
; are kept when uninstalling.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{B8E4C2A7-5D19-4F3B-9C6E-2A7D1E8F4B30}
AppName=Archmarshal
AppVersion={#AppVersion}
AppPublisher=Archmarshal
AppPublisherURL=https://github.com/notetuwu/archmarshal
AppSupportURL=https://github.com/notetuwu/archmarshal/issues
DefaultDirName={localappdata}\Programs\Archmarshal
DefaultGroupName=Archmarshal
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\release
OutputBaseFilename=Archmarshal-{#AppVersion}-windows-x64-setup
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\Archmarshal.exe
UninstallDisplayName=Archmarshal
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; It has no window of its own for Setup to ask to close, so it's ended if it's still running (an in-app update that
; found it running would otherwise give up).
CloseApplications=force
; Setup's guard against following folder links is passed on to the programs it starts (an Inno Setup bug): the app
; then couldn't see programs installed behind such a link.
RedirectionGuard=no

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Shortcuts:"

[InstallDelete]
; The app folder is replaced whole, so nothing of an older version is left in it.
Type: filesandordirs; Name: "{app}\app"

[Files]
Source: "..\release\win\Archmarshal.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release\win\app\*"; DestDir: "{app}\app"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Archmarshal"; Filename: "{app}\Archmarshal.exe"
Name: "{autodesktop}\Archmarshal"; Filename: "{app}\Archmarshal.exe"; Tasks: desktopicon
; For [Run] below: Explorer can open a shortcut with its parameters, not a program with them.
Name: "{app}\Archmarshal (background)"; Filename: "{app}\Archmarshal.exe"; Parameters: "--no-window"

[Run]
; Started through Explorer, as a click in the Start menu would, not by Setup itself (see RedirectionGuard above).
Filename: "{win}\explorer.exe"; Parameters: """{app}\Archmarshal.exe"""; Description: "Start Archmarshal"; Flags: nowait postinstall skipifsilent
; An update from inside the app runs this silently: start the new version without a new window (the open one reloads).
Filename: "{win}\explorer.exe"; Parameters: """{app}\Archmarshal (background).lnk"""; Flags: nowait; Check: WizardSilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}\app"

[Code]
// A running program's file can't be opened for writing.
function InUse(FileName: String): Boolean;
var Stream: TFileStream;
begin
  Result := False;
  if not FileExists(FileName) then exit;
  try
    Stream := TFileStream.Create(FileName, fmOpenReadWrite or fmShareExclusive);
    Stream.Free;
  except
    Result := True;
  end;
end;

// An in-app update starts this installer and then closes the app: give it time to exit before Setup checks for it.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var Waited: Integer;
begin
  Result := '';
  if not WizardSilent then exit;
  Waited := 0;
  while InUse(ExpandConstant('{app}\Archmarshal.exe')) and (Waited < 15000) do begin
    Sleep(200);
    Waited := Waited + 200;
  end;
end;
