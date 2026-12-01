# Docker Guide for Beginners

This guide introduces Docker and shows how to use it with this AutoDeploy project. The examples use PowerShell on Windows and assume Docker Desktop is installed and running.

## What is Docker?

Docker packages an application with the files and runtime it needs into an **image**. You can start that image as an isolated **container**.

This makes it easier to run the same application on different computers without manually installing each application dependency on every computer. Containers are isolated processes that share the host operating system's kernel; they are usually lighter and quicker to start than virtual machines.

Docker's main parts are:

- **Docker CLI:** the `docker` command you type in a terminal.
- **Docker daemon (Engine):** builds images and manages containers, networks, and volumes.
- **Image:** a read-only template used to create containers.
- **Container:** a running instance of an image. You can start more than one container from the same image.
- **Registry:** a place to store and download images, such as Docker Hub or GitHub Container Registry (GHCR).
- **Dockerfile:** instructions for building an image.
- **Docker Compose:** a way to define and run multiple related containers from a YAML file.

## Why use Docker?

Docker is useful when you want to:

- Make development and deployment environments more consistent.
- Run an application without installing its runtime directly on your computer.
- Separate services and their dependencies.
- Start a multi-service application with a repeatable command.
- Build and publish the same application image for testing or deployment.

Docker does not automatically make software secure or guarantee that it will work on every system. Images, configuration, and application code still need to be maintained.

![Docker workflow: define a Dockerfile, build an image, run a container, and optionally share the image in a registry.](./docs/images/docker-image-to-container.svg)

## How this project uses Docker

This project has two services:

1. **`backend`** is a Node.js API listening on port `3000`.
2. **`frontend`** serves the dashboard on port `8080` inside its container and forwards `/api/` requests to the backend.

![AutoDeploy Docker architecture: a browser connects to the frontend container, which forwards API requests to the backend over the private Compose network.](./docs/images/autodeploy-docker-architecture.svg)

The root [docker-compose.yml](./docker-compose.yml) describes how to build and connect these services:

- Each service has a build context and Dockerfile.
- Compose connects both services to the `autodeploy` network. The frontend can reach the API at `backend:3000` using the service name.
- The frontend publishes a host port, by default `8080`. Open `http://localhost:8080` in your browser.
- The backend uses `expose` for port `3000`, which makes the port available to other containers on the Compose network, but does **not** publish it on your computer.
- Health checks let Docker report whether the services are responding.

The Dockerfiles use **multi-stage builds**. The frontend uses Node.js to create its static production files, then copies only those files into an Nginx image. The backend installs production dependencies and runs as a non-root user.

## Get ready

1. Install Docker Desktop for Windows and start it.
2. Open PowerShell in this project's root directory.
3. Check that Docker is available:

   ```powershell
   docker --version
   docker compose version
   docker info
   ```

If `docker info` cannot connect to the daemon, start Docker Desktop and try again.

## Start the whole project

From the project root, build the images and start the services:

```powershell
docker compose up --build
```

This runs in the foreground and shows service logs. Press **Ctrl+C** to stop the foreground process. To start it in the background instead:

```powershell
docker compose up --build --detach
```

Open the dashboard at `http://localhost:8080`. In this workspace, port `8080` is reserved by Windows, so the project is currently running at **http://localhost:18080**. If the default port is unavailable on your computer, choose another available port in the current PowerShell session and start Compose again:

```powershell
$env:FRONTEND_PORT = '18080'
docker compose up --build --detach
```

The value before the colon in the Compose port mapping is the **host port**; the value after it is the **container port**. For example, `18080:8080` means browse to port `18080` on your computer, while Nginx continues listening on `8080` inside the container.

The deployment helper also builds, starts, and checks the stack:

```powershell
.\scripts\deploy.ps1
```

It uses `FRONTEND_PORT` if that environment variable is set; otherwise, it uses port `8080`.

## Useful Docker Compose commands

Run these commands from the project root:

```powershell
docker compose ps                  # List this project's containers and status
docker compose logs                # Show logs from all services
docker compose logs -f backend     # Follow backend logs (Ctrl+C to stop following)
docker compose exec backend sh     # Open a shell in the running backend container
docker compose stop                # Stop the containers without removing them
docker compose start               # Start stopped containers again
docker compose down                # Stop and remove containers and the Compose network
```

`docker compose down` does not normally delete built images. This project currently defines no named data volumes. Be cautious with `docker compose down --volumes` and `docker system prune`: those commands can delete Docker-managed data or resources used by other projects.

Check the API through the dashboard's proxy:

```powershell
Invoke-RestMethod http://localhost:18080/api/health
```

Expected response:

```text
status  service
------  -------
ok      autodeploy-api
```

Use port `8080` in the URL instead if you are running the project on its default port.

## Build and run one image

Compose is the easiest way to run this project because its frontend and backend need to work together. To learn the image/container basics, you can build and run the backend on its own:

```powershell
docker build -t autodeploy-api:dev .\backend
docker image ls
docker run --name autodeploy-api-demo --rm -p 3000:3000 autodeploy-api:dev
```

The final command runs in the foreground. In a second PowerShell window, check the API:

```powershell
Invoke-RestMethod http://localhost:3000/api/health
```

Press **Ctrl+C** in the first window to stop and remove the demo container. The `--rm` option removes that container when it stops; it does not remove the image. `-p 3000:3000` publishes container port `3000` as host port `3000`.

## Read a Dockerfile

The backend [Dockerfile](./backend/Dockerfile) includes instructions such as:

- `FROM`: choose a base image, here Node.js on Alpine Linux.
- `WORKDIR`: choose the working directory inside the image.
- `COPY`: copy files from the build context into the image.
- `RUN`: execute a command while building the image, such as installing dependencies.
- `ENV`: set an environment variable for the image.
- `USER`: choose which user runs the application.
- `EXPOSE`: document the port the application listens on; this does not publish it to the host.
- `CMD`: set the default command when a container starts.

The frontend [Dockerfile](./frontend/Dockerfile) has two `FROM` stages: a Node.js build stage and a smaller Nginx production stage. Only the built website is copied into the final stage.

## Images, containers, ports, networks, and volumes

- **Images and containers:** an image is the template; a container is an instance made from it. Removing a container does not necessarily remove its image.
- **Ports:** `-p host-port:container-port` publishes a port to your computer. Compose `ports` does this; `expose` alone does not.
- **Networks:** Compose creates a private network for the project. Containers on it can communicate using their service names, such as `backend`.
- **Volumes:** volumes can keep data independently of a container's lifecycle. They are useful for databases and other persistent data. This project does not define a named volume.
- **Environment variables:** variables configure an application without changing its image. Compose sets `NODE_ENV` and `PORT` for the backend and reads `FRONTEND_PORT` for the frontend's host port.

## A simple learning path

Try these in order:

1. Run `docker compose ps` and identify the two services.
2. Run `docker compose logs -f backend`, then make a health request and watch the logs.
3. Run `docker image ls` to find the built images.
4. Stop the stack with `docker compose stop`, check that it stopped, and restart it with `docker compose start`.
5. Read both Dockerfiles and locate each `build` section in `docker-compose.yml`.
6. Change the host port with `FRONTEND_PORT`, then confirm which URL works in your browser.

## Troubleshooting

- **Docker daemon unavailable:** open Docker Desktop, wait until it has started, and retry `docker info`.
- **Port already in use or unavailable:** choose another host port, for example `$env:FRONTEND_PORT = '18080'`, then recreate the frontend with `docker compose up --build --detach`.
- **A service is unhealthy:** check `docker compose ps` and `docker compose logs backend` or `docker compose logs frontend`.
- **The page opens but the API is unhealthy:** try `http://localhost:<host-port>/api/health`, then inspect both services' logs.

For the project's deployment and CI/CD details, see the [README](./README.md).
