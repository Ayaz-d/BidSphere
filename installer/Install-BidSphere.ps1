param(
  [string]$InstallRoot = "$env:LOCALAPPDATA\Programs\BidSphere",
  [switch]$NoBrowser
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

function Say($s) { Write-Host "`n=== $s ===" -ForegroundColor Cyan }
function StopSetup($s) { throw $s }
function FindPg($n) {
  $c = Get-Command $n -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  foreach ($r in @("C:\Program Files\PostgreSQL", "C:\PostgreSQL")) {
    if (Test-Path $r) {
      $f = Get-ChildItem $r -Filter "$n.exe" -Recurse -ErrorAction SilentlyContinue |
        Where-Object { $_.Directory.Name -eq "bin" } |
        Sort-Object FullName -Descending | Select-Object -First 1
      if ($f) { return $f.FullName }
    }
  }
  return $null
}
function NewSecret {
  $b = New-Object byte[] 48
  $r = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $r.GetBytes($b) } finally { $r.Dispose() }
  [Convert]::ToBase64String($b)
}
function SelectFile($title, $filter) {
  Add-Type -AssemblyName System.Windows.Forms
  $d = New-Object System.Windows.Forms.OpenFileDialog
  $d.Title = $title
  $d.Filter = $filter
  $d.Multiselect = $false
  if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { return $d.FileName }
  return $null
}

try {
  Say "Checking prerequisites"
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { StopSetup "Node.js is required. Install Node.js LTS, then rerun this installer." }
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { StopSetup "npm was not found. Repair Node.js installation and rerun." }
  node --version; npm --version
  $psql = FindPg "psql"; $createdb = FindPg "createdb"; $pgrestore = FindPg "pg_restore"
  if (-not $psql -or -not $createdb -or -not $pgrestore) { StopSetup "PostgreSQL Command Line Tools (psql, createdb, pg_restore) are required. Add PostgreSQL's bin folder to PATH." }

  if (Test-Path $InstallRoot) {
    if (Get-ChildItem $InstallRoot -Force -ErrorAction SilentlyContinue | Select-Object -First 1) {
      StopSetup "Install folder already exists and is not empty: $InstallRoot. Move it aside before reinstalling."
    }
  } else { New-Item -ItemType Directory -Force -Path $InstallRoot | Out-Null }

  Say "Download BidSphere source"
  $sourceZip = Join-Path $env:TEMP ("BidSphere-source-" + [guid]::NewGuid().ToString("N") + ".zip")
  $temp = Join-Path $env:TEMP ("BidSphere-extract-" + [guid]::NewGuid().ToString("N"))
  Invoke-WebRequest "https://github.com/Ayaz-d/BidSphere/archive/refs/heads/main.zip" -OutFile $sourceZip
  Expand-Archive $sourceZip -DestinationPath $temp -Force
  $sourceRoot = Join-Path $temp "BidSphere-main"
  if (-not (Test-Path $sourceRoot)) { StopSetup "The GitHub source archive has an unexpected structure." }
  Copy-Item (Join-Path $sourceRoot "*") $InstallRoot -Recurse -Force
  Remove-Item $sourceZip -Force -ErrorAction SilentlyContinue
  Remove-Item $temp -Recurse -Force -ErrorAction SilentlyContinue

  Say "Optional private data import"
  Write-Host "If the owner gave you a PRIVATE database backup, select it now."
  $backup = SelectFile "Select private BidSphere database backup (Cancel for fresh empty database)" "PostgreSQL backup (*.backup;*.dump)|*.backup;*.dump|All files (*.*)|*.*"
  Write-Host "If the owner gave you a PRIVATE uploads ZIP, select it now."
  $uploads = SelectFile "Select private BidSphere uploads ZIP (Cancel if none)" "ZIP archive (*.zip)|*.zip|All files (*.*)|*.*"

  Say "Connect to local PostgreSQL"
  $admin = Read-Host "PostgreSQL administrator username (usually postgres)"
  if ([string]::IsNullOrWhiteSpace($admin)) { $admin = "postgres" }
  $secure = Read-Host "PostgreSQL password for '$admin' (input hidden)" -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $adminPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  $env:PGPASSWORD = $adminPassword

  $probe = & $psql -h 127.0.0.1 -p 5432 -U $admin -d postgres -tAc "SELECT 1;"
  if ($LASTEXITCODE -ne 0) { StopSetup "Cannot connect to PostgreSQL at 127.0.0.1:5432. Verify the service, port and password." }

  $dbName = "bidsphere"
  $role = "bidsphere_user"
  $exists = (& $psql -h 127.0.0.1 -p 5432 -U $admin -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$dbName';" | Out-String).Trim()
  if ($exists -eq "1") { StopSetup "Database 'bidsphere' already exists. To protect existing data, setup will not overwrite it. Rename/backup it, then rerun." }
  $roleExists = (& $psql -h 127.0.0.1 -p 5432 -U $admin -d postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname='$role';" | Out-String).Trim()
  if ($roleExists -eq "1") { StopSetup "PostgreSQL role 'bidsphere_user' already exists. Setup will not alter it." }

  $appPassword = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
  & $psql -h 127.0.0.1 -p 5432 -U $admin -d postgres -v ON_ERROR_STOP=1 -c "CREATE ROLE $role LOGIN PASSWORD '$appPassword';"
  if ($LASTEXITCODE -ne 0) { StopSetup "Could not create BidSphere PostgreSQL role." }
  & $createdb -h 127.0.0.1 -p 5432 -U $admin -O $role $dbName
  if ($LASTEXITCODE -ne 0) { StopSetup "Could not create BidSphere database." }

  if ($backup) {
    Say "Restore private database backup"
    & $pgrestore -h 127.0.0.1 -p 5432 -U $admin -d $dbName --no-owner --role=$role $backup
    if ($LASTEXITCODE -ne 0) { StopSetup "Private database restore failed. A partial database may exist; do not rerun without inspecting it." }
  }

  if ($uploads) {
    Say "Restore private uploaded images"
    Expand-Archive -Path $uploads -DestinationPath (Join-Path $InstallRoot "apps\api") -Force
  }

  Say "Create local environment"
  $dbUrl = "postgresql://${role}:${appPassword}@127.0.0.1:5432/${dbName}?schema=public"
  $envText = @"
DATABASE_URL="$dbUrl"
JWT_ACCESS_SECRET="$(NewSecret)"
JWT_REFRESH_SECRET="$(NewSecret)"
WEB_ORIGIN="http://localhost:3000"
API_PORT="4000"
NODE_ENV="development"
"@
  [IO.File]::WriteAllText((Join-Path $InstallRoot ".env"), $envText, (New-Object Text.UTF8Encoding($false)))

  Set-Location $InstallRoot
  Say "Install Node dependencies"
  npm ci
  if ($LASTEXITCODE -ne 0) { StopSetup "npm ci failed. Check network access and retry." }

  Say "Prepare Prisma"
  npx prisma generate --schema prisma/schema.prisma
  if ($LASTEXITCODE -ne 0) { StopSetup "Prisma client generation failed." }
  if (-not $backup) {
    npx prisma migrate deploy --schema prisma/schema.prisma
    if ($LASTEXITCODE -ne 0) { StopSetup "Database migrations failed." }
  }

  Say "Create launcher"
  $launch = @"
`$ErrorActionPreference = 'Stop'
Set-Location '$($InstallRoot.Replace("'","''"))'
Start-Process -FilePath 'npm.cmd' -ArgumentList 'run','dev' -WorkingDirectory '$($InstallRoot.Replace("'","''"))' -WindowStyle Minimized
`$ready = `$false
for (`$i=0; `$i -lt 60; `$i++) {
  try {
    Invoke-WebRequest 'http://localhost:3000' -UseBasicParsing -TimeoutSec 2 | Out-Null
    `$ready = `$true
    break
  } catch { Start-Sleep -Seconds 2 }
}
if (`$ready) { Start-Process 'http://localhost:3000' } else { Start-Process 'http://localhost:3000' }
"@
  [IO.File]::WriteAllText((Join-Path $InstallRoot "Start-BidSphere.ps1"), $launch, (New-Object Text.UTF8Encoding($false)))
  $desktop = [Environment]::GetFolderPath("Desktop")
  $shortcutPath = Join-Path $desktop "BidSphere.lnk"
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($shortcutPath)
  $shortcut.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$InstallRoot\Start-BidSphere.ps1`""
  $shortcut.WorkingDirectory = $InstallRoot
  $shortcut.Description = "Start BidSphere marketplace"
  $shortcut.Save()

  Say "Setup completed"
  Write-Host "Installed at: $InstallRoot" -ForegroundColor Green
  Write-Host "A BidSphere desktop shortcut was created."
  Write-Host "Opening BidSphere..."
  if (-not $NoBrowser) { & (Join-Path $InstallRoot "Start-BidSphere.ps1") }
}
catch {
  Write-Host "`nINSTALLATION FAILED: $($_.Exception.Message)" -ForegroundColor Red
  Read-Host "Press Enter to close"
  exit 1
}
finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  $adminPassword = $null
  $appPassword = $null
}
