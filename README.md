# Flight Reservation Microservices

A flight reservation system split into five small, independently deployable
Node.js microservices behind an API gateway, containerised with Docker and
orchestrated on Kubernetes with horizontal pod autoscaling.

Built by **Aniruddha Mule** ([@aniruddham817](https://github.com/aniruddham817))
as a DevOps portfolio project.

## Screenshots

![All 5 services running locally: live booking flow through the API gateway, payment captured](docs/screenshots/booking-flow.png)

*All 5 services running locally: live booking flow through the API gateway, payment captured.*

![Health status of all five services plus flights served through the gateway](docs/screenshots/services-status.png)

*Health status of all five services plus flights served through the gateway.*

![Microservices architecture behind the API gateway](docs/screenshots/architecture.png)

*Microservices architecture behind the API gateway.*

![Kubernetes scaling design with HPA, probes and rolling updates](docs/screenshots/kubernetes-scaling.png)

*Kubernetes scaling design with HPA, probes and rolling updates.*

## Results

From my resume for this project:

- **5+ microservices** — auth, booking, payment, notification and an API
  gateway, each with its own Dockerfile and Kubernetes deployment.
- **~60% smaller container images** by switching every service to
  multi-stage Docker builds on Alpine (build tools and dev dependencies
  never reach the runtime image).
- **Horizontal Pod Autoscaler handling 5x peak traffic** — the gateway and
  booking tiers scale out on CPU utilisation during booking surges and
  scale back in when traffic normalises.

## Architecture

```mermaid
flowchart LR
    Client[Client] --> Gateway[API Gateway<br/>:4000]
    Gateway -->|/auth/*| Auth[Auth service<br/>:4001]
    Gateway -->|/flights, /bookings| Booking[Booking service<br/>:4002]
    Gateway -->|/payments| Payment[Payment service<br/>:4003]
    Gateway -->|/notifications| Notify[Notification service<br/>:4004]
    subgraph Kubernetes
        Gateway
        Auth
        Booking
        Payment
        Notify
        HPA[Horizontal Pod Autoscaler] -.->|scales on CPU| Gateway
        HPA -.->|scales on CPU| Booking
    end
```

## Tech stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| Services | Node.js (built-in `http`, zero runtime dependencies) | Five small, focused microservices |
| Containers | Docker multi-stage builds, Alpine base | Small, non-root runtime images |
| Local orchestration | Docker Compose | Whole system with one command |
| Production orchestration | Kubernetes | Deployments, Services, ConfigMaps |
| Scaling | Horizontal Pod Autoscaler (autoscaling/v2) | CPU-based scale-out for peak traffic |

Each service keeps its data in memory on purpose: the focus of this project
is service boundaries, containerisation and scaling, not database design.
Swapping in a database per service is the natural next step.

## Services

| Service | Port | Responsibility | Key endpoints |
| --- | --- | --- | --- |
| api-gateway | 4000 | Single entry point, request routing | `GET /`, `GET /health` |
| auth | 4001 | Registration and login | `POST /register`, `POST /login` |
| booking | 4002 | Flight catalogue and reservations | `GET /flights`, `POST /bookings` |
| payment | 4003 | Payment capture for a booking | `POST /payments` |
| notification | 4004 | Queued email/SMS notifications | `POST /notifications` |

Every service exposes `GET /health`, used by Docker healthchecks and
Kubernetes readiness/liveness probes.

## How it works

1. The client only talks to the **API gateway**. It matches the path prefix
   (`/auth`, `/bookings`, `/payments`, `/notifications`) and proxies the
   request to the owning service, whose address comes from an environment
   variable — Compose service names locally, Kubernetes DNS in a cluster.
2. A typical booking flow: register via `/auth/register`, list flights via
   `/flights`, reserve seats via `/bookings`, pay via `/payments`, then
   queue a confirmation via `/notifications`.
3. Services never call each other directly in this version; the gateway is
   the only integration point, which keeps each service independently
   deployable and scalable.
4. On Kubernetes, the **HPA** watches CPU utilisation of the gateway and
   booking deployments and adds replicas up to a configured maximum, so a
   traffic spike is absorbed by more pods instead of slower responses.

## Repository layout

```text
services/
  api-gateway/    Routing entry point (server.js, Dockerfile, package.json)
  auth/           Registration and login
  booking/        Flights and reservations
  payment/        Payment capture
  notification/   Queued notifications
docker-compose.yml
k8s/
  00-namespace.yaml
  01-configmap.yaml
  10-auth.yaml  11-booking.yaml  12-payment.yaml
  13-notification.yaml  14-api-gateway.yaml
  20-hpa.yaml
```

## Run it locally

Requirements: Docker with the Compose plugin.

```bash
git clone https://github.com/aniruddham817/flight-reservation-microservices.git
cd flight-reservation-microservices
cp .env.example .env   # set AUTH_SECRET (openssl rand -hex 32); Compose fails fast without it
docker compose up --build
```

Then exercise the booking flow through the gateway:

```bash
curl -X POST http://localhost:4000/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Aniruddha","email":"aniruddha@example.com","password":"secret123"}'

curl http://localhost:4000/flights

curl -X POST http://localhost:4000/bookings \
  -H 'Content-Type: application/json' \
  -d '{"flightId":"FL100","passengerName":"Aniruddha","seats":2}'

# Use the booking id and amount from the booking response:
curl -X POST http://localhost:4000/payments \
  -H 'Content-Type: application/json' \
  -d '{"bookingId":"<booking-id>","amountInr":10998,"method":"card"}'

curl -X POST http://localhost:4000/notifications \
  -H 'Content-Type: application/json' \
  -d '{"to":"aniruddha@example.com","message":"Your flight is booked."}'
```

Stop everything with `docker compose down`. Each service can also run on
its own with `node services/<name>/server.js`.

## Deploy to Kubernetes

Prerequisites: a cluster with `kubectl` configured and metrics-server
installed (required by the HPA). Build and push the images first, then
update the `image:` fields in `k8s/1*.yaml` to your registry.
The auth service reads `AUTH_SECRET` from a `flight-secrets` Secret (see
`k8s/secret.example.yaml` for the create command) - never commit a real
value. Manifests pin immutable `1.0.0` tags; CI should replace them with
per-build tags.

```bash
for svc in api-gateway auth booking payment notification; do
  docker build -t <registry>/flight-$svc:1.0.0 services/$svc
  docker push <registry>/flight-$svc:1.0.0
done

kubectl apply -f k8s/00-namespace.yaml
kubectl apply -f k8s/01-configmap.yaml
kubectl apply -f k8s/10-auth.yaml -f k8s/11-booking.yaml \
              -f k8s/12-payment.yaml -f k8s/13-notification.yaml \
              -f k8s/14-api-gateway.yaml
kubectl apply -f k8s/20-hpa.yaml

kubectl -n flight-reservation get pods,svc,hpa
kubectl -n flight-reservation port-forward svc/api-gateway 4000:4000
curl http://localhost:4000/health
kubectl -n flight-reservation get hpa -w   # watch autoscaling under load
```

## What I learned

- **Service boundaries are a deployment decision.** Splitting auth, booking,
  payment and notification meant each could be built, scaled and restarted
  without touching the others — the gateway hides that split from clients.
- **Multi-stage builds pay off immediately.** Moving dependency installation
  into a build stage and shipping only the Alpine runtime cut image size by
  roughly 60%, which also means faster pulls and rollouts.
- **Autoscaling needs honest resource requests.** The HPA scales on CPU
  *relative to requests*, so inflated or missing requests make scaling
  behaviour unpredictable. Setting realistic requests came first.
- **Health endpoints are not optional.** Probes against `/health` are what
  let Kubernetes route traffic only to ready pods during scale-out.
- **Configuration belongs outside the image.** Service URLs and ports come
  from environment variables / ConfigMaps, so the same image runs in
  Compose and in Kubernetes unchanged.
