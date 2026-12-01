# AutoDeploy — CI/CD Automation System

AutoDeploy demonstrates an end-to-end delivery pipeline for a Dockerized Node.js application. The dashboard shows the configured workflow; GitHub Actions provides the real test, build, and image-publishing runs.

## Features

- **Pipeline dashboard:** visualizes verification, Docker image builds, registry publishing, and local deployment.
- **Automated quality gates:** backend syntax checks and tests, production dependency audits, and a frontend production build.
- **Container integration checks:** GitHub Actions builds and starts the Compose stack, then smoke-tests the dashboard and API.
- **GHCR publishing:** successful releases publish backend and frontend images tagged with the commit SHA, `latest`, or a version tag.
- **One-command local deployment:** a PowerShell helper builds the stack, waits for health checks, and verifies the API.
- **Live workflow runs:** the dashboard reads recent runs for public repositories from GitHub's API without a hosted backend or access token.

## How to use

New to Docker? Start with the [Docker beginner's guide](./DOCKER_GUIDE.md), which explains the concepts and walks through this project's containers and commands.

### Run the dashboard locally

Install and start Docker Desktop, then run this from the project folder in PowerShell:

```powershell
.\scripts\deploy.ps1
```

The script validates Compose, builds the images, starts the services, waits for their health checks, and verifies the API. Open [http://localhost:8080](http://localhost:8080). The green **API healthy** indicator confirms the dashboard can reach its backend.

In the dashboard:

1. Review the four pipeline stages and quality checks.
2. Enter your public GitHub `owner/repository` and select **Save** to view its latest Actions runs. Use **Refresh** to reload them.
3. Use **Copy command** in the local deployment card to copy the PowerShell deployment command.

To start the stack without the helper script, run:

```powershell
docker compose up --build
```

Useful local commands:

```powershell
docker compose ps
docker compose logs -f
docker compose stop
docker compose start
docker compose down
```

Set `FRONTEND_PORT` in `.env` to use a different local port.

### Publish the dashboard on GitHub Pages

The AutoDeploy workflow can publish the static frontend to GitHub Pages whenever changes are pushed to `main`. In the repository, open **Settings → Pages**, set **Source** to **GitHub Actions**, and push to `main`. The deployment will appear in the **Actions** tab. If Pages was enabled after an earlier run failed, use **Actions → AutoDeploy CI/CD → Run workflow** and select `main` to deploy without another code change.

The project site URL is <https://thilankalhara.github.io/DevTask-Docker-Edition/>. GitHub Pages serves the static dashboard; the dashboard uses GitHub's public API to show recent workflow runs for public repositories. No API server, token, or payment card is needed for this feature. The health indicator is shown only when the app is running locally with Docker Compose.

### Enable GitHub Actions and image publishing

Create an **empty** GitHub repository, then run these commands from the project folder, replacing the example repository URL:

```powershell
git init -b main
git add .
git commit -m "Add AutoDeploy CI/CD system"
git remote add origin "https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git"
git push -u origin main
```

Open the repository's **Actions** tab to see the workflow. It runs checks for pull requests targeting `main` and pushes to `main`. After entering the repository as `YOUR-USERNAME/YOUR-REPOSITORY` in the dashboard, use its link to return to the real run history.

When a verified change reaches `main`, the workflow publishes both images to GitHub Container Registry (GHCR). To publish a versioned release, tag a commit and push the tag:

```powershell
git tag v1.0.0
git push origin v1.0.0
```

The GHCR packages may be private initially. In GitHub, open each package's **Package settings** and set its visibility to **Public** if you want anyone to pull the images.

## CI/CD pipeline

The [AutoDeploy workflow](.github/workflows/autodeploy.yml) runs on pull requests and pushes to `main`:

1. Installs locked dependencies, checks backend JavaScript syntax, runs backend tests, and audits production dependencies.
2. Audits frontend production dependencies and builds the optimized frontend.
3. Builds the Compose stack and smoke-tests the dashboard and API.
4. On `main`, version tags (`v*`), or a manual workflow run from `main`, builds and publishes backend and frontend images to GitHub Container Registry (GHCR). Images receive a full commit-SHA tag; `main` also publishes `latest`, and version tags preserve the release tag.

To enable image publishing, push this project to GitHub. The workflow uses the built-in `GITHUB_TOKEN`—no Docker Hub account or stored registry token is required. The first GHCR packages may be private; change each package's visibility to **Public** in GitHub Packages if you want anonymous public pulls.

On the dashboard, enter your GitHub `owner/repository` to open its actual Actions runs. Until you push the project to GitHub, the workflow definition is present locally but no hosted run history exists.

## Test locally

```powershell
Push-Location backend
npm ci
npm run check
npm test
npm audit --omit=dev
Pop-Location

Push-Location frontend
npm ci
npm audit --omit=dev
npm run build
Pop-Location
```

## Project layout

- `frontend/`: AutoDeploy pipeline dashboard and unprivileged Nginx image.
- `backend/`: Express health API and focused Node.js tests.
- `docker-compose.yml`: local dashboard/API stack with health checks and a private network.
- `scripts/deploy.ps1`: one-command local build, deployment, and health verification.
- `.github/workflows/autodeploy.yml`: automated checks, Compose smoke test, and GHCR publishing.
- `microstack/`: a separate, more advanced online-store microservices and observability exercise; see [microstack/README.md](./microstack/README.md).
