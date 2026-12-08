# Phase 4 Dual-Server Parity Report

Generated: 2026-12-08T05:22:46.456Z
Old Server: Fastify (`apps/Server`, port `18080`, DB `jakhar_parity_old`)
New Server: Express (`migrated`, port `28080`, DB `jakhar_parity_new`)

## Summary
- **Total Endpoints & WS Flows Tested:** 271
- **Matches:** 269
- **Mismatches:** 2
- **Swagger Untested Operations:** 23 / 176

## Mismatches (Exact Diffs)

### POST /data/public/queries (`POST /data/public/queries` — Swagger)
- Old status: `404` | New status: `200`
```json
[
  {
    "path": "$status",
    "oldVal": 404,
    "newVal": 200
  },
  {
    "path": "$body.createdAt",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body.email",
    "oldVal": "<MISSING>",
    "newVal": "probe@example.com"
  },
  {
    "path": "$body.error",
    "oldVal": "Not Found",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.id",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE_ID:string>"
  },
  {
    "path": "$body.message",
    "oldVal": "Route POST:/data/public/queries not found",
    "newVal": "Parity query check"
  },
  {
    "path": "$body.name",
    "oldVal": "<MISSING>",
    "newVal": "Parity Probe"
  },
  {
    "path": "$body.phone",
    "oldVal": "<MISSING>",
    "newVal": "9876543210"
  },
  {
    "path": "$body.status",
    "oldVal": "<MISSING>",
    "newVal": "open"
  },
  {
    "path": "$body.statusCode",
    "oldVal": 404,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.subject",
    "oldVal": "<MISSING>",
    "newVal": "Parity Query"
  },
  {
    "path": "$body.updatedAt",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE:string>"
  }
]
```

### Socket.IO /station-screen connect frame (`WS /socket.io/?EIO=4&transport=websocket (/station-screen)` — WebSocket/Socket.IO)
- Old status: `ERROR` | New status: `OK`
```json
[
  {
    "path": "$ws_socketio.connectedFrame",
    "oldVal": null,
    "newVal": "42/station-screen,[\"connected\",{\"status\":\"ok\",\"stationId\":\"all\"}]"
  },
  {
    "path": "$ws_socketio.error",
    "oldVal": "Invalid WebSocket frame: RSV1 must be clear",
    "newVal": null
  }
]
```

## Untested Swagger Operations

- `POST /evdriver/webpayment/initiate`
- `POST /data/ocpprouter/subscription`
- `DELETE /data/ocpprouter/subscription`
- `POST /data/ocpprouter/websocket`
- `DELETE /data/ocpprouter/websocket`
- `PUT /data/ocpprouter/websocketMapping`
- `DELETE /data/ocpprouter/websocketMapping`
- `DELETE /data/ocpprouter/connection`
- `PUT /data/ocpprouter/systemConfig`
- `POST /data/certificates/certificateChain`
- `PUT /data/certificates/rootCertificate`
- `POST /data/certificates/uploadExistingCertificate`
- `POST /data/certificates/regenerateExistingCertificate`
- `PUT /data/certificates/systemConfig`
- `POST /data/configuration/password`
- `DELETE /data/configuration/serverNetworkProfile`
- `PUT /data/configuration/systemConfig`
- `PUT /data/evdriver/systemConfig`
- `PUT /data/monitoring/variableAttribute`
- `DELETE /data/monitoring/variableAttribute`
- `PUT /data/monitoring/systemConfig`
- `PUT /data/transactions/systemConfig`
- `PUT /data/admin/website/queries/:id/resolve`
