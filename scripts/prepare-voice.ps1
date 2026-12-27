$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')
$cache = 'artifacts/cache/voice-assets'
$target = 'artifacts/runtime/voice'
$hf = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231'
$ort = 'https://raw.githubusercontent.com/microsoft/onnxruntime/v1.21.0'
New-Item -ItemType Directory -Force -Path $cache,$target,"$target/node_modules/onnxruntime-common","$target/ort","$target/licenses" | Out-Null
function Get-VoiceAsset($name, $url, $hash) {
    $file = "$cache/$name"
    if (!(Test-Path -LiteralPath $file)) {
        curl.exe -fsSL --retry 3 --connect-timeout 25 $url -o "$file.part"
        if ($LASTEXITCODE -or (Get-FileHash "$file.part").Hash -ne $hash) { throw "Download failed: $name" }
        Move-Item -LiteralPath "$file.part" -Destination $file
    }
    if ((Get-FileHash $file).Hash -ne $hash) { throw "Unexpected voice asset: $name" }
    if ($name -match '\.(bin|json|onnx)$') { Copy-Item -LiteralPath $file -Destination $target -Force }
}
Get-VoiceAsset 'model_quantized.onnx' "$hf/onnx/model_quantized.onnx" 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478'
Get-VoiceAsset 'tokenizer.json' "$hf/tokenizer.json" '77A02C8E164413299B4B4C403B14F8E0E1C1B727DB4D46A09D6327B861060A34'
Get-VoiceAsset 'af_heart.bin' "$hf/voices/af_heart.bin" 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b'
Get-VoiceAsset 'am_michael.bin' "$hf/voices/am_michael.bin" '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1'
Get-VoiceAsset 'bf_emma.bin' "$hf/voices/bf_emma.bin" '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73'
Get-VoiceAsset 'bm_george.bin' "$hf/voices/bm_george.bin" 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc'
Get-VoiceAsset 'misaki.zip' 'https://files.pythonhosted.org/packages/82/ec/0ee4110ddb54278b8f21c40a140370ae8f687036c4edf578316602697c56/misaki-0.9.4-py3-none-any.whl' '90e2eeb169786c014c429e5058d2ea6bcd02d651f2a24450ba6c9ffc0f8da15a'
Get-VoiceAsset 'ort.tgz' 'https://registry.npmjs.org/onnxruntime-node/-/onnxruntime-node-1.21.0.tgz' 'C711A4048A8B460A70DE25A5008B1628E3773878EF9DEEC1DD4A4CCAB46DE01A'
Get-VoiceAsset 'common.tgz' 'https://registry.npmjs.org/onnxruntime-common/-/onnxruntime-common-1.21.0.tgz' '9C6126102B312514E64703C0922772974EE5C83E89EB345161226BCFEB67A22C'
Get-VoiceAsset 'LICENSE' "$ort/LICENSE" '2F07C72751AED99790B8A4869CF2311DF85A860B22DED05FA22803587A48922C'
Get-VoiceAsset 'ThirdPartyNotices.txt' "$ort/ThirdPartyNotices.txt" '8C06E8CFF286A4A117B3B246A4C7DA68428A144AF757823DB50E3D6520941EC6'
Copy-Item "$cache/LICENSE" "$target/licenses/ONNX-MIT.txt" -Force
Copy-Item "$cache/ThirdPartyNotices.txt" "$target/licenses/ONNX-ThirdPartyNotices.txt" -Force
tar.exe -xf "$cache/ort.tgz" -C "$target/ort" --strip-components 1 package/dist package/bin/napi-v3/win32/x64
if ($LASTEXITCODE) { throw 'ONNX runtime extraction failed' }
tar.exe -xf "$cache/common.tgz" -C "$target/node_modules/onnxruntime-common" --strip-components 1 package/dist/cjs package/package.json
if ($LASTEXITCODE) { throw 'ONNX common extraction failed' }
tar.exe -xf "$cache/misaki.zip" -C $target --strip-components 2 'misaki/data/gb_*.json' 'misaki/data/us_*.json'
if ($LASTEXITCODE) { throw 'Phoneme lexicons missing' }
tar.exe -xf "$cache/misaki.zip" -C "$target/licenses" --strip-components 2 'misaki-0.9.4.dist-info/licenses/LICENSE'
if ($LASTEXITCODE) { throw 'Apache license missing' }
Move-Item "$target/licenses/LICENSE" "$target/licenses/Misaki-Kokoro-Apache-2.0.txt" -Force
node -e "require('./artifacts/runtime/voice/ort/dist/index.js')"
if ($LASTEXITCODE) { throw 'ONNX unavailable' }
