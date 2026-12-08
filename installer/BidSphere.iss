#define MyAppName "BidSphere"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "BidSphere"
[Setup]
AppId={{B4B4E18E-7F2A-4BA9-9E36-93A2A4D2A18B}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\Programs\BidSphereInstaller
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=BidSphere-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
Uninstallable=no

[Files]
Source: "Install-BidSphere.ps1"; DestDir: "{app}"; Flags: ignoreversion

[Run]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\Install-BidSphere.ps1"""; Flags: postinstall waituntilterminated; Description: "Install BidSphere now"; StatusMsg: "Installing BidSphere and preparing your local environment..."
