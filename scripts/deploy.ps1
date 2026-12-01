$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$port = if ($env:FRONTEND_PORT) { $env:FRONTEND_PORT } else { '8080' }
$dashboardUrl = "http://localhost:$port"

Push-Location $projectRoot
try {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw 'Docker CLI was not found. Install and start Docker Desktop, then retry.'
    }

    docker info *> $null
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker is installed but unavailable. Start Docker Desktop, then retry.'
    }

    docker compose config --quiet
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker Compose configuration is invalid.'
    }

    docker compose up --remove-orphans --build --detach --wait --wait-timeout 180
    if ($LASTEXITCODE -ne 0) {
        docker compose logs --no-color
        throw 'Deployment failed. Review the service logs above.'
    }

    $health = Invoke-RestMethod -Uri "$dashboardUrl/api/health" -TimeoutSec 10
    if ($health.status -ne 'ok') {
        throw 'The dashboard started, but its API health check failed.'
    }

    Write-Host "AutoDeploy is healthy: $dashboardUrl" -ForegroundColor Green
}
finally {
    Pop-Location
}
