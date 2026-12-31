; Kurulum dosyasinin tarifi (Inno Setup). paketle.py calistirir; Surum, Kaynak, Resimler ve Cikti oradan gelir.
; Yonetici izni istemez: program yalnizca kuran kisinin klasorune yazilir.

[Setup]
AppId={{7C1F0B64-6E0B-4B0E-9C55-2A7D3E1B8F42}
AppName=Dijital Kütüphane
AppVersion={#Surum}
AppVerName=Dijital Kütüphane {#Surum}
AppPublisher=Fatih
AppPublisherURL=https://github.com/fatih1enes/Dijital-kutuphanen
AppSupportURL=https://github.com/fatih1enes/Dijital-kutuphanen/issues
AppUpdatesURL=https://github.com/fatih1enes/Dijital-kutuphanen/releases
VersionInfoVersion={#Surum}
; app/desktop.py ayni adi kullanir: acik program guncellenmez, once kapatilmasi istenir
AppMutex=DijitalKutuphane
PrivilegesRequired=lowest
DefaultDirName={autopf}\DijitalKutuphane
DisableProgramGroupPage=yes
MinVersion=10.0
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#Cikti}
OutputBaseFilename=DijitalKutuphane-Kurulum
SetupIconFile=..\..\static\favicon.ico
UninstallDisplayIcon={app}\DijitalKutuphane.exe
UninstallDisplayName=Dijital Kütüphane
WizardStyle=modern
WizardImageFile={#Resimler}\yan-1.bmp,{#Resimler}\yan-2.bmp
WizardSmallImageFile={#Resimler}\kose-1.bmp,{#Resimler}\kose-2.bmp
Compression=lzma2/max
SolidCompression=yes

[Languages]
Name: "tr"; MessagesFile: "compiler:Languages\Turkish.isl"

[Messages]
; Hazir metin "butun bilesenleriyle" diyor; kitaplarin da silinecegi saniliyor
ConfirmUninstall=%1 kaldırılsın mı?%n%nYalnızca program kaldırılır; kitaplarınız ve notlarınız silinmez.
UninstalledAll=%1 kaldırıldı.%n%nKitaplarınız ve notlarınız AppData\Local\DijitalKutuphane klasöründe duruyor. Programı yeniden kurarsanız kaldığınız yerden devam edersiniz.

[Tasks]
Name: "masaustu"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[InstallDelete]
; Eski surumden kalan kutuphane dosyalari yenileriyle karismasin
Type: filesandordirs; Name: "{app}\_internal"

[Files]
Source: "{#Kaynak}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Dijital Kütüphane"; Filename: "{app}\DijitalKutuphane.exe"
Name: "{autodesktop}\Dijital Kütüphane"; Filename: "{app}\DijitalKutuphane.exe"; Tasks: masaustu

[Run]
Filename: "{app}\DijitalKutuphane.exe"; Description: "{cm:LaunchProgram,Dijital Kütüphane}"; Flags: nowait postinstall skipifsilent
