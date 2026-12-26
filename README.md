# ObservableShop

A microservices portfolio project with Prometheus and Grafana monitoring, built step by step. Log and trace collection are planned.

> **Status: in active development.** Two services are built and running: Product Service and Order Service. The rest of the architecture is planned and is shown as such below. See the status table and the roadmap.

## Current status

| Area | State |
|------|-------|
| Product Service (Node.js/Express) | **Working.** 5 CRUD endpoints, validation, Swagger docs, PostgreSQL, structured logs, Prometheus metrics |
| Docker image of the Product Service | **Working.** Multi-stage build, non-root user, healthcheck |
| Local stack (Docker Compose) | **Working.** PostgreSQL, pgAdmin, Prometheus, Grafana, Elasticsearch, Kibana, Jaeger, Node Exporter, cAdvisor |
| Prometheus scraping the services | **Working.** Product Service (from the host) and Order Service (container) |
| Machine and container metrics | **Working.** Node Exporter and cAdvisor scraped by Prometheus; community Grafana dashboards 1860 and 14282, imported by hand |
| Elasticsearch, Kibana, Jaeger | Run in the stack, but receive no data from the service yet |
| Order Service (Node.js/Express) | **Working.** CRUD endpoints, own database, gets price and stock from the Product Service. Creating an order reduces the product stock (409 if not enough). Prometheus metrics. Runs in a container with its own Dockerfile and Compose file |
| Payment Service (Node.js/Express) | **Started.** Simulated payments kept in memory (no real money). Called by the Order Service when an order is created |
| API Gateway | Planned |
| Kubernetes manifests, Helm chart | Planned (Week 3) |
| Tests, CI/CD workflows | Planned (Week 6) |

## Architecture

Glowing boxes with moving lines work today. Dashed boxes and lines are planned.

![ObservableShop architecture](docs/architecture.svg)

Note: Elasticsearch, Kibana and Jaeger already run in the local stack. Their connection to the services is what is still planned.

## Product Service

| Method and path | Action |
|-----------------|--------|
| `GET /api/products` | list, with pagination |
| `GET /api/products/:id` | one product |
| `POST /api/products` | create (validated) |
| `PUT /api/products/:id` | update (validated) |
| `DELETE /api/products/:id` | delete |
| `POST /api/products/:id/reduce-stock` | reduce stock, 409 if not enough |
| `POST /api/products/:id/restore-stock` | give stock back |
| `GET /health`, `/ready` | liveness and readiness |
| `GET /metrics` | Prometheus metrics |
| `GET /api-docs` | Swagger UI |

Built in: JSON logs (Winston), request counter and duration histograms (prom-client), graceful shutdown, helmet and CORS.

## Order Service

| Method and path | Action |
|-----------------|--------|
| `GET /api/orders` | list orders |
| `GET /api/orders/:id` | one order |
| `POST /api/orders` | create: checks the product, reduces its stock and asks for payment (CONFIRMED or CANCELLED) |
| `PUT /api/orders/:id` | change the status; cancelling gives the stock back |
| `DELETE /api/orders/:id` | delete; a pending or confirmed order gives the stock back first |
| `GET /health` | liveness |
| `GET /metrics` | Prometheus metrics |

## Run it locally

Prerequisites: Docker Desktop or OrbStack (the setup uses `host.docker.internal`, which plain Linux Docker does not provide by default), and Node.js 18 or newer.

```bash
# 1. Start the supporting stack (PostgreSQL is on host port 5433)
docker compose -f docker-compose.stack.yml -f docker-compose.node.yml -f docker-compose.cadvisor.yml up -d

# 2. Create the products table
docker exec -i observable-shop-db psql -U postgres -d product_db < database/migrations/001-initial-products-table.sql

# 3. Configure and start the Product Service
cd microservices/product-service
cp .env.example .env        # then set DATABASE_PORT=5433
npm install
npm start

# 4. Try it
curl http://localhost:3001/health
open http://localhost:3001/api-docs
```

| Tool | URL |
|------|-----|
| Grafana | http://localhost:3000 |
| Prometheus | http://localhost:9090 |
| pgAdmin | http://localhost:5050 |
| Kibana | http://localhost:5601 |
| Jaeger | http://localhost:16686 |
| cAdvisor | http://localhost:8081 |

Settings live in `.env` (never committed). `.env.example` is the template.

## Order Service in Docker

Start the Product Service first (see above) and the Payment Service (`cd microservices/payment-service && npm install && npm start`), then:

```bash
# 1. Create the order database (first time only)
docker exec observable-shop-db psql -U postgres -c "CREATE DATABASE order_db;"
docker exec -i observable-shop-db psql -U postgres -d order_db < database/migrations/002-initial-orders-table.sql

# 2. Put DB_PASSWORD=<your Postgres password> into a .env file in the project root

# 3. Build the image and start
docker build -t order-service:1.0 ./microservices/order-service
docker compose -f docker-compose.stack.yml -f docker-compose.order.yml up -d

curl http://localhost:3002/health
```

Metrics are at `http://localhost:3002/metrics` (`http_requests_total`, `orders_created_total`). The counters start at zero when the service restarts.

Known limits: the stock endpoints have no authentication, returning stock on errors was tested only with stand-in functions, the rollback when saving an order fails is not tested, and if the Payment Service cannot be reached the order stays PENDING without a retry. There are no automated tests or CI yet.

## Repository layout

    microservices/product-service   working service
    microservices/order-service     working service
    microservices/payment-service   started, simulated payments
    observability/prometheus        Prometheus settings
    database/migrations/            products and orders tables
    docker-compose.stack.yml        the local stack
    docker-compose.order.yml        Order Service container
    docker-compose.node.yml         Node Exporter
    docker-compose.cadvisor.yml     cAdvisor
    status-dashboard.sh             shows which containers are up

## Security

This project runs locally for development. It is **not ready to be exposed to the internet**.

**In place today**
- Input validation on requests (express-validator in the Product Service, checks in the Order Service)
- Parameterized SQL queries
- Security headers with helmet (Product Service only)
- Both Docker images run as a non-root user
- `.env` files are not committed

**Missing today**
- No login or authorization on any endpoint, including the stock endpoints
- No HTTPS
- CORS in the Product Service accepts any origin
- The local stack uses default development passwords (PostgreSQL, pgAdmin, Grafana)

**Planned for the AWS deployment (not built yet)**
- HTTPS on the load balancer
- Authentication for endpoints that change data
- Databases in private subnets, limited by security groups
- Passwords in AWS Secrets Manager
- IAM roles with only the permissions each service needs

## Roadmap

### Phase 1: Foundation (Week 1) done
- [x] Project structure, Git and GitHub over SSH
- [x] Product Service with 5 CRUD endpoints and PostgreSQL
- [x] Logging, error handling, health and metrics endpoints
- [x] Docker image, built and tested
- [x] Local observability stack in Docker Compose

### Phase 2: Service communication (Week 2)
- [x] Order Service
- [ ] Payment Service
- [ ] REST calls between services, with error handling and retries
- [ ] RabbitMQ for asynchronous messages
- [ ] Full flow: Product, Order, Payment

### Phase 3: Kubernetes (Week 3)
- [ ] Namespaces, ConfigMaps, Deployments, Services, Ingress
- [ ] Deploy to Minikube

### Phase 4: Metrics (Week 4)
- [ ] Connect Prometheus to every service (Product and Order Service done)
- [ ] Grafana dashboards and alert rules

### Phase 5: Logs and traces (Week 5)
- [ ] Ship logs to Elasticsearch, Kibana dashboards
- [ ] Jaeger tracing across services

### Phase 6: CI/CD (Week 6)
- [ ] GitHub Actions: build, test, deploy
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
| Metrics | Prometheus, Grafana | in use, both services, machine and containers scraped |
| Logs | Elasticsearch, Kibana | stack running, shipping planned |
| Tracing | Jaeger | stack running, instrumentation planned |
| Messaging | RabbitMQ | planned |
| Orchestration | Kubernetes, Helm | planned |
| CI/CD | GitHub Actions | planned |
| Infrastructure as Code | Terraform | planned |
| Cloud | AWS (EKS) | planned |

## License

MIT, see the [LICENSE](LICENSE) file.

Last updated: 26 December 2026
