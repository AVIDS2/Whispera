$ErrorActionPreference = "Stop"

$modelName = "sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01-mobile"
$archiveName = "$modelName.tar.bz2"
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$workspaceRoot = Split-Path -Parent $repositoryRoot
$wakewordRoot = Join-Path $workspaceRoot "jarvis\runtime\wakeword"
$modelDirectory = Join-Path $wakewordRoot $modelName
$archivePath = Join-Path $wakewordRoot $archiveName
$downloadUrl = "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/$archiveName"

New-Item -ItemType Directory -Path $wakewordRoot -Force | Out-Null
if (-not (Test-Path -LiteralPath $modelDirectory -PathType Container)) {
    try {
        Invoke-WebRequest -Uri $downloadUrl -OutFile $archivePath
    } catch {
        if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
            throw
        }
        gh release download kws-models --repo k2-fsa/sherpa-onnx --pattern $archiveName --dir $wakewordRoot
        if ($LASTEXITCODE -ne 0) {
            throw "GitHub CLI could not download the official sherpa-onnx wake-word model."
        }
    }
    tar -xjf $archivePath -C $wakewordRoot
}

$keywordsPath = Join-Path $modelDirectory "keywords.txt"
[System.IO.File]::WriteAllBytes($keywordsPath, [byte[]]@())

$venvPython = Join-Path $workspaceRoot "jarvis\.venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $venvPython -PathType Leaf)) {
    throw "Jarvis virtual environment was not found at $venvPython"
}
& $venvPython -m pip install --disable-pip-version-check -r (Join-Path $repositoryRoot "requirements-wakeword.txt")
Write-Host "Installed $modelName for the acoustic wake phrase 小爱同学."
