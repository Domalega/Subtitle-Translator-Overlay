$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')
$root = (Get-Location).Path
$pkg = Get-Content package.json -Raw | ConvertFrom-Json
$build = Join-Path $root $pkg.build.directories.output
$packages = Join-Path $root 'artifacts/packages'
$runtime = Join-Path $build 'win-unpacked/resources/runtime'
$exe = 'Subtitle Translator Overlay.exe'
node scripts/check-licenses.js --dist
if ($LASTEXITCODE) { throw 'Packaged license verification failed.' }
if (-not (Test-Path -LiteralPath "$runtime/llama-server.exe")) { throw 'Reader engine missing' }

# Construct the distributable exclusively from known build files. Never enumerate release/data.
$stage = Join-Path $build ('stage-' + [guid]::NewGuid())
$destination = Join-Path $root 'release'
New-Item -ItemType Directory -Force -Path $stage,$destination,$packages | Out-Null
try {
    # Leave optional weights and paused downloads beside the launcher untouched.
    $launcher = $pkg.build.win.artifactName.Replace('${ext}', 'exe')
    Move-Item -LiteralPath "$build/$launcher" -Destination "$stage/$exe"
    $licenses = @("$build/win-unpacked/resources/voice/licenses/ONNX-MIT.txt",
        "$build/win-unpacked/resources/voice/licenses/ONNX-ThirdPartyNotices.txt",
        "$build/win-unpacked/resources/voice/licenses/Misaki-Kokoro-Apache-2.0.txt","$build/win-unpacked/LICENSE.electron.txt",
        "$build/win-unpacked/LICENSES.chromium.html","$build/win-unpacked/resources/ocr-model-README.md",
        "$runtime/LICENSE-llama.cpp.txt","$runtime/LICENSE-LLVM-OpenMP")
    Copy-Item -LiteralPath LICENSE,THIRD_PARTY_NOTICES.txt -Destination $stage
    $notices = [IO.File]::Open("$stage/THIRD_PARTY_NOTICES.txt", 'Append')
    try {
        foreach ($file in $licenses) {
            $bytes = [IO.File]::ReadAllBytes($file)
            if (!$bytes.Length) { throw "Empty notice: $file" }
            $notices.Write([Text.Encoding]::UTF8.GetBytes("`n`n===== $([IO.Path]::GetFileName($file)) =====`n"))
            $notices.Write($bytes)
        }
    } finally { $notices.Dispose() }
    $archive = Join-Path $packages "Subtitle-Translator-Overlay-$($pkg.version).zip"
    $zip = [IO.Compression.ZipFile]::Open("$stage/new.zip", 'Create')
    try {
        foreach ($file in @("$stage/$exe", "$stage/LICENSE", "$stage/THIRD_PARTY_NOTICES.txt")) {
            $name = 'Subtitle Translator Overlay/' + [IO.Path]::GetFileName($file)
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file,$name,($file.EndsWith('.exe') ? 'NoCompression' : 'Optimal')) | Out-Null
        }
    } finally { $zip.Dispose() }
    [IO.File]::Move("$stage/new.zip", $archive, $true)
    # Same-volume atomic replacements. The launcher is the final commit point.
    foreach ($name in @('LICENSE', 'THIRD_PARTY_NOTICES.txt', $exe)) {
        [IO.File]::Move("$stage/$name", "$destination/$name", $true)
    }
    if (Test-Path -LiteralPath "$destination/licenses.zip" -PathType Leaf) {
        [IO.File]::Move("$destination/licenses.zip", "$build/previous-licenses.zip", $true)
    }
    Write-Output "Ready: $destination/$exe"
} finally {
    if ((Split-Path $stage -Parent) -eq $build -and (Split-Path $stage -Leaf) -match '^stage-[a-f0-9-]{36}$') {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}
