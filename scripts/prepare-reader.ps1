param([switch]$WithModel)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')
$root = 'artifacts/runtime/english-reader'
$cache = 'artifacts/cache/english-reader'
New-Item -ItemType Directory -Force -Path "$root/runtime",$cache | Out-Null

function Get-ReaderAsset($url, $file, $digest) {
    if (-not (Test-Path -LiteralPath $file)) {
        curl.exe -fsSL --retry 2 --connect-timeout 25 $url -o "$file.part"
        if ($LASTEXITCODE -ne 0) { throw "Download failed: $url" }
        if ((Get-FileHash -LiteralPath "$file.part").Hash -ne $digest) { throw "Unexpected digest for $file.part" }
        Move-Item -LiteralPath "$file.part" -Destination $file
    } elseif ((Get-FileHash -LiteralPath $file).Hash -ne $digest) {
        throw "Unexpected digest for $file"
    }
}

if ($WithModel) {
    $model = Get-Content -Raw -LiteralPath 'src/main/services/reader-model.json' | ConvertFrom-Json
    Get-ReaderAsset $model.url "$root/model.gguf" $model.sha256
}
Get-ReaderAsset 'https://github.com/ggml-org/llama.cpp/releases/download/b13721/llama-b13721-bin-win-vulkan-x64.zip' "$cache/llama.zip" '3f70ff3e095674ff18579206c09eaf1a19f662b59fdea535fca6d7a589bdc2f5'
Expand-Archive -LiteralPath "$cache/llama.zip" -DestinationPath "$cache/llama" -Force
Get-ChildItem "$cache/llama" -Include '*.dll','llama-server.exe','LICENSE*' -Recurse |
    Where-Object { $_.Name -notlike '*-impl.dll' -or $_.Name -eq 'llama-server-impl.dll' } |
    Copy-Item -Destination "$root/runtime" -Force
if (-not (Test-Path -LiteralPath "$root/runtime/LICENSE-llama.cpp.txt")) {
    curl.exe -fsSL 'https://raw.githubusercontent.com/ggml-org/llama.cpp/b13721/LICENSE' -o "$root/runtime/LICENSE-llama.cpp.txt"
    if ($LASTEXITCODE -ne 0) { throw 'License download failed' }
}
