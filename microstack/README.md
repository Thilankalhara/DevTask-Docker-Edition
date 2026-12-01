# MicroStack

MicroStack is a small online store for learning Docker Compose and service-oriented application design. It runs independently from DevTask.

## Start the stack

From this directory:

```powershell
Copy-Item .env.example .env
# Edit .env and replace each example value with a unique, long local value.
docker compose up --build
```

Open the store at [http://localhost:8090](http://localhost:8090). Create an account or use the prefilled demo login (`learner@example.test` / `learnDocker123`). The seeded catalog is persisted in PostgreSQL.

Grafana is at [http://localhost:3001](http://localhost:3001). Use **Explore** to inspect traces, metrics, and structured logs. Services export OpenTelemetry data to the bundled Grafana LGTM container (Loki, Grafana, Tempo, and Prometheus).

## Architecture

```text
Browser
  │
  ▼
Web (unprivileged Nginx, port 8090)
  │ /api
  ▼
API Gateway ──► Auth service ──┐
     │       ├► Catalog service ├──► PostgreSQL (service-owned schema)
     │       │        │         │
     │       │        └─────────┴──► Redis product cache
     │       └► Orders service ─────► Catalog reservation API
     └──────── all services ─────────► OpenTelemetry / Grafana LGTM
```

- **Gateway:** one browser-facing API; routes requests to internal services. App services are not published to the host.
- **Auth:** account registration, scrypt password hashes, and short-lived JWTs.
- **Catalog:** seeded products, stock reservations, Redis read-through cache, and cache invalidation.
- **Orders:** user-scoped order history; calls Catalog to reserve stock, then compensates if order persistence fails.
- **PostgreSQL:** one container with namespaced tables. **Redis:** persistent cache service. Neither is exposed to the host.
- **Observability:** Node.js auto-instrumentation exports traces and metrics; request logs are also sent to the LGTM stack. All services still write to container stdout/stderr.
- **CI:** `.github/workflows/microstack-ci.yml` runs syntax checks and unit tests, validates Compose, builds and starts the stack, then exercises registration and order placement.

## Useful commands

```powershell
docker compose ps
docker compose logs -f gateway auth catalog orders
docker compose logs -f otel-lgtm
docker compose restart catalog
docker compose stop
docker compose start
docker compose down
docker compose down --volumes # Permanently deletes PostgreSQL, Redis, and Grafana data
```

## API examples

The browser-facing gateway is available through the web container at `http://localhost:8090/api`.

```powershell
# Public catalog (inspect x-cache response header for Redis HIT/MISS)
Invoke-WebRequest http://localhost:8090/api/catalog/products

# Register and keep the returned token for authenticated order requests
$account = Invoke-RestMethod -Method Post http://localhost:8090/api/auth/register `
  -ContentType 'application/json' `
  -Body '{"email":"you@example.test","password":"a-long-local-password"}'
$headers = @{ Authorization = "Bearer $($account.token)" }

# Place an order for product 1, then list your own orders
Invoke-RestMethod -Method Post http://localhost:8090/api/orders/orders `
  -Headers $headers -ContentType 'application/json' -Body '{"productId":1,"quantity":1}'
Invoke-RestMethod http://localhost:8090/api/orders/orders -Headers $headers
```

## Learning exercises

1. Stop `catalog` and observe how gateway errors and container health report the failure.
2. Load `/api/catalog/products` twice and inspect `x-cache`; place an order and confirm stock/cache invalidation.
3. Use Grafana Explore to follow a browser request across the gateway and downstream services.
4. Change an image tag and compare the build cache; make a source edit and rebuild only one service.
5. Add a new service and database schema, then extend the CI smoke test.

The default credentials and environment fallbacks are for local learning only. Do not deploy this stack or publish its defaults.
