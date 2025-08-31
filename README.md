# SOA Mini Project

This is a small microservices demo project.

## Services

- **Orchestrator** (4010): starts async PlaceOrder workflow
- **Order** (4001): stores orders, sync/async APIs
- **Payments** (4002): mocks charging payments
- **Shipping** (4003): mocks creating shipments
- **Book Catalog** (8085): Spring Boot + SOAP
- **RabbitMQ** (5672, UI 15672) and **MongoDB** (27017)

All APIs (except health/docs) need a **Bearer JWT**.

---

## Quick Start (Docker Compose)

```powershell
docker compose build - Builds the Docker images for all the services
docker compose up -d - Starts all the services as containers in the background
docker compose ps - Shows a list of running containers from this Compose project.
docker compose logs -f orchestrator-service - Shows real-time logs of the orchestrator-service container.
docker compose down -v - Stops and removes all containers started by this Compose project.

JWT Auth

Default secret: dev_secret_change_me
Default issuer: mini-project-issuer
Default audience: mini-project-audience

Generate a token:

get-token.bat
get-token.bat alice 2h

Call APIs Using ThunderClient(VS CODE Extenxion)

$token = get-token.bat
$headers = @{ Authorization = "Bearer $token"; 'Content-Type' = 'application/json' }
$body = @{
  items = @(@{productId='p1'; name='Product 1'; quantity=1; price=25})
  amount = 25
  currency = 'USD'
  paymentMethod = 'card_visa'
  address = @{line1='123 Main'; city='NYC'; postalCode='10001'; country='US'}
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://localhost:4010/workflow/place-order" -Headers $headers -Body $body


Poll order:

Invoke-RestMethod -Method Get -Uri "http://localhost:4001/orders/ORDER_ID" -Headers @{ Authorization = "Bearer $token" }


Payments:

Invoke-RestMethod -Method Post -Uri "http://localhost:4002/payments/charge" -Headers $headers -Body '{"orderId":"ORDER_ID","amount":25,"currency":"USD","method":"card_visa"}'


Shipping:

Invoke-RestMethod -Method Post -Uri "http://localhost:4003/shipping/ship" -Headers $headers -Body '{"orderId":"ORDER_ID","address":{"line1":"123 Main","city":"NYC","postalCode":"10001","country":"US"}}'


| Service           | Port | Routes                                           |
| ----------------- | ---- | ------------------------------------------------ |
| Orchestrator      | 4010 | `/workflow/place-order`, `/docs`, `/health`      |
| Order             | 4001 | `/orders` (sync/async), `/orders/:id`, `/health` |
| Payments          | 4002 | `/payments/charge`, `/health`                    |
| Shipping          | 4003 | `/shipping/ship`, `/health`                      |
| Book Catalog SOAP | 8085 | `/services`                                      |


Troubleshooting

401 Unauthorized: check JWT secret/issuer/audience
Async delays: allow few seconds for RabbitMQ steps
RabbitMQ UI: http://localhost:15672
```
