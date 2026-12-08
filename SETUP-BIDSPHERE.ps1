$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "=== BidSphere Setup ===" -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Install Node.js LTS: https://nodejs.org"
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw "npm is missing. Reinstall Node.js."
}
if (-not (Get-Command psql -ErrorAction SilentlyContinue)) {
    throw "Install PostgreSQL and add its bin folder to PATH."
}
if (Test-Path ".env") {
    throw ".env already exists. This script will not overwrite it."
}

Write-Host "Create an empty PostgreSQL database named bidsphere first."
$secure = Read-Host "Enter your PostgreSQL connection URL (hidden)" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $db = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
}
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}
if ($db -notmatch '^postgres(ql)?://') {
    throw "Invalid PostgreSQL connection URL."
}

function New-Secret {
    $bytes = New-Object byte[] 48
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    [Convert]::ToBase64String($bytes)
}

$envText = @"
DATABASE_URL="$db"
JWT_ACCESS_SECRET="$(New-Secret)"
JWT_REFRESH_SECRET="$(New-Secret)"
WEB_ORIGIN="http://localhost:3000"
API_PORT="4000"
NODE_ENV="development"
"@
[IO.File]::WriteAllText("$PWD\.env", $envText, (New-Object Text.UTF8Encoding($false)))

npm ci
if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed." }

npx prisma generate --schema prisma/schema.prisma
if ($LASTEXITCODE -ne 0) { throw "Prisma generation failed." }

npx prisma migrate deploy --schema prisma/schema.prisma
if ($LASTEXITCODE -ne 0) { throw "Database migration failed." }

Write-Host "Setup complete. Starting BidSphere..." -ForegroundColor Green
npm run dev
