# FlashSeat Pro

[**Live demo**](https://flashseat-pro-viveeeeek13.onrender.com) · [Browser-only preview](https://viveeeeek13.github.io/FlashSeat-Pro/) · [Integration tests](test.ts)

A concert ticketing app with 112 seats, timed reservations, a waiting room, test checkout and account-specific QR tickets.

### Try the live app

Choose **Sign in → Create an account**. Use a fictional email such as a unique name at example.org and a new demo-only password. Reserve a seat, try test checkout, and reopen My tickets after signing back in. Open a private window to see seat holds update live. The free server can take about a minute to wake up.

## Run with Docker Desktop

From this folder, run the following commands. The first command creates a random local database password only on first use. Keep .env with the database volume and outside version control.

```sh
test -f .env || echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" > .env
docker compose up -d --build
```

Open http://127.0.0.1:4174 and choose **Sign in → Create an account**. Use a unique demo password of 10–128 characters. No email verification or password recovery is configured. This version starts with fresh data. The SQLite version remains independent.

Use `docker compose logs -f app` for logs. Run `docker compose down` to stop. PostgreSQL data persists in a named volume. Redis sessions and queue entries can disappear on container replacement. Sign in again to retrieve tickets.

## Demonstrate the booking flow

1. Open a second private window. Both windows can browse the same map.
2. Select and reserve seats in the signed-in window. Look for purple holds in the other window.
3. Simulate a decline. The hold remains active. Release it or let it expire.
4. Reserve again and choose Pay in test mode. Sign out and back in to see the QR in My tickets.
5. To demonstrate the queue, run `CAPACITY=1 docker compose up -d` and sign in with separate accounts. Close the first window and allow approximately 35–47 seconds for admission. Restore defaults with `docker compose up -d`.

## Architecture

- The TypeScript HTTP server serves the UI and JSON endpoints. Passwords use scrypt with a per-user random UUID salt. An HttpOnly, SameSite=Strict cookie references a 24-hour Redis session. Logout invalidates that token.
- Redis sorted sets track admission order and heartbeat times. Only new holds require admission. Holders can still finish checkout after an idle period.
- PostgreSQL owns seat inventory. The hold transaction locks the buyer and then seat rows in stable order. Conditional updates and rollback enforce all-or-nothing selection. Payment checks owner and expiration, with account-scoped retry keys. Expired rows are reclaimed on demand or swept every second.
- After commit Redis Pub/Sub signals app instances. Each sends a WebSocket refresh event to connected browsers. Browsers fetch their own authenticated snapshot. A 12-second heartbeat recovers missed events and renews queue presence.

## Test

Run `sh verify.sh` with Docker running and port 4195 free. It creates a separate Compose project with four-second holds, type-checks the app, runs integration tests and removes that project's containers and volumes. The main demo stays intact.

The local test sent 50 concurrent authenticated hold requests for one seat. One succeeded and 49 conflicted. It also checked WebSocket notification, partial rollback, waitlisting, rejected credentials, logout, ticket isolation, decline and retry, expiration and release. This is a correctness test, not a throughput benchmark.

## Scope

The hosted demo uses HTTPS, secure session cookies, WebSockets, Neon PostgreSQL and Render Key Value. The local service binds to loopback. Payments are simulated and tickets have no monetary value. Statistics include seeded sales. This demo has no email verification, password recovery or gate validation. Avoid entering personal information.

## Interactive preview

GitHub Pages serves a browser-only sandbox from docs. Choose seats, reserve, simulate a payment decline or approval, and view the QR ticket. Reload to reset. No personal data is collected by the preview. Accounts, shared inventory, Redis and WebSockets require the full Docker stack. Run npm ci and npm run preview to regenerate the preview after UI changes.

## Hosting configuration

The app container accepts PORT, DATABASE_URL, REDIS_URL and PUBLIC_ORIGIN. Use a dedicated PostgreSQL database and Redis instance. Set PUBLIC_ORIGIN to the exact HTTPS origin at the reverse proxy to enable Secure cookies and validate WebSocket upgrades. Forward /live with WebSocket support. Keep credentials in the host's secret store.

### Free demo deployment

The Render blueprint uses a free Docker web service and private Redis-compatible Key Value instance in Singapore. Supply DATABASE_URL as a secret in the Render dashboard using a dedicated Neon Free PostgreSQL project with TLS enabled. Never commit the URL. The app initializes its schema on startup. Render supplies the external origin. Health checks skip SQL and the expiration worker pauses without WebSocket clients so idle compute can sleep. Reservation checks still enforce expiry on access. Free services may cold-start or pause when quotas are reached.
