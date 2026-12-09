$ErrorActionPreference = 'Stop'

try {
    $projectPath = $PSScriptRoot
    $xamppPath = 'C:\xampp'
    $webRoot = Join-Path $xamppPath 'htdocs\kosku'
    $apachePath = Join-Path $xamppPath 'apache\bin\httpd.exe'
    $siteUrl = 'http://localhost/kosku/'

    if (-not (Test-Path $apachePath)) {
        throw 'Apache XAMPP tidak ditemukan. Pastikan XAMPP terpasang di C:\xampp.'
    }

    New-Item -ItemType Directory -Path $webRoot -Force | Out-Null
    & robocopy $projectPath $webRoot /MIR /XD (Join-Path $projectPath '.git') (Join-Path $projectPath 'docs') `
        /XF '*.sql' '*.ps1' '*.bat' 'config.local.php' 'config.example.php' 'README.md' `
        /NFL /NDL /NJH /NJS /NP | Out-Null
    $copyExitCode = $LASTEXITCODE
    if ($copyExitCode -ge 8) {
        throw "Proyek KosKu tidak berhasil disalin ke $webRoot (robocopy exit code $copyExitCode)."
    }

    $homepageReady = $false
    try {
        $homepage = Invoke-WebRequest -Uri $siteUrl -TimeoutSec 2 -UseBasicParsing
        $homepageReady = $homepage.StatusCode -eq 200 -and $homepage.Content -match 'KosKu'
    } catch {
        $homepageReady = $false
    }

    if (-not $homepageReady) {
        $listener = Get-NetTCPConnection -LocalPort 80 -State Listen -ErrorAction SilentlyContinue
        if ($listener) {
            throw 'Port 80 sedang digunakan, tetapi Apache XAMPP tidak menyajikan KosKu. Periksa konfigurasi Apache.'
        }

        $stdoutLog = Join-Path $env:TEMP 'kosku-apache.log'
        $stderrLog = Join-Path $env:TEMP 'kosku-apache-error.log'
        Start-Process -FilePath $apachePath -WorkingDirectory (Split-Path $apachePath) `
            -WindowStyle Hidden -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog

        for ($attempt = 0; $attempt -lt 20; $attempt++) {
            Start-Sleep -Milliseconds 500
            try {
                $homepage = Invoke-WebRequest -Uri $siteUrl -TimeoutSec 2 -UseBasicParsing
                if ($homepage.StatusCode -eq 200 -and $homepage.Content -match 'KosKu') {
                    $homepageReady = $true
                    break
                }
            } catch {
                continue
            }
        }
    }

    if (-not $homepageReady) {
        throw 'Apache XAMPP tidak berhasil menyajikan KosKu. Periksa Apache dan pastikan port 80 tersedia.'
    }

    try {
        Invoke-RestMethod -Uri ($siteUrl + 'api.php?action=session') -TimeoutSec 5 | Out-Null
        $clientHeader = @{ 'X-Kosku-Client' = '00000000-0000-4000-8000-000000000001' }
        Invoke-RestMethod -Uri ($siteUrl + 'api.php?action=data') -Headers $clientHeader -TimeoutSec 5 | Out-Null
    } catch {
        throw 'Server berjalan, tetapi database belum siap atau tabel aplikasi belum tersedia. Jalankan MySQL di XAMPP dan impor database.sql.'
    }

    Start-Process $siteUrl
} catch {
    Write-Error $_
    exit 1
}
