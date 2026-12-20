<#
Script para descargar los modelos (weights) de face-api.js y copiarlos a `models/face-api`, además de vendorizar librerías frontend locales como Font Awesome, sql.js, html2pdf y Chart.js.
Requiere `git` instalado. Ejecutar desde la raíz del repositorio del proyecto.

Uso (PowerShell):
  .\tools\get_faceapi_weights.ps1
#>

$dest = Join-Path (Get-Location) -ChildPath 'models\face-api'
Write-Host "Destino de modelos: $dest"
if (!(Test-Path $dest)) { New-Item -ItemType Directory -Path $dest -Force | Out-Null }

$tmp = Join-Path (Get-Location) -ChildPath 'temp_faceapi_repo'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }

Write-Host 'Clonando repository face-api.js (solo una copia shallow)...'
git clone --depth 1 https://github.com/justadudewhohacks/face-api.js $tmp
if ($LASTEXITCODE -ne 0) { Write-Error 'Error: git clone falló. Asegúrese de tener git instalado.'; exit 1 }

Write-Host 'Copiando carpeta weights a models/face-api...'
$src = Join-Path $tmp 'weights'
if (!(Test-Path $src)) { Write-Error 'No se encontró la carpeta weights en el repo clonado.'; Remove-Item $tmp -Recurse -Force; exit 1 }

Copy-Item -Path (Join-Path $src '*') -Destination $dest -Recurse -Force

Write-Host 'Limpieza temporal...'
try {
    Remove-Item $tmp -Recurse -Force -ErrorAction Stop
} catch {
    Write-Warning "No se pudo eliminar el directorio temporal $tmp automáticamente. Intente eliminarlo manualmente si permanece después de ejecutar el script. Error: $($_.Exception.Message)"
}

Write-Host 'Modelos descargados en:' $dest

# Also vendor the browser bundle (face-api.min.js) into vendor/js so the app can run offline.
$vendorJs = Join-Path (Get-Location) -ChildPath 'vendor\js'
if (!(Test-Path $vendorJs)) { New-Item -ItemType Directory -Path $vendorJs -Force | Out-Null }

$faceApiCdn = 'https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/dist/face-api.min.js'
$outFile = Join-Path $vendorJs 'face-api.min.js'
Write-Host "Attempting to download face-api browser bundle to: $outFile"
try {
  Invoke-WebRequest -Uri $faceApiCdn -OutFile $outFile -UseBasicParsing -ErrorAction Stop
  Write-Host 'Downloaded face-api.min.js to vendor/js'
} catch {
  Write-Warning "Failed to download face-api.min.js from CDN. You can still run this script on a machine with internet to populate vendor/js. Error: $($_.Exception.Message)"
}
# Vendor remaining frontend CDN libraries for offline use
$vendorCss = Join-Path (Get-Location) -ChildPath 'vendor\css'
if (!(Test-Path $vendorCss)) { New-Item -ItemType Directory -Path $vendorCss -Force | Out-Null }
$vendorWebfonts = Join-Path (Get-Location) -ChildPath 'vendor\webfonts'
if (!(Test-Path $vendorWebfonts)) { New-Item -ItemType Directory -Path $vendorWebfonts -Force | Out-Null }

function Download-Asset($url, $outPath) {
    Write-Host "Downloading $url to $outPath"
    $dir = Split-Path $outPath -Parent
    if (!(Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    try {
        Invoke-WebRequest -Uri $url -OutFile $outPath -UseBasicParsing -ErrorAction Stop
        Write-Host "Downloaded: $outPath"
    } catch {
        Write-Warning ("Failed to download {0}: {1}" -f $url, $_.Exception.Message)
    }
}

$assets = @(
    @{ url = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/7.0.1/css/all.min.css'; out = Join-Path $vendorCss 'font-awesome.min.css' },
    @{ url = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.8.0/sql-wasm.js'; out = Join-Path $vendorJs 'sql-wasm.js' },
    @{ url = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.9.3/html2pdf.bundle.min.js'; out = Join-Path $vendorJs 'html2pdf.bundle.min.js' },
    @{ url = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js'; out = Join-Path $vendorJs 'chart.umd.min.js' }
)
foreach ($asset in $assets) {
    Download-Asset $asset.url $asset.out
}

$faWebfontsBase = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/7.0.1/webfonts'
$faWebfonts = @(
    'fa-brands-400.eot', 'fa-brands-400.svg', 'fa-brands-400.ttf', 'fa-brands-400.woff', 'fa-brands-400.woff2',
    'fa-regular-400.eot', 'fa-regular-400.svg', 'fa-regular-400.ttf', 'fa-regular-400.woff', 'fa-regular-400.woff2',
    'fa-solid-900.eot', 'fa-solid-900.svg', 'fa-solid-900.ttf', 'fa-solid-900.woff', 'fa-solid-900.woff2'
)
foreach ($fontFile in $faWebfonts) {
    Download-Asset "$faWebfontsBase/$fontFile" (Join-Path $vendorWebfonts $fontFile)
}