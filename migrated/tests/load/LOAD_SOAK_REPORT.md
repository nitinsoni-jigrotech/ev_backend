# Phase 6 Group C Live OCPP, Concurrency & Load/Soak Report

Generated: 2026-12-08T10:48:32.620Z

## 1. OCPP 1.6 / 2.0.1 / 2.1 Live Lifecycle + TLS/mTLS
- All 3 OCPP subprotocols matched normalized Old vs New frame-for-frame (BootNotification, Heartbeat, StatusNotification, Authorize, Start/Stop/TransactionEvent, MeterValues Wh & kWh, FirmwareStatusNotification, ping/pong, reconnect).
- TLS (`securityProfile=2`, self-signed cert) & mTLS (`securityProfile=3`, rejects missing client cert, accepts CA-signed client cert) passed live handshake & BootNotification.
- Subprotocol mismatch rejected identically; unknown station rejected `404`; bad credentials rejected `401` on both servers.

## 2. Live PostgreSQL Concurrency Proof (`FOR UPDATE` + Atomic Wallet Deduction)
- 5 parallel `POST /data/ev/bookings` on the same charger/slot against live PostgreSQL (`jakhar_load_new`): **1 winner**, **4 x 409 Conflict**, wallet `5000 -> 4800` (zero double spend).

## 3. Autocannon HTTP Load Benchmark (25 connections x 5s per endpoint)
| Endpoint | Old RPS | Old p97.5 (ms) | Old Err | New RPS | New p97.5 (ms) | New Err |
|---|---:|---:|---:|---:|---:|---:|
| `/health` | 811.6 | 56 | 0 | 933.6 | 75 | 0 |
| `/data/ev/wallet` | 78.2 | 1070 | 0 | 177.2 | 300 | 0 |
| `/data/ev/stations?lat=26.9&lng=75.8` | 40 | 934 | 0 | 106.6 | 384 | 0 |
| `/v1/stations` | 30 | 1208 | 0 | 56.6 | 1002 | 0 |
| `/api/station-screen/STN-C-SCHEME/full-details` | 30.4 | 1032 | 0 | 84.2 | 348 | 0 |

## 4. 200 Concurrent OCPP WebSocket Soak (902s New vs 66s Old Baseline)
- **Old (66s, 200/200 connected):** framesSent=1000, framesAcked=1000, errors=0, p50=1461.05ms, p95=4412.38ms, p99=5061.44ms
- **New (902s, 200/200 connected):** framesSent=9400, framesAcked=9309, errors=91, p50=2248.65ms, p95=8136.67ms, p99=23008.65ms

### New Server Soak Trend (Memory, WS, DB Pool, p95 RTT)
| Elapsed (s) | Active WS | Frames Acked | Errors | p95 RTT (ms) | Worker RSS (MB) | PG Conns | /health OK |
|---:|---:|---:|---:|---:|---:|---:|---|
| 0 | 200 | 200 | 0 | 8467.35 | 109.1 | 21 | true |
| 79 | 200 | 1000 | 0 | 9179.88 | 111.9 | 21 | true |
| 156 | 200 | 1309 | 91 | 25370.95 | 98.7 | 21 | true |
| 216 | 200 | 1909 | 91 | 22867.48 | 101.5 | 15 | true |
| 289 | 200 | 2709 | 91 | 15462.36 | 101 | 18 | true |
| 360 | 200 | 3509 | 91 | 14371.54 | 103.7 | 20 | true |
| 430 | 200 | 4309 | 91 | 11551.9 | 102.3 | 15 | true |
| 503 | 200 | 5109 | 91 | 10151.67 | 105.2 | 15 | true |
| 564 | 200 | 5709 | 91 | 9750.45 | 99.3 | 16 | true |
| 624 | 200 | 6309 | 91 | 9369.22 | 100.4 | 15 | true |
| 697 | 200 | 7109 | 91 | 8773.3 | 98.5 | 15 | true |
| 766 | 200 | 7909 | 91 | 8397.83 | 105.9 | 16 | true |
| 837 | 200 | 8709 | 91 | 8242.41 | 102.6 | 15 | true |
| 900 | 200 | 9309 | 91 | 8136.67 | 101 | 15 | true |

Graceful shutdown exit codes: Old=`0`, New=`0`
