# ObservableShop

![Node.js](https://img.shields.io/badge/Node.js-Express-339933?logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Prometheus](https://img.shields.io/badge/Prometheus-metrics-E6522C?logo=prometheus&logoColor=white)
![Grafana](https://img.shields.io/badge/Grafana-dashboards-F46800?logo=grafana&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)
[![CI](https://github.com/Faddy01/observable-shop/actions/workflows/ci.yml/badge.svg)](https://github.com/Faddy01/observable-shop/actions/workflows/ci.yml)

A small online shop built as microservices, with Prometheus and Grafana monitoring. A portfolio project, built step by step.

> **Status: in active development.** Three services run: Product, Order and Payment (payments are simulated). Planned parts are marked as planned. See the status table and the roadmap.

**Contents:** [Status](#current-status) · [Architecture](#architecture) · [Order flow](#how-an-order-flows) · [API](#api) · [Run it locally](#run-it-locally) · [Minikube](#run-it-on-minikube) · [Links](#local-links) · [Security](#security) · [Challenges](#challenges-and-fixes) · [Roadmap](#roadmap)

## Current status

| Area | State |
|------|-------|
| Product Service (Node.js/Express) | **Working.** 5 CRUD endpoints, validation, Swagger docs, PostgreSQL, structured logs, Prometheus metrics |
| Docker image of the Product Service | **Working.** Multi-stage build, non-root user, healthcheck |
| Local stack (Docker Compose) | **Working.** PostgreSQL, RabbitMQ, pgAdmin, Prometheus, Grafana, Elasticsearch, Kibana, Jaeger, Node Exporter, cAdvisor |
| Prometheus scraping the services | **Working.** Product Service (from the host), Order and Payment Services (containers) |
| Machine and container metrics | **Working.** Node Exporter and cAdvisor scraped by Prometheus; community Grafana dashboards 1860 and 14282, imported by hand |
| Project dashboard in Grafana | **Working.** Five panels (requests, orders, payments), saved in `observability/grafana/observable-shop-dashboard.json`. Imported by hand; Prometheus must be the default data source |
| Traces (OpenTelemetry, Jaeger) | **Working in Docker Compose.** One order shows up as one trace across the Order, Product and Payment Services, including the database calls |
| Logs (Filebeat, Elasticsearch, Kibana) | **Working in Docker Compose.** Request logs carry the trace ID, so the logs of one order can be found in Kibana |
| One-page Grafana dashboard | **Working in Docker Compose.** Service state, requests, container CPU and memory, logs and traces; loaded from files at start |
| Order Service (Node.js/Express) | **Working.** CRUD endpoints, own database, gets price and stock from the Product Service. Creating an order reduces the product stock (409 if not enough). Prometheus metrics. Runs in a container with its own Dockerfile and Compose file |
| Payment Service (Node.js/Express) | **Working, simulated.** Payments are saved in PostgreSQL (no real money), one payment per order. Called by the Order Service. Prometheus metrics. Runs in a container with its own Dockerfile and Compose file |
| RabbitMQ | **Working.** If the Payment Service cannot be reached, the payment request waits in a queue and the order is confirmed or cancelled later |
| API Gateway | Planned |
| Kubernetes (Minikube) | **In progress.** PostgreSQL, RabbitMQ and the three services run in their own namespace. Settings come from ConfigMaps and an Ingress serves the product and order APIs. The manifests set readiness probes, and CPU and memory requests and limits. Monitoring inside the cluster is not part of the project yet |
| Helm chart | Planned |
| Tests | **Started.** 6 automated tests for the Payment Service; the other two services have none yet |
| CI (GitHub Actions) | **Working.** Runs the tests, builds the three Docker images and, on `main`, pushes them to GitHub Container Registry. No deployment step yet |

## Architecture

Glowing boxes with moving lines work today. Dashed boxes and lines are planned.

![ObservableShop architecture](docs/architecture.svg)

Note: logs and traces are collected in the Docker Compose setup only, not yet in Minikube.

### Running on Minikube

The same three services, PostgreSQL and RabbitMQ also run in a local Kubernetes cluster. Their settings come from ConfigMaps, and an Ingress serves the product and order APIs. The manifests are in [`kubernetes/`](kubernetes/).

![ObservableShop on Minikube](docs/kubernetes.svg)

## How an order flows

```mermaid
sequenceDiagram
    participant C as Client
    participant O as Order Service
    participant P as Product Service
    participant Y as Payment Service
    participant Q as RabbitMQ
    C->>O: POST /api/orders
    O->>P: check product and stock
    O->>P: reduce stock
    O->>O: save order as PENDING
    O->>Y: ask for payment
    alt payment SUCCESS
        O-->>C: 201, order CONFIRMED
    else payment FAILED
        O->>P: restore stock
        O-->>C: 201, order CANCELLED
    else Payment Service not reachable
        O->>Q: queue payment request
        O-->>C: 201, order stays PENDING
        Q->>Y: deliver when it is back
        Y->>Q: payment result
        Q->>O: confirm or cancel the order
    end
```

A missing product gives 404, too little stock gives 409, and bad input gives 400.

### When a service does not answer

Every call has a 3 second timeout and at most 3 attempts, with a longer wait each time (200 ms, then 400 ms).

| Call | Retried when | Why |
|------|--------------|-----|
| Get product | no answer or server error | reading changes nothing |
| Create payment | no answer or server error | the Payment Service keeps one payment per order |
| Reduce or restore stock | only if the request never arrived | repeating it could change the stock twice |

If the Product Service stays unavailable, the Order Service answers `503`. If the Payment Service stays unavailable, the order stays `PENDING` and the payment request goes to RabbitMQ.

### Asynchronous payment with RabbitMQ

| Queue | From | To |
|-------|------|----|
| `payment.requests` | Order Service | Payment Service |
| `payment.results` | Payment Service | Order Service |

- The queues are durable and the messages persistent, so a waiting request survives a restart of RabbitMQ.
- A message is removed only after it has been handled. If handling fails, it is tried again after 5 seconds.
- A message delivered twice does no harm: one payment per order, and only a `PENDING` order changes.
- Both services reconnect by themselves if the connection to RabbitMQ is lost.

Known gaps:
- If a stock request times out after it arrived, the Order Service cannot know whether the stock changed.
- If RabbitMQ is also down when the order is created, the request is not queued and the order stays `PENDING`.
- If an order is cancelled while its payment waits in the queue, the payment is still recorded (there is no refund step).
- A message that always fails is retried forever (no dead-letter queue).

## API

### Product Service (port 3001)

| Method and path | Action |
|-----------------|--------|
| `GET /api/products` | list, with pagination |
| `GET /api/products/:id` | one product |
| `POST /api/products` | create (validated) |
| `PUT /api/products/:id` | update (validated) |
| `DELETE /api/products/:id` | delete |
| `POST /api/products/:id/reduce-stock` | reduce stock, 409 if not enough |
| `POST /api/products/:id/restore-stock` | give stock back |
| `GET /health`, `/ready` | liveness and ready check (`/ready` does not check the database yet) |
| `GET /metrics` | Prometheus metrics |
| `GET /api-docs` | Swagger UI |

Built in: JSON logs (Winston), request counter and duration histograms (prom-client), graceful shutdown, helmet and CORS.

### Order Service (port 3002)

| Method and path | Action |
|-----------------|--------|
| `GET /api/orders` | list orders |
| `GET /api/orders/:id` | one order |
| `POST /api/orders` | create: checks the product, reduces its stock and asks for payment (CONFIRMED or CANCELLED) |
| `PUT /api/orders/:id` | change the status: PENDING to CANCELLED, CONFIRMED to SHIPPED or CANCELLED (else 409); CONFIRMED comes only from payment |
| `DELETE /api/orders/:id` | delete; a pending or confirmed order gives the stock back first |
| `GET /health`, `/ready` | liveness; ready only if the database answers |
| `GET /metrics` | Prometheus metrics |

### Payment Service (port 3003)

| Method and path | Action |
|-----------------|--------|
| `POST /api/payments` | simulated payment: SUCCESS up to 10000, FAILED above; one per order (a repeat returns the first, another amount gets 409) |
| `GET /api/payments/:id` | one payment |
| `GET /health`, `/ready` | liveness; ready only if the database answers |
| `GET /metrics` | Prometheus metrics |

## Tested by hand

Checked against the running services between 27 December 2026 and 1 January 2027. These are manual checks from the command line, not automated tests.

| Check | Result |
|-------|--------|
| Two requests for the same order, sent at the same time | one `201` and one `200`, both with the same payment id |
| Restart the Payment Service, then read the payment | `200`, the payment is still there |
| Same order again with a different amount | `409`, the request is refused |
| Create an order while the Product Service is stopped | 3 attempts, then `503` |
| Create an order while the Payment Service is stopped | `201`, the order stays `PENDING` and the payment is queued |
| Start the Payment Service again | the order becomes `CONFIRMED` by itself |
| Restart RabbitMQ while a payment waits in the queue | the request is kept and the order becomes `CONFIRMED` |
| Order Service `/ready` with the database running | `200` |
| Order Service `/ready` and `/health` with the database container stopped | `503` and `200` |
| Start the database again, then `/ready` | `200` |
| Create a product and an order inside Minikube | the order is `CONFIRMED` |
| Read products and orders through the Ingress in Minikube | both answer, the orders are listed |

## Automated tests and CI/CD

The Payment Service has 6 tests. They use an in-memory stand-in for the database, so they need neither PostgreSQL nor RabbitMQ.

```bash
cd microservices/payment-service
npm ci
npm test
```

On every push to `main` and on every pull request, [GitHub Actions](.github/workflows/ci.yml) runs these tests and then builds the three Docker images.

### Publishing the images

On `main`, after the tests and builds pass, a publish job pushes each image to GitHub Container Registry with two tags, the commit and `latest`:

```bash
docker pull ghcr.io/faddy01/observable-shop/product-service:latest
docker pull ghcr.io/faddy01/observable-shop/order-service:latest
docker pull ghcr.io/faddy01/observable-shop/payment-service:latest
```

The job signs in with the `GITHUB_TOKEN` of the run, and only this job may write packages. This is continuous delivery of images: nothing deploys them, and the Kubernetes manifests still use locally built images.

The first publish failed once. What happened is described under [Challenges and fixes](#challenges-and-fixes).

## Run it locally

Prerequisites: Docker Desktop or OrbStack (the setup uses `host.docker.internal`, which plain Linux Docker does not provide by default), and Node.js 22.15 or newer.

**1. Start the supporting stack** (PostgreSQL is on host port 5433)

```bash
docker compose -f docker-compose.stack.yml -f docker-compose.node.yml -f docker-compose.cadvisor.yml up -d
```

**2. Create the tables** (first time only)

```bash
docker exec -i observable-shop-db psql -U postgres -d product_db < database/migrations/001-initial-products-table.sql
docker exec observable-shop-db psql -U postgres -c "CREATE DATABASE order_db;"
docker exec -i observable-shop-db psql -U postgres -d order_db < database/migrations/002-initial-orders-table.sql
docker exec observable-shop-db psql -U postgres -c "CREATE DATABASE payment_db;"
docker exec -i observable-shop-db psql -U postgres -d payment_db < database/migrations/003-initial-payments-table.sql
```

**3. Start the Product Service** (keep this terminal open)

```bash
cd microservices/product-service
cp .env.example .env        # then set DATABASE_PORT=5433; the OTEL lines switch tracing on
npm install
npm start
```

**4. Start the Payment Service** (second terminal, from the project folder)

Put `DB_PASSWORD=<your Postgres password>` into a `.env` file in the project root, then:

```bash
docker build -t payment-service:1.0 ./microservices/payment-service
docker compose -f docker-compose.stack.yml -f docker-compose.payment.yml up -d
```

**5. Start the Order Service** (third terminal, from the project folder)

With the same `.env` file:

```bash
docker build -t order-service:1.0 ./microservices/order-service
docker compose -f docker-compose.stack.yml -f docker-compose.order.yml up -d
```

### See everything on one page

Filebeat starts with the supporting stack. It reads the Order and Payment Service container logs and the Product Service log file.

In Grafana (http://localhost:3000) add Prometheus (`http://prometheus:9090`) as a data source, then open the [one-page dashboard](http://localhost:3000/d/observable-shop-all). Create an order, then click a dot or a trace ID to see the whole trace. The Elasticsearch and Jaeger data sources are set up from [`observability/grafana/provisioning`](observability/grafana/provisioning).

Jaeger (http://localhost:16686) and Kibana (http://localhost:5601, data view `filebeat-*`) show the same traces and logs.

## Run it on Minikube

Prerequisites: Docker, Minikube and kubectl. Run these from the project folder. Choose your own passwords.

```bash
minikube start
kubectl apply -f kubernetes/namespace.yaml
kubectl -n observable-shop create secret generic db-secret --from-literal=DB_PASSWORD=<db-password>
kubectl -n observable-shop create secret generic mq-secret --from-literal=USER=shop \
  --from-literal=PASSWORD=<mq-password> --from-literal=URL=amqp://shop:<mq-password>@rabbitmq:5672
kubectl apply -f kubernetes/configmap.yaml
kubectl apply -f kubernetes/postgres.yaml -f kubernetes/rabbitmq.yaml
kubectl -n observable-shop rollout status deployment/postgres
```

Create the databases and tables (first time only):

```bash
for pair in product_db:001-initial-products-table order_db:002-initial-orders-table payment_db:003-initial-payments-table; do
  db=${pair%%:*}
  kubectl -n observable-shop exec deploy/postgres -- psql -U postgres -c "CREATE DATABASE $db;"
  kubectl -n observable-shop exec -i deploy/postgres -- psql -U postgres -d $db < database/migrations/${pair#*:}.sql
done
```

Build the images, load them into Minikube and start the services:

```bash
for s in product order payment; do
  docker build -t $s-service:1.0 ./microservices/$s-service
  minikube image load $s-service:1.0
  kubectl apply -f kubernetes/$s-service.yaml
done
kubectl -n observable-shop get pods
```

Open the product and order APIs through the Ingress (the Minikube IP must be reachable from your terminal, as it is on Linux):

```bash
minikube addons enable ingress
kubectl apply -f kubernetes/ingress.yaml
curl http://$(minikube ip)/api/products
curl http://$(minikube ip)/api/orders
```

## Local links

These work on your own machine after the steps above.

| Service | Links |
|---------|-------|
| Product Service | [Swagger UI](http://localhost:3001/api-docs) · [health](http://localhost:3001/health) · [products](http://localhost:3001/api/products) · [metrics](http://localhost:3001/metrics) |
| Order Service | [orders](http://localhost:3002/api/orders) · [health](http://localhost:3002/health) · [ready](http://localhost:3002/ready) · [metrics](http://localhost:3002/metrics) |
| Payment Service | [health](http://localhost:3003/health) · [metrics](http://localhost:3003/metrics) |

| Tool | URL |
|------|-----|
| Grafana | http://localhost:3000 |
| Prometheus | http://localhost:9090 |
| pgAdmin | http://localhost:5050 |
| RabbitMQ management | http://localhost:15672 (development login in `docker-compose.stack.yml`) |
| Kibana | http://localhost:5601 |
| Jaeger | http://localhost:16686 |
| cAdvisor | http://localhost:8081 |

Settings live in `.env` files, which are never committed.

## Known limits

- The stock and payment endpoints have no authentication
- Payments are simulated (no real money)
- Sending the same order twice creates two orders (no idempotency key)
- The Product Service `/ready` always answers READY; it does not check the database
- If neither the Payment Service nor RabbitMQ can be reached, the order stays PENDING and can only be cancelled
- Returning stock on errors was tested only with stand-in functions
- The rollback when saving an order fails is not tested
- The Order Service counters start at zero when it restarts
- In Minikube the Ingress uses plain HTTP and the APIs have no authentication, so it is for local use only
- Prometheus and Grafana do not run inside Minikube yet
- Only the Payment Service has automated tests; they do not cover the database or RabbitMQ
- CI pushes images but does not deploy them
- One failed publish job cancels the other two, so only some images may be published
- The CI does not scan for vulnerabilities, and npm reports some in the Product Service dependencies that are not fixed yet
- Traces and logs are not collected in Minikube yet
- Messages that go through RabbitMQ were not checked in Jaeger

## Repository layout

    microservices/product-service   working service
    microservices/order-service     working service
    microservices/payment-service   working, simulated payments, with tests
    observability/prometheus        Prometheus settings
    observability/grafana           dashboards and data source settings
    observability/filebeat          log shipping to Elasticsearch
    kubernetes/                     Minikube manifests
    docs/                           architecture diagrams
    .github/workflows/              CI: tests, image builds and publishing
    database/migrations/            products, orders and payments tables
    docker-compose.stack.yml        the local stack
    docker-compose.order.yml        Order Service container
    docker-compose.payment.yml      Payment Service container
    docker-compose.node.yml         Node Exporter
    docker-compose.cadvisor.yml     cAdvisor
    status-dashboard.sh             shows which containers are up

## Security

This project runs locally for development. It is **not ready to be exposed to the internet**.

**In place today**
- Input validation on requests (express-validator in the Product Service, checks in the Order and Payment Services)
- Parameterized SQL queries
- Security headers with helmet (Product Service only)
- All three Dockerfiles use a non-root user
- `.env` files are not committed

**Missing today**
- No login or authorization on any endpoint, including the stock endpoints
- No HTTPS
- CORS in the Product Service accepts any origin
- The local stack uses default development passwords (PostgreSQL, pgAdmin, Grafana, RabbitMQ)

**Planned for the AWS deployment (not built yet)**
- HTTPS on the load balancer
- Authentication for endpoints that change data
- Databases in private subnets, limited by security groups
- Passwords in AWS Secrets Manager
- IAM roles with only the permissions each service needs

## Challenges and fixes

Problems that came up while building this project, and how each one was handled.

### 1. The first image publish was refused

- **What happened:** The publish job of the Order Service failed with `error from registry: denied`, after the image layers had been uploaded. The other two publish jobs were cancelled; the Product Service had already pushed both tags.
- **How it was found:** The end of the log showed only clean-up steps. Filtering the job log for `##[error]`, with the lines before it, showed the message.
- **Cause:** Not known. It was the first publish of these packages, but this was not confirmed as the reason. The cancelled jobs are explained: a matrix stops on the first failure by default.
- **Fix:** The failed jobs were run again (`gh run rerun <run-id> --failed`). All jobs passed, with no code change.
- **Lesson:** Read the log of the failed job itself, and say openly when a cause is not known.

### 2. Order Service crashed when the database stopped

- **What happened:** Stopping the database container took the whole Order Service down, not only its database calls.
- **Cause:** The database connection pool had no error handler.
- **Fix:** A handler was added, and `/ready` now answers `503` while the database is down and `200` again when it is back.
- **Lesson:** Test what happens when a dependency goes away, not only when it works.

### 3. An unpaid order could be shipped

- **What happened:** With the Payment Service stopped, an order stayed `PENDING`, and a `PUT` request could still set it to `SHIPPED`.
- **How it was found:** The weakness was seen in the code and then tried on the running system.
- **Cause:** Any known status could be set from any other.
- **Fix:** Only certain changes are allowed now. `CONFIRMED` comes only from a successful payment, and a `PENDING` order can only be cancelled.
- **Lesson:** Rules about money have to be enforced by the service itself.

### 4. Cancelling an order did not return the stock

- **What happened:** The stock stayed reduced after an order was cancelled or deleted.
- **Cause:** The undo step was missing.
- **Fix:** The Order Service now gives the stock back on cancel and delete.
- **Lesson:** Think about the undo path of every action.

### 5. Order and Payment logs never arrived

- **What happened:** No logs of the Order and Payment Services reached Elasticsearch.
- **Cause:** Filebeat did not get the container names, so its filter dropped every line.
- **Fix:** Setting `DOCKER_API_VERSION=1.44` for Filebeat.
- **Lesson:** When a dashboard is empty, check the collector and its filter too.

### 6. The image did not contain a file the app needed

- **What happened:** The Product Service image was built without `swagger.js`.
- **Cause:** The Dockerfile did not copy the file.
- **Fix:** The file was added to the `COPY` line.
- **Lesson:** Build and run the image after changing the app.

### 7. `docker compose up --build` failed

- **What happened:** Building through Compose did not work on my machine.
- **Cause:** The build tool (buildx) on the machine was too old.
- **Fix:** Build with `docker build`, then start with `docker compose up --no-build`.
- **Lesson:** Know the steps that a shortcut command hides.

### 8. A fix was missing in the running container

- **What happened:** After applying a change, the container still behaved as before.
- **Cause:** An old patch file with the same name had been applied.
- **Fix:** Each patch now has its own name.
- **Lesson:** Check that the running code really is the new code.

### 9. Port 5432 was already taken

- **What happened:** The database container could not use the usual PostgreSQL port.
- **Cause:** Another PostgreSQL on my machine was using it.
- **Fix:** The container uses host port 5433.
- **Lesson:** Check which ports are in use before choosing one.

## Roadmap

### Phase 1: Foundation (Week 1) done
- [x] Project structure, Git and GitHub over SSH
- [x] Product Service with 5 CRUD endpoints and PostgreSQL
- [x] Logging, error handling, health and metrics endpoints
- [x] Docker image, built and tested
- [x] Local observability stack in Docker Compose

### Phase 2: Service communication (Week 2) done
- [x] Order Service
- [x] Payment Service (simulated, saved in PostgreSQL, in a container, with metrics)
- [x] REST calls between services, with error handling and retries
- [x] RabbitMQ for asynchronous messages
- [x] Full flow: Product, Order, Payment (with simulated payments)

### Phase 3: Kubernetes (Week 3) done
- [x] Namespace, Deployments, StatefulSet, Services and Secrets
- [x] Deploy to Minikube
- [x] ConfigMaps and Ingress

### Phase 4: Metrics (Week 4)
- [x] Connect Prometheus to every service (Product, Order and Payment)
- [x] Grafana dashboards
- [ ] Alert rules

### Phase 5: Logs and traces (Week 5)
- [x] Ship logs to Elasticsearch and search them in Kibana (Docker Compose)
- [ ] Kibana dashboards
- [x] Jaeger tracing across services (Docker Compose)

### Phase 6: CI/CD (Week 6)
- [x] GitHub Actions: test the Payment Service and build the images
- [x] Publish the images to GitHub Container Registry
- [ ] Tests for the Product and Order Services
- [ ] Deployment step
- [ ] Security scanning, rollback strategy

### Phase 7: AWS with Terraform (planned)
- [ ] Terraform for the AWS infrastructure (VPC, EKS, IAM)
- [ ] Deploy the services to Amazon EKS
- [ ] Remove the resources after testing to control cost

## Tech stack

| Layer | Technology | State |
|-------|-----------|-------|
| Service | Node.js, Express | in use |
| Database | PostgreSQL | in use |
| Containers | Docker, Docker Compose | in use |
| Metrics | Prometheus, Grafana | in use: all three services, machine and containers scraped |
| Logs | Elasticsearch, Kibana | in use in Docker Compose: request logs through Filebeat |
| Tracing | Jaeger | in use in Docker Compose: traces through OpenTelemetry |
| Messaging | RabbitMQ | in use: payment requests and results |
| Orchestration | Kubernetes, Helm | Kubernetes in use on Minikube; Helm planned |
| CI/CD | GitHub Actions | CI in use (tests, image builds, images pushed to GHCR); deployment planned |
| Infrastructure as Code | Terraform | planned |
| Cloud | AWS (EKS) | planned |

## License

MIT, see the [LICENSE](LICENSE) file.

Last updated: 1 January 2027
