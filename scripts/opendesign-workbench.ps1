# Launch the regular browser workbench against its dedicated design data.
$ErrorActionPreference = 'Stop'
$env:SCHOOLOOM_DATA_DIR = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Scholoom/OpenDesignPreview/runtime'
$env:SCHOOLOOM_NODE_EXECUTABLE = (Get-Command node).Source
# Embedded terminals can omit the Windows paths used by the native toolchain.
if (-not $env:SystemDrive) { $env:SystemDrive = [IO.Path]::GetPathRoot($env:SystemRoot).TrimEnd('\') }
if (-not $env:windir) { $env:windir = $env:SystemRoot }
$folders = @{ ProgramData = 'CommonApplicationData'; ProgramFiles = 'ProgramFiles'; 'ProgramFiles(x86)' = 'ProgramFilesX86'; ProgramW6432 = 'ProgramFiles' }
foreach ($name in $folders.Keys) {
    if (-not [Environment]::GetEnvironmentVariable($name)) {
        $value = [Environment]::GetFolderPath($folders[$name])
        if ($value) { [Environment]::SetEnvironmentVariable($name, $value) }
    }
}
if (-not $env:ALLUSERSPROFILE) { $env:ALLUSERSPROFILE = $env:ProgramData }
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    pnpm build:shared
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    pnpm --filter @scholoom/desktop exec vite --config vite.config.ts --host 127.0.0.1 --port 5187 --strictPort
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
