# Сборка Лиры для Android без Android Studio и Gradle.
#   .\android\build.ps1            — собрать android\build\Lira.apk
#   .\android\build.ps1 -Inspect   — с отладкой страницы через chrome://inspect
#   .\android\build.ps1 -Trial     — отдельное приложение рядом с обычным: со своей музыкой и всегда с сайтом из out
# Сначала соберите сайт (npm run build): его копия кладётся внутрь приложения.
# Нужны JDK и Android SDK (build-tools 36.1.0, platforms\android-36).
param([switch]$Inspect, [switch]$Trial)
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$env:LOCALAPPDATA\Android\Sdk" }
$bt = "$sdk\build-tools\36.1.0"
$androidJar = "$sdk\platforms\android-36\android.jar"
$version = Get-Content "$root\version.json" -Raw | ConvertFrom-Json

function Invoke-Step {
    param([string]$Exe, [string[]]$Arguments)
    & $Exe @Arguments | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Ошибка: $Exe" }
}

# Ключ подписи: один на все версии, иначе обновление не встанет поверх. В git не попадает.
$ks = "$root\key\lira.keystore"
$passFile = "$root\key\password.txt"
if (-not (Test-Path $ks)) {
    New-Item -ItemType Directory -Force "$root\key" | Out-Null
    $bytes = New-Object byte[] 24
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    [IO.File]::WriteAllText($passFile, ([Convert]::ToBase64String($bytes) -replace '[+/=]', 'x'))
    Invoke-Step keytool @("-genkeypair", "-keystore", $ks, "-alias", "lira", "-keyalg", "RSA", "-keysize", "3072", "-validity", "20000", "-storepass:file", $passFile, "-dname", "CN=Lira")
}

$out = "$root\build"
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force "$out\gen", "$out\classes", "$out\dex" | Out-Null
Invoke-Step "$bt\aapt2.exe" @("compile", "--dir", "$root\res", "-o", "$out\res.zip")
$link = @("link", "-I", $androidJar, "--manifest", "$root\AndroidManifest.xml", "--java", "$out\gen", "--min-sdk-version", "29", "--target-sdk-version", "35",
    "--version-code", "$($version.code)", "--version-name", $version.name, "-o", "$out\base.apk", "$out\res.zip")
if ($Inspect -or $Trial) { $link += "--debug-mode" }
if ($Trial) { $link += @("--rename-manifest-package", "app.lira.trial") }
Invoke-Step "$bt\aapt2.exe" $link
$sources = @(Get-ChildItem "$root\src", "$out\gen" -Recurse -Filter *.java | ForEach-Object { $_.FullName })
Invoke-Step javac (@("--release", "8", "-Xlint:-options", "-encoding", "UTF-8", "-cp", $androidJar, "-d", "$out\classes") + $sources)
$classes = @(Get-ChildItem "$out\classes" -Recurse -Filter *.class | ForEach-Object { $_.FullName })
Invoke-Step java (@("-cp", "$bt\lib\d8.jar", "com.android.tools.r8.D8", "--release", "--min-api", "29", "--lib", $androidJar, "--output", "$out\dex") + $classes)
Invoke-Step jar @("--update", "--file", "$out\base.apk", "--no-manifest", "-C", "$out\dex", "classes.dex")
# Плеер внутри приложения: первый запуск не зависит от сайта. aapt2 пропускает папки на «_», поэтому кладём сами.
$web = "$root\..\out"
if (-not (Test-Path "$web\index.html")) { throw "Нет собранного сайта: сначала npm run build" }
New-Item -ItemType Directory -Force "$out\web\assets" | Out-Null
Copy-Item $web "$out\web\assets\site" -Recurse
Invoke-Step jar @("--update", "--file", "$out\base.apk", "--no-manifest", "-C", "$out\web", "assets")
Invoke-Step "$bt\zipalign.exe" @("-f", "-p", "4", "$out\base.apk", "$out\aligned.apk")
Invoke-Step java @("-jar", "$bt\lib\apksigner.jar", "sign", "--ks", $ks, "--ks-pass", "file:$passFile", "--out", "$out\Lira.apk", "$out\aligned.apk")
Write-Host "Готово: $out\Lira.apk ($($version.name))"
