# Orchestrator Service

Handles the PlaceOrder workflow using RabbitMQ topic exchanges.

Bindings:
- Consumes events: `order.created`, `payment.succeeded`, `shipment.created`
- Publishes commands: `payments.charge`, `shipping.create`
- Publishes updates: `order.status.updated`

Env:
- `RABBITMQ_URL`, `EVENTS_EXCHANGE`, `COMMANDS_EXCHANGE`


