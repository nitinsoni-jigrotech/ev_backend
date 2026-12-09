# Dual-Server Full-Inventory Parity Report

Generated: 2026-12-09T08:33:28.722Z
Old Server: Fastify (`apps/Server`, port `18080`, DB `jakhar_parity_old`)
New Server: Express (`migrated`, port `28080`, DB `jakhar_parity_new`)

## Summary
- **Total Endpoints & WS Flows Tested:** 693
- **Matches:** 561
- **Mismatches:** 132
- **Old Fastify Core Inventory Coverage:** 666 / 1117 (451 remaining mutating/specialty operations untested here)
- **OpenAPI Spec Operations Covered (of 1317):** 669 (648 untested)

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

### Group10 Newly Migrated POST /data/admin/crm/onboarding/submit (400 validation) (`POST /data/admin/crm/onboarding/submit` — Group10/Inventory)
- Old status: `400` | New status: `400`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Bad Request",
    "newVal": "stationInfo is required"
  },
  {
    "path": "$body.success",
    "oldVal": "<MISSING>",
    "newVal": false
  }
]
```

### Group10 GET /api/crm-requests/:id (`GET /api/crm-requests/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/charger-requests/:id (`GET /api/crm/charger-requests/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger addition request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/chargers/requests/:id (`GET /api/crm/chargers/requests/CP180` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger addition request with ID \"CP180\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/chargers/requests/:id/feedback (`GET /api/crm/chargers/requests/CP180/feedback` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger addition request with ID \"CP180\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/chargers/requests/:id/rejection-reason (`GET /api/crm/chargers/requests/CP180/rejection-reason` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger addition request with ID \"CP180\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/onboarding/:id (`GET /api/crm/onboarding/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/onboarding/:id/charger (`GET /api/crm/onboarding/PARITY_ID_1/charger` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/onboarding/:id/feedback (`GET /api/crm/onboarding/PARITY_ID_1/feedback` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/onboarding/:id/owner (`GET /api/crm/onboarding/PARITY_ID_1/owner` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Station owner or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/onboarding/:id/rejection-feedback (`GET /api/crm/onboarding/PARITY_ID_1/rejection-feedback` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/onboarding/:id/rejection-reason (`GET /api/crm/onboarding/PARITY_ID_1/rejection-reason` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/onboarding/:id/station (`GET /api/crm/onboarding/PARITY_ID_1/station` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Station or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/onboarding/charger/:id (`GET /api/crm/onboarding/charger/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/onboarding/owner/:id (`GET /api/crm/onboarding/owner/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Station owner or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/onboarding/station/:id (`GET /api/crm/onboarding/station/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Station or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/requests/:id (`GET /api/crm/requests/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/requests/:id/feedback (`GET /api/crm/requests/PARITY_ID_1/feedback` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/station-owners (`GET /api/crm/station-owners` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/crm/station-owners/:id (`GET /api/crm/station-owners/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Station owner or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /api/settlements/bank (`GET /api/settlements/bank` — Group10/InventoryGET)
- Old status: `403` | New status: `403`
```json
[
  {
    "path": "$body.error",
    "oldVal": "<MISSING>",
    "newVal": "Forbidden"
  },
  {
    "path": "$body.statusCode",
    "oldVal": "<MISSING>",
    "newVal": 403
  }
]
```

### Group10 GET /api/settlements/my (`GET /api/settlements/my` — Group10/InventoryGET)
- Old status: `403` | New status: `403`
```json
[
  {
    "path": "$body.error",
    "oldVal": "<MISSING>",
    "newVal": "Forbidden"
  },
  {
    "path": "$body.statusCode",
    "oldVal": "<MISSING>",
    "newVal": 403
  }
]
```

### Group10 GET /api/station-owner/reports/generate (`GET /api/station-owner/reports/generate` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.generatedAt",
    "oldVal": "2026-12-09T08:33:19.382Z",
    "newVal": "2026-12-09T08:33:19.381Z"
  }
]
```

### Group10 GET /api/station-owner/settlements/:id (`GET /api/station-owner/settlements/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "<MISSING>",
    "newVal": "Not Found"
  },
  {
    "path": "$body.statusCode",
    "oldVal": "<MISSING>",
    "newVal": 404
  }
]
```

### Group10 GET /api/technician/faults/:id (`GET /api/technician/faults/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "<MISSING>",
    "newVal": "Not Found"
  },
  {
    "path": "$body.statusCode",
    "oldVal": "<MISSING>",
    "newVal": 404
  }
]
```

### Group10 GET /api/technician/history/:id (`GET /api/technician/history/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "<MISSING>",
    "newVal": "Not Found"
  },
  {
    "path": "$body.statusCode",
    "oldVal": "<MISSING>",
    "newVal": 404
  }
]
```

### Group10 GET /data/admin/account-delete-requests (`GET /data/admin/account-delete-requests` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data",
    "oldVal": {
      "limit": 20,
      "page": 1,
      "requests": [
        {
          "createdAt": "<VOLATILE:string>",
          "email": "nitin.soni@jigrotech.com",
          "id": "<VOLATILE_ID:string>",
          "ipAddress": "::1",
          "phone": null,
          "reason": null,
          "requestId": "<VOLATILE:string>",
          "status": "Pending",
          "updatedAt": "<VOLATILE:string>",
          "userId": "67912320-5850-4298-9e0a-68a290e54901"
        },
        {
          "createdAt": "<VOLATILE:string>",
          "email": "humor7x@gmail.com",
          "id": "<VOLATILE_ID:string>",
          "ipAddress": "::1",
          "phone": "7878026183",
          "reason": "Account closing test",
          "requestId": "<VOLATILE:string>",
          "status": "Pending",
          "updatedAt": "<VOLATILE:string>",
          "userId": "7df1962d-5922-4f7a-bc31-77e3f68ca1ab"
        },
        {
          "createdAt": "<VOLATILE:string>",
          "email": "nitin.soni@jigrotech.com",
          "id": "<VOLATILE_ID:string>",
          "ipAddress": "::1",
          "phone": null,
          "reason": null,
          "requestId": "<VOLATILE:string>",
          "status": "Pending",
          "updatedAt": "<VOLATILE:string>",
          "userId": "67912320-5850-4298-9e0a-68a290e54901"
        },
        {
          "createdAt": "<VOLATILE:string>",
          "email": "nitin.soni@jigrotech.com",
          "id": "<VOLATILE_ID:string>",
          "ipAddress": "::1",
          "phone": null,
          "reason": null,
          "requestId": "<VOLATILE:string>",
          "status": "Pending",
          "updatedAt": "<VOLATILE:string>",
          "userId": "67912320-5850-4298-9e0a-68a290e54901"
        },
        {
          "createdAt": "<VOLATILE:string>",
          "email": "nitin.soni@jigrotech.com",
          "id": "<VOLATILE_ID:string>",
          "ipAddress": "::1",
          "phone": null,
          "reason": null,
          "requestId": "<VOLATILE:string>",
          "status": "Pending",
          "updatedAt": "<VOLATILE:string>",
          "userId": "67912320-5850-4298-9e0a-68a290e54901"
        }
      ],
      "total": 5,
      "totalPages": 1
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.limit",
    "oldVal": "<MISSING>",
    "newVal": 20
  },
  {
    "path": "$body.message",
    "oldVal": "Account delete requests retrieved successfully",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.page",
    "oldVal": "<MISSING>",
    "newVal": 1
  },
  {
    "path": "$body.requests",
    "oldVal": "<MISSING>",
    "newVal": [
      {
        "createdAt": "<VOLATILE:string>",
        "email": "nitin.soni@jigrotech.com",
        "id": "<VOLATILE_ID:string>",
        "ipAddress": "::1",
        "phone": null,
        "reason": null,
        "requestId": "<VOLATILE:string>",
        "status": "Pending",
        "updatedAt": "<VOLATILE:string>",
        "userId": "67912320-5850-4298-9e0a-68a290e54901"
      },
      {
        "createdAt": "<VOLATILE:string>",
        "email": "humor7x@gmail.com",
        "id": "<VOLATILE_ID:string>",
        "ipAddress": "::1",
        "phone": "7878026183",
        "reason": "Account closing test",
        "requestId": "<VOLATILE:string>",
        "status": "Pending",
        "updatedAt": "<VOLATILE:string>",
        "userId": "7df1962d-5922-4f7a-bc31-77e3f68ca1ab"
      },
      {
        "createdAt": "<VOLATILE:string>",
        "email": "nitin.soni@jigrotech.com",
        "id": "<VOLATILE_ID:string>",
        "ipAddress": "::1",
        "phone": null,
        "reason": null,
        "requestId": "<VOLATILE:string>",
        "status": "Pending",
        "updatedAt": "<VOLATILE:string>",
        "userId": "67912320-5850-4298-9e0a-68a290e54901"
      },
      {
        "createdAt": "<VOLATILE:string>",
        "email": "nitin.soni@jigrotech.com",
        "id": "<VOLATILE_ID:string>",
        "ipAddress": "::1",
        "phone": null,
        "reason": null,
        "requestId": "<VOLATILE:string>",
        "status": "Pending",
        "updatedAt": "<VOLATILE:string>",
        "userId": "67912320-5850-4298-9e0a-68a290e54901"
      },
      {
        "createdAt": "<VOLATILE:string>",
        "email": "nitin.soni@jigrotech.com",
        "id": "<VOLATILE_ID:string>",
        "ipAddress": "::1",
        "phone": null,
        "reason": null,
        "requestId": "<VOLATILE:string>",
        "status": "Pending",
        "updatedAt": "<VOLATILE:string>",
        "userId": "67912320-5850-4298-9e0a-68a290e54901"
      }
    ]
  },
  {
    "path": "$body.statusCode",
    "oldVal": 200,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.success",
    "oldVal": true,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.timestamp",
    "oldVal": "<VOLATILE:string>",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.total",
    "oldVal": "<MISSING>",
    "newVal": 5
  },
  {
    "path": "$body.totalPages",
    "oldVal": "<MISSING>",
    "newVal": 1
  }
]
```

### Group10 GET /data/admin/authorizations (`GET /data/admin/authorizations` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].cacheExpiryDateTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].customData",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].cacheExpiryDateTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].customData",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[2].cacheExpiryDateTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[2].customData",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[3].cacheExpiryDateTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[3].customData",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[4].cacheExpiryDateTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[4].customData",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[5].cacheExpiryDateTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[5].customData",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[6].cacheExpiryDateTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[6].customData",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[7].cacheExpiryDateTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[7].customData",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[8].cacheExpiryDateTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[8].customData",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[9].cacheExpiryDateTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[9].customData",
    "oldVal": "<MISSING>",
    "newVal": null
  }
]
```

### Group10 GET /data/admin/charger-requests/:id (`GET /data/admin/charger-requests/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger addition request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/admin/crm-requests/:id (`GET /data/admin/crm-requests/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM request not found",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/admin/dashboard/recent-activity (`GET /data/admin/dashboard/recent-activity` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].description",
    "oldVal": "New support ticket #SO-TK-1796805197616 raised",
    "newVal": "New support ticket #SO-TK-1796805197622 raised"
  },
  {
    "path": "$body[1].description",
    "oldVal": "New support ticket #be6fdd9e-f8d9-454d-b320-5df0a17f658e raised",
    "newVal": "New support ticket #6e8ebfd2-9269-4abf-ae95-616ad5ca9a99 raised"
  },
  {
    "path": "$body[2].description",
    "oldVal": "Wallet recharged ?120 by Harshit Saini",
    "newVal": "Wallet recharged ₹120 by Harshit Saini"
  },
  {
    "path": "$body[3].description",
    "oldVal": "Wallet recharged ?150 by Harshit Saini",
    "newVal": "Wallet recharged ₹150 by Harshit Saini"
  },
  {
    "path": "$body[4].description",
    "oldVal": "Wallet recharged ?50 by Harshit Saini",
    "newVal": "Wallet recharged ₹50 by Harshit Saini"
  },
  {
    "path": "$body[6].description",
    "oldVal": "Wallet recharged ?61.79 by Nitin Soni",
    "newVal": "Wallet recharged ₹61.79 by Nitin Soni"
  },
  {
    "path": "$body[7].description",
    "oldVal": "Wallet recharged ?100 by Nitin Soni",
    "newVal": "Wallet recharged ₹100 by Nitin Soni"
  }
]
```

### Group10 GET /data/admin/dashboard/stats (`GET /data/admin/dashboard/stats` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.customerVisits",
    "oldVal": 1,
    "newVal": 29
  },
  {
    "path": "$body.energyDelivered",
    "oldVal": 146.138,
    "newVal": 146.13800000000003
  },
  {
    "path": "$body.energyDispensed",
    "oldVal": 146.138,
    "newVal": 146.13800000000003
  }
]
```

### Group10 GET /data/admin/finance/wallet (`GET /data/admin/finance/wallet` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].description",
    "oldVal": "PayU payout transfer of ₹100 — ref: po_da3fe3b68f54478c8655",
    "newVal": "PayU payout transfer of ₹100 — ref: po_ad326f557f854e4e9016"
  },
  {
    "path": "$body[0].reference",
    "oldVal": "po_da3fe3b68f54478c8655",
    "newVal": "po_ad326f557f854e4e9016"
  },
  {
    "path": "$body[2].reference",
    "oldVal": "wtu3c92cd91c6064ae78291",
    "newVal": "wtu1e75f5b7c0654422a9af"
  },
  {
    "path": "$body[3].reference",
    "oldVal": "wtu0e94110d05bf4bc0b7b0",
    "newVal": "wtuf1d3dcaae5414b3a84af"
  }
]
```

### Group10 GET /data/admin/marketing/notifications/reach (`GET /data/admin/marketing/notifications/reach` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.recipients",
    "oldVal": 6,
    "newVal": 48
  }
]
```

### Group10 GET /data/admin/operational-notifications (`GET /data/admin/operational-notifications` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[1].category",
    "oldVal": "campaign",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].desc",
    "oldVal": "Station Owner (Aditya Jakhar) raised ticket #SO-TK-1796805197616: Owner parity ticket",
    "newVal": "Ticket #SO-TK-1796805197622 (Aditya Jakhar): Owner parity ticket"
  },
  {
    "path": "$body[1].isCampaign",
    "oldVal": true,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].message",
    "oldVal": "Station Owner (Aditya Jakhar) raised ticket #SO-TK-1796805197616: Owner parity ticket",
    "newVal": "Ticket #SO-TK-1796805197622 (Aditya Jakhar): Owner parity ticket"
  },
  {
    "path": "$body[1].route",
    "oldVal": "/notifications",
    "newVal": "/tickets"
  },
  {
    "path": "$body[2].category",
    "oldVal": "<MISSING>",
    "newVal": "campaign"
  },
  {
    "path": "$body[2].desc",
    "oldVal": "Ticket #SO-TK-1796805197616 (Aditya Jakhar): Owner parity ticket",
    "newVal": "Use code PARITYOWN95829 to get discount on your next charge!"
  },
  {
    "path": "$body[2].isCampaign",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body[2].message",
    "oldVal": "Ticket #SO-TK-1796805197616 (Aditya Jakhar): Owner parity ticket",
    "newVal": "Use code PARITYOWN95829 to get discount on your next charge!"
  },
  {
    "path": "$body[2].route",
    "oldVal": "/tickets",
    "newVal": "/notifications"
  },
  {
    "path": "$body[2].title",
    "oldVal": "Station Owner Support Ticket",
    "newVal": "🎉 New Special Offer: PARITYOWN95829"
  },
  {
    "path": "$body[2].type",
    "oldVal": "support_ticket",
    "newVal": "offer"
  },
  {
    "path": "$body[3].desc",
    "oldVal": "Ticket #be6fdd9e-f8d9-454d-b320-5df0a17f658e (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #6e8ebfd2-9269-4abf-ae95-616ad5ca9a99 (Harshit Saini): Charging Issue - Charger not starting"
  },
  {
    "path": "$body[3].message",
    "oldVal": "Ticket #be6fdd9e-f8d9-454d-b320-5df0a17f658e (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #6e8ebfd2-9269-4abf-ae95-616ad5ca9a99 (Harshit Saini): Charging Issue - Charger not starting"
  }
]
```

### Group10 GET /data/admin/refunds (`GET /data/admin/refunds` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[0].email",
    "oldVal": "<MISSING>",
    "newVal": "nitin.soni@jigrotech.com"
  },
  {
    "path": "$body[0].expectedRefundTime",
    "oldVal": "<MISSING>",
    "newVal": "Instant (Wallet)"
  },
  {
    "path": "$body[0].phone",
    "oldVal": "<MISSING>",
    "newVal": "7878026183"
  },
  {
    "path": "$body[0].refundMethod",
    "oldVal": "<MISSING>",
    "newVal": "Wallet"
  },
  {
    "path": "$body[0].stationCode",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body[0].stationName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body[0].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[0].userName",
    "oldVal": "<MISSING>",
    "newVal": "Nitin Soni"
  },
  {
    "path": "$body[1].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[1].email",
    "oldVal": "<MISSING>",
    "newVal": "nitin.soni@jigrotech.com"
  },
  {
    "path": "$body[1].expectedRefundTime",
    "oldVal": "<MISSING>",
    "newVal": "Instant (Wallet)"
  },
  {
    "path": "$body[1].phone",
    "oldVal": "<MISSING>",
    "newVal": "7878026183"
  },
  {
    "path": "$body[1].refundMethod",
    "oldVal": "<MISSING>",
    "newVal": "Wallet"
  },
  {
    "path": "$body[1].stationCode",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body[1].stationName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body[1].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[1].userName",
    "oldVal": "<MISSING>",
    "newVal": "Nitin Soni"
  },
  {
    "path": "$body[2].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[2].email",
    "oldVal": "<MISSING>",
    "newVal": "nitin.soni@jigrotech.com"
  },
  {
    "path": "$body[2].expectedRefundTime",
    "oldVal": "<MISSING>",
    "newVal": "Instant (Wallet)"
  },
  {
    "path": "$body[2].phone",
    "oldVal": "<MISSING>",
    "newVal": "7878026183"
  },
  {
    "path": "$body[2].refundMethod",
    "oldVal": "<MISSING>",
    "newVal": "Wallet"
  },
  {
    "path": "$body[2].stationCode",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body[2].stationName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body[2].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[2].userName",
    "oldVal": "<MISSING>",
    "newVal": "Nitin Soni"
  }
]
```

### Group10 GET /data/admin/settings/activity-logs (`GET /data/admin/settings/activity-logs` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].activity",
    "oldVal": "Profile Updated",
    "newVal": "Profile Updates"
  },
  {
    "path": "$body[0].date",
    "oldVal": "2026-12-09T08:33:10.326Z",
    "newVal": "2026-12-09T08:33:10.285Z"
  },
  {
    "path": "$body[0].details",
    "oldVal": "Account information updated",
    "newVal": "Profile Updated: Account information updated"
  },
  {
    "path": "$body[0].icon",
    "oldVal": "Pencil",
    "newVal": "ShieldCheck"
  },
  {
    "path": "$body[0].iconColor",
    "oldVal": "bg-blue-50 text-blue-600",
    "newVal": "bg-emerald-50 text-[#1da039]"
  },
  {
    "path": "$body[0].type",
    "oldVal": "Profile Updates",
    "newVal": "PROFILE"
  }
]
```

### Group10 GET /data/admin/systemConfig (`GET /data/admin/systemConfig` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.gstRate",
    "oldVal": "<MISSING>",
    "newVal": 18
  },
  {
    "path": "$body.maintenanceMode",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.otpExpiry",
    "oldVal": "60",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.otpLength",
    "oldVal": "6",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.passwordMinLength",
    "oldVal": "10",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.sessionTimeout",
    "oldVal": "30",
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/admin/transactions (`GET /data/admin/transactions` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[2].endTime",
    "oldVal": "<MISSING>",
    "newVal": null
  }
]
```

### Group10 GET /data/admin/users/ev (`GET /data/admin/users/ev` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.length",
    "oldVal": 39,
    "newVal": 40
  },
  {
    "path": "$body[0].activityLogs",
    "oldVal": "<MISSING>",
    "newVal": []
  },
  {
    "path": "$body[0].avatar",
    "oldVal": "https://ui-avatars.com/api/?name=shakti&background=0D8ABC&color=fff",
    "newVal": null
  },
  {
    "path": "$body[0].avgSessionDuration",
    "oldVal": "0m",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].bookings",
    "oldVal": "<MISSING>",
    "newVal": []
  },
  {
    "path": "$body[0].bookingsList",
    "oldVal": [],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].cancelledSessions",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].city",
    "oldVal": "Jaipur",
    "newVal": "N/A"
  },
  {
    "path": "$body[0].completedSessions",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].currentSessionId",
    "oldVal": null,
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body[0].email",
    "oldVal": "jsr215520@gmail.com",
    "newVal": "parity.driver@example.com"
  },
  {
    "path": "$body[0].image",
    "oldVal": "https://ui-avatars.com/api/?name=shakti&background=0D8ABC&color=fff",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].joinedOn",
    "oldVal": "26 Jul 2026",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].lastSession",
    "oldVal": "N/A",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].mobile",
    "oldVal": null,
    "newVal": "9999999999"
  },
  {
    "path": "$body[0].mpin",
    "oldVal": "192a3ba75158c7b0ef592c4896c8ede776f7f7dd7980d840fbe77141a6b7a3cc",
    "newVal": null
  },
  {
    "path": "$body[0].name",
    "oldVal": "shakti",
    "newVal": "Parity Driver"
  },
  {
    "path": "$body[0].ongoingSessions",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].openTickets",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].password",
    "oldVal": "8ceefcefeac434ba0ea04a6735d285f67b74276490bbbcbc7dfff3f9043d893b",
    "newVal": null
  },
  {
    "path": "$body[0].photo",
    "oldVal": "https://ui-avatars.com/api/?name=shakti&background=0D8ABC&color=fff",
    "newVal": null
  },
  {
    "path": "$body[0].preferredConnector",
    "oldVal": "CCS2",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].primaryVehicle",
    "oldVal": "Tata Tiago EV (RJ60SE2690)",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].profilePicture",
    "oldVal": "https://ui-avatars.com/api/?name=shakti&background=0D8ABC&color=fff",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].refundReceived",
    "oldVal": "0.00",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].totalAdded",
    "oldVal": "1000.00",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].totalEnergyConsumed",
    "oldVal": "0.0",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].totalSessions",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].totalSpend",
    "oldVal": "0.00",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].totalVehicles",
    "oldVal": 3,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/admin/users/land-owners/:id/settlements (`GET /data/admin/users/land-owners/PARITY_ID_1/settlements` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.cutoffDate",
    "oldVal": "2026-12-02T08:33:22.273Z",
    "newVal": "2026-12-02T08:33:22.272Z"
  }
]
```

### Group10 GET /data/admin/users/owners (`GET /data/admin/users/owners` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/admin/users/owners/:id (`GET /data/admin/users/owners/OWN-613` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.aadhaar",
    "oldVal": "/uploads/kyc/1790585282120-858435951.jpg",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.cheque",
    "oldVal": "/uploads/bank/1790585346011-772818028.png",
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/admin/users/station-owners (`GET /data/admin/users/station-owners` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/admin/users/station-owners/:id (`GET /data/admin/users/station-owners/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Station owner not found",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/admin/wallet/transactions (`GET /data/admin/wallet/transactions` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].description",
    "oldVal": "PayU payout transfer of ₹100 — ref: po_da3fe3b68f54478c8655",
    "newVal": "PayU payout transfer of ₹100 — ref: po_ad326f557f854e4e9016"
  },
  {
    "path": "$body[0].reference",
    "oldVal": "po_da3fe3b68f54478c8655",
    "newVal": "po_ad326f557f854e4e9016"
  },
  {
    "path": "$body[2].reference",
    "oldVal": "wtu3c92cd91c6064ae78291",
    "newVal": "wtu1e75f5b7c0654422a9af"
  },
  {
    "path": "$body[3].reference",
    "oldVal": "wtu0e94110d05bf4bc0b7b0",
    "newVal": "wtuf1d3dcaae5414b3a84af"
  }
]
```

### Group10 GET /data/admin/walletTransactions (`GET /data/admin/walletTransactions` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].description",
    "oldVal": "PayU payout transfer of ₹100 — ref: po_da3fe3b68f54478c8655",
    "newVal": "PayU payout transfer of ₹100 — ref: po_ad326f557f854e4e9016"
  },
  {
    "path": "$body[0].reference",
    "oldVal": "po_da3fe3b68f54478c8655",
    "newVal": "po_ad326f557f854e4e9016"
  },
  {
    "path": "$body[2].reference",
    "oldVal": "wtu3c92cd91c6064ae78291",
    "newVal": "wtu1e75f5b7c0654422a9af"
  },
  {
    "path": "$body[3].reference",
    "oldVal": "wtu0e94110d05bf4bc0b7b0",
    "newVal": "wtuf1d3dcaae5414b3a84af"
  }
]
```

### Group10 GET /data/auth/activity-logs (`GET /data/auth/activity-logs` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].activity",
    "oldVal": "Profile Updated",
    "newVal": "Profile Updates"
  },
  {
    "path": "$body[0].date",
    "oldVal": "2026-12-09T08:33:10.326Z",
    "newVal": "2026-12-09T08:33:10.285Z"
  },
  {
    "path": "$body[0].details",
    "oldVal": "Account information updated",
    "newVal": "Profile Updated: Account information updated"
  },
  {
    "path": "$body[0].icon",
    "oldVal": "Pencil",
    "newVal": "ShieldCheck"
  },
  {
    "path": "$body[0].iconColor",
    "oldVal": "bg-blue-50 text-blue-600",
    "newVal": "bg-emerald-50 text-[#1da039]"
  },
  {
    "path": "$body[0].type",
    "oldVal": "Profile Updates",
    "newVal": "PROFILE"
  }
]
```

### Group10 GET /data/auth/profile (`GET /data/auth/profile` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.mpin",
    "oldVal": null,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/chargers/:id (`GET /data/chargers/CP180` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.history",
    "oldVal": [
      {
        "cost": "₹480",
        "date": "2026-12-09T07:33:22.948Z",
        "duration": "45 min",
        "energy": "32 kWh",
        "id": "<VOLATILE_ID:string>",
        "status": "Completed",
        "user": "Rahul S."
      },
      {
        "cost": "₹225",
        "date": "2026-12-09T06:33:22.948Z",
        "duration": "20 min",
        "energy": "15 kWh",
        "id": "<VOLATILE_ID:string>",
        "status": "Completed",
        "user": "Amit K."
      },
      {
        "cost": "₹675",
        "date": "2026-12-09T04:33:22.948Z",
        "duration": "60 min",
        "energy": "45 kWh",
        "id": "<VOLATILE_ID:string>",
        "status": "Completed",
        "user": "Priya M."
      }
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.usage",
    "oldVal": [
      {
        "date": "2026-07-01",
        "energy": 240,
        "sessions": 12
      },
      {
        "date": "2026-07-02",
        "energy": 310,
        "sessions": 15
      },
      {
        "date": "2026-07-03",
        "energy": 205,
        "sessions": 10
      },
      {
        "date": "2026-07-04",
        "energy": 380,
        "sessions": 18
      },
      {
        "date": "2026-07-05",
        "energy": 290,
        "sessions": 14
      },
      {
        "date": "2026-07-06",
        "energy": 410,
        "sessions": 20
      },
      {
        "date": "2026-07-07",
        "energy": 150,
        "sessions": 8
      }
    ],
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm-requests/:id (`GET /data/crm-requests/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm-requests/:id/feedback (`GET /data/crm-requests/PARITY_ID_1/feedback` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm-requests/:id/rejection-feedback (`GET /data/crm-requests/PARITY_ID_1/rejection-feedback` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm-requests/:id/rejection-reason (`GET /data/crm-requests/PARITY_ID_1/rejection-reason` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/charger-requests/:id (`GET /data/crm/charger-requests/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger addition request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/chargers/requests/:id (`GET /data/crm/chargers/requests/CP180` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger addition request with ID \"CP180\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/chargers/requests/:id/feedback (`GET /data/crm/chargers/requests/CP180/feedback` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger addition request with ID \"CP180\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/chargers/requests/:id/rejection-reason (`GET /data/crm/chargers/requests/CP180/rejection-reason` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger addition request with ID \"CP180\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/onboarding/:id (`GET /data/crm/onboarding/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/onboarding/:id/charger (`GET /data/crm/onboarding/PARITY_ID_1/charger` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/onboarding/:id/feedback (`GET /data/crm/onboarding/PARITY_ID_1/feedback` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/onboarding/:id/owner (`GET /data/crm/onboarding/PARITY_ID_1/owner` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Station owner or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/onboarding/:id/rejection-feedback (`GET /data/crm/onboarding/PARITY_ID_1/rejection-feedback` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/onboarding/:id/rejection-reason (`GET /data/crm/onboarding/PARITY_ID_1/rejection-reason` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/onboarding/:id/station (`GET /data/crm/onboarding/PARITY_ID_1/station` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Station or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/onboarding/charger/:id (`GET /data/crm/onboarding/charger/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Charger or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/onboarding/owner/:id (`GET /data/crm/onboarding/owner/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Station owner or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/onboarding/station/:id (`GET /data/crm/onboarding/station/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Station or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/requests/:id (`GET /data/crm/requests/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/requests/:id/feedback (`GET /data/crm/requests/PARITY_ID_1/feedback` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/requests/:id/rejection-feedback (`GET /data/crm/requests/PARITY_ID_1/rejection-feedback` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "CRM onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/station-owners (`GET /data/crm/station-owners` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/station-owners/:id (`GET /data/crm/station-owners/PARITY_ID_1` — Group10/InventoryGET)
- Old status: `404` | New status: `404`
```json
[
  {
    "path": "$body.error",
    "oldVal": "Station owner or onboarding request with ID \"PARITY_ID_1\" was not found.",
    "newVal": "Not Found"
  },
  {
    "path": "$body.success",
    "oldVal": false,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/users/owners (`GET /data/crm/users/owners` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/crm/users/station-owners (`GET /data/crm/users/station-owners` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/dashboard/stats (`GET /data/dashboard/stats` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.customerVisits",
    "oldVal": 1,
    "newVal": 29
  },
  {
    "path": "$body.energyDelivered",
    "oldVal": 146.138,
    "newVal": 146.13800000000003
  },
  {
    "path": "$body.energyDispensed",
    "oldVal": 146.138,
    "newVal": 146.13800000000003
  }
]
```

### Group10 GET /data/ev/bookings/:id/review (`GET /data/ev/bookings/c1dead86-dab9-4ff8-a785-aec3a7fb053d/review` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.actions",
    "oldVal": "<MISSING>",
    "newVal": {
      "canDownloadInvoice": true,
      "canNavigate": false,
      "canRaiseTicket": true,
      "canRebook": true,
      "invoiceDownloadUrl": "http://127.0.0.1:PORT/data/ev/invoices/booking/c1dead86-dab9-4ff8-a785-aec3a7fb053d/download",
      "invoiceUrl": "http://127.0.0.1:PORT/data/ev/invoices/booking/c1dead86-dab9-4ff8-a785-aec3a7fb053d",
      "supportUrl": "http://127.0.0.1:PORT/support/ticket?bookingId=c1dead86-dab9-4ff8-a785-aec3a7fb053d"
    }
  },
  {
    "path": "$body.data.bookingCode",
    "oldVal": "BK-2026-330346",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargingQuantity",
    "oldVal": 0.97,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargingType",
    "oldVal": "CCS2",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.convenienceFee",
    "oldVal": 7,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.date",
    "oldVal": "2026-12-08T11:08:01.859Z",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.dateLabel",
    "oldVal": "8 Dec 2026",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.endTime",
    "oldVal": "2026-12-08T11:08:16.599Z",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.energyCharge",
    "oldVal": 21.38,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.gstAmount",
    "oldVal": 5.83,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.gstPercent",
    "oldVal": 18,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.bookingId",
    "oldVal": "<VOLATILE_ID:string>",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.businessName",
    "oldVal": "Jigro 240kW EV Station",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.cgstAmount",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.chargingQuantity",
    "oldVal": 0.97,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.clientName",
    "oldVal": "Nitin Soni",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.companyLogo",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.createdAt",
    "oldVal": "<VOLATILE:string>",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.currency",
    "oldVal": "INR",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.customerGstin",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.gstAmount",
    "oldVal": 5.83,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.gstPercent",
    "oldVal": 18,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.hasRefund",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body.data.invoice.id",
    "oldVal": "<VOLATILE_ID:string>",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.igstAmount",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.invoiceId",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE_ID:string>"
  },
  {
    "path": "$body.data.invoice.invoiceNumber",
    "oldVal": "INV-2026-991089",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.invoiceType",
    "oldVal": "CHARGING_INVOICE",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.isInterState",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.issuedAt",
    "oldVal": "2026-12-08T11:08:02.075Z",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.items",
    "oldVal": [
      {
        "amount": 21.38,
        "chargingQuantity": 0.97,
        "description": "Energy Charges (₹22/kWh)",
        "unitPrice": 22
      },
      {
        "amount": 4,
        "description": "Session Charges",
        "qty": 1,
        "unitPrice": 4
      },
      {
        "amount": 7,
        "description": "Convenience Fee",
        "qty": 1,
        "unitPrice": 7
      }
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.lineItems",
    "oldVal": "<MISSING>",
    "newVal": [
      {
        "label": "Energy Charges (0.97 kWh)",
        "value": "₹21.38"
      },
      {
        "label": "Session Charges",
        "value": "₹4.00"
      },
      {
        "label": "Convenience Fee",
        "value": "₹7.00"
      },
      {
        "label": "CGST (9%)",
        "value": "₹2.92"
      },
      {
        "label": "SGST (9%)",
        "value": "₹2.91"
      }
    ]
  },
  {
    "path": "$body.data.invoice.narration",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.ownershipModel",
    "oldVal": "MODEL_A",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.placeOfSupply",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.refundAmount",
    "oldVal": 61.79,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.refundAmountLabel",
    "oldVal": "<MISSING>",
    "newVal": "₹61.79"
  },
  {
    "path": "$body.data.invoice.refundNote",
    "oldVal": "<MISSING>",
    "newVal": "Refunded to original payment method"
  },
  {
    "path": "$body.data.invoice.sacCode",
    "oldVal": "998714",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.sgstAmount",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.stationId",
    "oldVal": "STN-JIGRO-240",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.subTotal",
    "oldVal": 32.38,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.supplierAddress",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.supplierGstin",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.supplierLegalName",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.supplierState",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.tenantId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.totalAmount",
    "oldVal": 38.21,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.totalAmountLabel",
    "oldVal": "<MISSING>",
    "newVal": "₹38.21"
  },
  {
    "path": "$body.data.invoice.updatedAt",
    "oldVal": "<VOLATILE:string>",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice.userId",
    "oldVal": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.power",
    "oldVal": 240,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.quickStats",
    "oldVal": "<MISSING>",
    "newVal": [
      {
        "label": "Duration",
        "unit": "min",
        "value": "1"
      },
      {
        "label": "Energy",
        "unit": "kWh",
        "value": "0.97"
      },
      {
        "label": "Amount",
        "unit": ".21",
        "value": "₹38"
      }
    ]
  },
  {
    "path": "$body.data.ratePerKwh",
    "oldVal": 22,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.s",
    "oldVal": {
      "address": "Tonk Road, Sector 5",
      "adminCommissionType": "PER_KWH",
      "adminId": "AD_001",
      "adminPerKwhRate": 1.29,
      "agreementReference": null,
      "availableSlots": 2,
      "changeRequestNote": null,
      "city": "Jaipur",
      "closeTime": null,
      "cmsCommissionRate": 5,
      "connectorTypes": "CCS2",
      "contactNumber": "0000000000",
      "convenienceFee": 15,
      "convenienceFeeType": "fixed",
      "createdAt": "<VOLATILE:string>",
      "currency": "INR",
      "customAdminRate": 5,
      "customConvenienceFee": 7,
      "customConvenienceFeeBeneficiary": "superadmin",
      "customConvenienceFeeType": "fixed",
      "customGatewayRate": 1.5,
      "customSessionFee": 4,
      "customSessionFeeBeneficiary": "superadmin",
      "customSessionFeeType": "fixed",
      "customSuperAdminRate": 11,
      "facilities": null,
      "gstPercent": 18,
      "hasCustomCommission": true,
      "hasCustomConvenienceFee": true,
      "hasCustomSessionFee": true,
      "id": "<VOLATILE_ID:string>",
      "image": "/uploads/stations/1790747503967-879520252.jpg",
      "isFastCharging": true,
      "isOpen": true,
      "landOwnerId": null,
      "landOwnerType": "JAKHAR",
      "landRentAmount": 0,
      "landRentBasis": "FIXED_MONTHLY",
      "landRentCollectionRole": "JAKHAR_COLLECTS",
      "lat": 26.85,
      "lng": 75.8,
      "maxPower": 240,
      "name": "Jigro 240kW EV Station",
      "openTime": null,
      "ownerId": "OWN-613",
      "ownershipModel": "MODEL_C",
      "parkingFeePerHour": 0,
      "pincode": "302018",
      "platformCommission": 11,
      "priceAC": 18,
      "priceDC": 18,
      "pricePerUnit": 22,
      "rating": 5,
      "rejectionReason": null,
      "revenue": 0,
      "reviewCount": 36,
      "sacCode": "998714",
      "sector": null,
      "sessionFee": 20,
      "sessionFeeType": "fixed",
      "state": "Rajasthan",
      "stationOwnerShare": null,
      "stationOwnerType": "JAKHAR",
      "status": "approved",
      "superAdminCommissionType": "PER_KWH",
      "superAdminPerKwhRate": 2.47,
      "tariffPlanId": "DC Fast Charge Plan",
      "tenantId": "1",
      "totalChargers": 1,
      "totalSlots": 2,
      "updatedAt": "<VOLATILE:string>",
      "uptime": "<VOLATILE:number>"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.sessionCharge",
    "oldVal": 4,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.sessionDetails",
    "oldVal": "<MISSING>",
    "newVal": {
      "connectorName": "Gun 1",
      "connectorSummary": "Gun 1 • 120kW Fast Charge",
      "connectorType": "CCS2",
      "dateLabel": "8 Dec 2026",
      "endTime": "04:38 pm",
      "rateLabel": "₹22.00 / kWh",
      "startTime": "04:38 pm",
      "timeLabel": "04:38 pm - 04:38 pm"
    }
  },
  {
    "path": "$body.data.sessionTime",
    "oldVal": "8 Dec 2026, 04:38 pm - 04:38 pm",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.startTime",
    "oldVal": "2026-12-08T11:08:02.427Z",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.station",
    "oldVal": "<MISSING>",
    "newVal": {
      "address": "Tonk Road, Sector 5, Jaipur, Rajasthan",
      "id": "<VOLATILE_ID:string>",
      "image": "/uploads/stations/1790747503967-879520252.jpg",
      "name": "Jigro 240kW EV Station",
      "rating": 5,
      "reviewCount": 36
    }
  },
  {
    "path": "$body.data.stationAddress",
    "oldVal": "Tonk Road, Sector 5",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stationName",
    "oldVal": "Jigro 240kW EV Station",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.status",
    "oldVal": "<MISSING>",
    "newVal": "completed"
  },
  {
    "path": "$body.data.subTotal",
    "oldVal": 32.38,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.timeLabel",
    "oldVal": "04:38 pm - 04:38 pm",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.totalAmount",
    "oldVal": 38.21,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.vehicle",
    "oldVal": "<MISSING>",
    "newVal": {
      "batteryCapacity": "100-300 kWh",
      "brand": "Honda",
      "id": "<VOLATILE_ID:string>",
      "image": null,
      "model": "QC1",
      "name": "Honda QC1",
      "ownerName": "Nitin Soni",
      "status": "Active",
      "vehicleNumber": "RJ14SR1100",
      "vehicleType": "4-Wheeler"
    }
  },
  {
    "path": "$body.data.vehicleDetails",
    "oldVal": {
      "batteryCapacity": "100-300 kWh",
      "brand": "Honda",
      "chargingType": "",
      "createdAt": "<VOLATILE:string>",
      "description": null,
      "id": "<VOLATILE_ID:string>",
      "image": null,
      "model": "QC1",
      "ownerName": "Nitin Soni",
      "range": 0,
      "status": "Active",
      "tenantId": null,
      "updatedAt": "<VOLATILE:string>",
      "userId": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17",
      "vehicleNumber": "RJ14SR1100",
      "vehicleType": "4-Wheeler"
    },
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/ev/bookings/:id/summary (`GET /data/ev/bookings/c1dead86-dab9-4ff8-a785-aec3a7fb053d/summary` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.actualAmount",
    "oldVal": "<MISSING>",
    "newVal": 38.21
  },
  {
    "path": "$body.data.adminCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": 1.4795784
  },
  {
    "path": "$body.data.adminCommissionRate",
    "oldVal": "<MISSING>",
    "newVal": 5
  },
  {
    "path": "$body.data.adminId",
    "oldVal": "<MISSING>",
    "newVal": "AD_001"
  },
  {
    "path": "$body.data.amount",
    "oldVal": "<MISSING>",
    "newVal": 100
  },
  {
    "path": "$body.data.amountReserved",
    "oldVal": "<MISSING>",
    "newVal": 100
  },
  {
    "path": "$body.data.avgPower",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.bookingDetails",
    "oldVal": {
      "bookingCode": "BK-2026-330346",
      "chargingGun": "Jigro 240kW Dual Gun DC Charger • CCS2 - DC Fast",
      "chargingType": "DC Fast Charging",
      "dateLabel": "Tuesday, 8 Dec 2026",
      "estimatedDurationLabel": "~1h:00min",
      "timeSlotLabel": "04:38 pm - 04:38 pm"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.cancelReason",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.cancelRemarks",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.chargePercent",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.data.chargerId",
    "oldVal": "<MISSING>",
    "newVal": "CHG-240-01"
  },
  {
    "path": "$body.data.chargingType",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.commissionGstRate",
    "oldVal": "<MISSING>",
    "newVal": 18
  },
  {
    "path": "$body.data.confirmedAt",
    "oldVal": "<MISSING>",
    "newVal": "2026-12-08T11:08:01.858Z"
  },
  {
    "path": "$body.data.connectorId",
    "oldVal": "<MISSING>",
    "newVal": "1"
  },
  {
    "path": "$body.data.connectorName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW Dual Gun DC Charger"
  },
  {
    "path": "$body.data.connectorType",
    "oldVal": "<MISSING>",
    "newVal": "\"CCS2\""
  },
  {
    "path": "$body.data.convenienceFee",
    "oldVal": "<MISSING>",
    "newVal": 7
  },
  {
    "path": "$body.data.createdAt",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body.data.currentCost",
    "oldVal": "<MISSING>",
    "newVal": 38.21311999999985
  },
  {
    "path": "$body.data.currentPower",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.customerEmail",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.customerName",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.customerPhone",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.durationMinutes",
    "oldVal": "<MISSING>",
    "newVal": 1
  },
  {
    "path": "$body.data.efficiency",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.endTime",
    "oldVal": "<MISSING>",
    "newVal": "2026-12-08T11:08:16.599Z"
  },
  {
    "path": "$body.data.energy",
    "oldVal": "<MISSING>",
    "newVal": 0.972
  },
  {
    "path": "$body.data.energyCharge",
    "oldVal": "<MISSING>",
    "newVal": 21.38
  },
  {
    "path": "$body.data.estimatedStayMinutes",
    "oldVal": "<MISSING>",
    "newVal": 60
  },
  {
    "path": "$body.data.finalBattery",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.finalMeterReceived",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body.data.financialSnapshot",
    "oldVal": "<MISSING>",
    "newVal": "{\"units\":0.972,\"rate\":22,\"energySubtotal\":21.38135593220339,\"sessionFee\":4,\"convenienceFee\":7,\"grandTotal\":38.21,\"ownershipModel\":\"MODEL_C\",\"superAdminCommission\":15.8129912,\"adminCommission\":1.4795784,\"landOwnerCommission\":0,\"gatewayFee\":0.676317,\"ownerCommission\":20.2411134,\"landRentCut\":0,\"superAdminRate\":11,\"superAdminCommissionType\":\"PER_KWH\",\"superAdminPerKwhRate\":2.47,\"adminShareRate\":5,\"adminCommissionType\":\"PER_KWH\",\"adminPerKwhRate\":1.29,\"gatewayRate\":1.5,\"timestamp\":\"2026-12-08T11:08:01.859Z\",\"financialStatus\":\"SETTLED\"}"
  },
  {
    "path": "$body.data.financialStatus",
    "oldVal": "<MISSING>",
    "newVal": "SETTLED"
  },
  {
    "path": "$body.data.gatewayFeeAmount",
    "oldVal": "<MISSING>",
    "newVal": 0.676317
  },
  {
    "path": "$body.data.gatewayRate",
    "oldVal": "<MISSING>",
    "newVal": 1.5
  },
  {
    "path": "$body.data.gstAmount",
    "oldVal": "<MISSING>",
    "newVal": 5.83
  },
  {
    "path": "$body.data.gstPercent",
    "oldVal": "<MISSING>",
    "newVal": 18
  },
  {
    "path": "$body.data.hold",
    "oldVal": {
      "expired": true,
      "label": "00:00 mins",
      "reservedUntil": "2026-12-08T11:18:01.858Z",
      "secondsLeft": 0
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.initialBattery",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.data.isLive",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.isPaused",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.landOwnerCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.data.limitAmount",
    "oldVal": "<MISSING>",
    "newVal": 100
  },
  {
    "path": "$body.data.limitKwh",
    "oldVal": "<MISSING>",
    "newVal": 3.35
  },
  {
    "path": "$body.data.linkedTxDbId",
    "oldVal": "<MISSING>",
    "newVal": 423
  },
  {
    "path": "$body.data.maxPower",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.metrics",
    "oldVal": "<MISSING>",
    "newVal": {
      "chargingTimeFormatted": "00:14",
      "costConsumedSoFar": 38.21,
      "elapsedMins": 0,
      "elapsedSecs": 14,
      "percentComplete": 100,
      "powerRatingKw": 240,
      "ratePerKwh": 22,
      "timeRemainingMin": 1,
      "totalPaidAmount": 100,
      "unitsConsumed": 0.972,
      "unitsEntitled": 3.35,
      "unitsRemaining": 2.38
    }
  },
  {
    "path": "$body.data.ownerCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": 20.2411134
  },
  {
    "path": "$body.data.ownerCommissionRate",
    "oldVal": "<MISSING>",
    "newVal": 79.35
  },
  {
    "path": "$body.data.ownerId",
    "oldVal": "<MISSING>",
    "newVal": "OWN-613"
  },
  {
    "path": "$body.data.paidFrom",
    "oldVal": "<MISSING>",
    "newVal": "wallet"
  },
  {
    "path": "$body.data.paymentMethod",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.power",
    "oldVal": "<MISSING>",
    "newVal": 240
  },
  {
    "path": "$body.data.pricingSummary",
    "oldVal": {
      "currency": "INR",
      "lines": [
        {
          "amount": 21.38,
          "amountLabel": "₹21.38",
          "label": "Energy Charges (22.00/kWh)"
        },
        {
          "amount": 4,
          "amountLabel": "₹4.00",
          "label": "Session Charges"
        },
        {
          "amount": 7,
          "amountLabel": "₹7.00",
          "label": "Convenience Fee"
        },
        {
          "amount": 5.83,
          "amountLabel": "₹5.83",
          "label": "GST (18%)"
        }
      ],
      "rateLabel": "₹22.00/kWh",
      "total": 100,
      "totalLabel": "₹100.00"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.ratePerKwh",
    "oldVal": "<MISSING>",
    "newVal": 22
  },
  {
    "path": "$body.data.rating",
    "oldVal": "<MISSING>",
    "newVal": 5
  },
  {
    "path": "$body.data.refundedAmount",
    "oldVal": "<MISSING>",
    "newVal": 61.79
  },
  {
    "path": "$body.data.reservedUntil",
    "oldVal": "<MISSING>",
    "newVal": "2026-12-08T11:18:01.858Z"
  },
  {
    "path": "$body.data.reversed",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.sessionCharge",
    "oldVal": "<MISSING>",
    "newVal": 4
  },
  {
    "path": "$body.data.slotDate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.slotTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.startTime",
    "oldVal": "<MISSING>",
    "newVal": "2026-12-08T11:08:02.427Z"
  },
  {
    "path": "$body.data.station",
    "oldVal": {
      "address": "Tonk Road, Sector 5, Jaipur, Rajasthan, 302018",
      "id": "<VOLATILE_ID:string>",
      "image": "https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=600&q=80",
      "lat": 26.85,
      "lng": 75.8,
      "name": "Jigro 240kW EV Station"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stationAddress",
    "oldVal": "<MISSING>",
    "newVal": "Tonk Road, Sector 5, Jaipur"
  },
  {
    "path": "$body.data.stationId",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body.data.stationName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body.data.statusLabel",
    "oldVal": "<MISSING>",
    "newVal": "COMPLETED"
  },
  {
    "path": "$body.data.superAdminCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": 15.8129912
  },
  {
    "path": "$body.data.superAdminCommissionRate",
    "oldVal": "<MISSING>",
    "newVal": 11
  },
  {
    "path": "$body.data.tenantId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.transactionId",
    "oldVal": "<MISSING>",
    "newVal": "TXN-20261208-00083"
  },
  {
    "path": "$body.data.updatedAt",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body.data.userId",
    "oldVal": "<MISSING>",
    "newVal": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17"
  },
  {
    "path": "$body.data.vehicleId",
    "oldVal": "<MISSING>",
    "newVal": "f99bb411-08fa-4778-bda3-39b20ca1ed78"
  },
  {
    "path": "$body.data.vehicleModel",
    "oldVal": "<MISSING>",
    "newVal": "Honda QC1"
  },
  {
    "path": "$body.data.vehiclePlate",
    "oldVal": "<MISSING>",
    "newVal": "RJ14SR1100"
  }
]
```

### Group10 GET /data/ev/bookings/item/:id (`GET /data/ev/bookings/item/c1dead86-dab9-4ff8-a785-aec3a7fb053d` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.actions",
    "oldVal": {
      "canDownloadInvoice": true,
      "canRate": true,
      "canRebook": true
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.actualAmount",
    "oldVal": "<MISSING>",
    "newVal": 38.21
  },
  {
    "path": "$body.data.adminCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": 1.4795784
  },
  {
    "path": "$body.data.adminCommissionRate",
    "oldVal": "<MISSING>",
    "newVal": 5
  },
  {
    "path": "$body.data.adminId",
    "oldVal": "<MISSING>",
    "newVal": "AD_001"
  },
  {
    "path": "$body.data.amount",
    "oldVal": "<MISSING>",
    "newVal": 100
  },
  {
    "path": "$body.data.amountReserved",
    "oldVal": "<MISSING>",
    "newVal": 100
  },
  {
    "path": "$body.data.avgPower",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.bookingId",
    "oldVal": "<VOLATILE_ID:string>",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.cancelReason",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.cancelRemarks",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.chargePercent",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.data.chargerDetails",
    "oldVal": "<MISSING>",
    "newVal": {
      "additionalFeatures": null,
      "address": null,
      "availableSlots": 2,
      "baySpot": null,
      "connectorStandard": "CCS2",
      "connectorType": null,
      "connectors": [
        {
          "connectorId": 1,
          "power": 120,
          "status": "Offline",
          "type": "CCS2"
        },
        {
          "connectorId": 2,
          "power": 120,
          "status": "Offline",
          "type": "CCS2"
        }
      ],
      "coolingType": null,
      "createdAt": "<VOLATILE:string>",
      "currency": null,
      "description": null,
      "efficiency": null,
      "floorLevel": null,
      "frequency": null,
      "gracePeriod": null,
      "id": "<VOLATILE_ID:string>",
      "idleFee": null,
      "ikRating": null,
      "image": null,
      "inputVoltage": null,
      "installationDate": null,
      "ipRating": null,
      "latitude": null,
      "longitude": null,
      "manufacturer": "JigroTech",
      "maxTemp": null,
      "minTemp": null,
      "model": "JT-DC240",
      "name": "Jigro 240kW Dual Gun DC Charger",
      "noiseLevel": null,
      "numberOfConnectors": 2,
      "ocppId": "CHG-240-01",
      "outputType": null,
      "phaseType": null,
      "power": 240,
      "powerEfficiency": null,
      "powerFactor": null,
      "powerLabel": null,
      "pricePerUnit": 18,
      "pricingModel": null,
      "serialNumber": null,
      "stationId": "STN-JIGRO-240",
      "status": "offline",
      "taxType": null,
      "taxValue": null,
      "tenantId": null,
      "timeBasedPricing": null,
      "totalSlots": 2,
      "type": "DC",
      "updatedAt": "<VOLATILE:string>",
      "uptime": "<VOLATILE:number>"
    }
  },
  {
    "path": "$body.data.chargerId",
    "oldVal": "<MISSING>",
    "newVal": "CHG-240-01"
  },
  {
    "path": "$body.data.chargingDetails",
    "oldVal": {
      "avgPower": null,
      "avgPowerLabel": null,
      "durationLabel": "1min",
      "durationMinutes": 1,
      "efficiency": null,
      "efficiencyLabel": null,
      "energyDelivered": 0.972,
      "energyDeliveredLabel": "0.972 kWh",
      "finalBattery": null,
      "initialBattery": 0,
      "maxPower": null,
      "maxPowerLabel": null
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargingType",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.commissionGstRate",
    "oldVal": "<MISSING>",
    "newVal": 18
  },
  {
    "path": "$body.data.confirmedAt",
    "oldVal": "<MISSING>",
    "newVal": "2026-12-08T11:08:01.858Z"
  },
  {
    "path": "$body.data.connectorId",
    "oldVal": "<MISSING>",
    "newVal": "1"
  },
  {
    "path": "$body.data.connectorName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW Dual Gun DC Charger"
  },
  {
    "path": "$body.data.connectorType",
    "oldVal": "<MISSING>",
    "newVal": "\"CCS2\""
  },
  {
    "path": "$body.data.convenienceFee",
    "oldVal": "<MISSING>",
    "newVal": 7
  },
  {
    "path": "$body.data.createdAt",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body.data.currentCost",
    "oldVal": "<MISSING>",
    "newVal": 38.21311999999985
  },
  {
    "path": "$body.data.currentPower",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.customerEmail",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.customerName",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.customerPhone",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.durationMinutes",
    "oldVal": "<MISSING>",
    "newVal": 1
  },
  {
    "path": "$body.data.efficiency",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.endTime",
    "oldVal": "<MISSING>",
    "newVal": "2026-12-08T11:08:16.599Z"
  },
  {
    "path": "$body.data.energy",
    "oldVal": "<MISSING>",
    "newVal": 0.972
  },
  {
    "path": "$body.data.energyCharge",
    "oldVal": "<MISSING>",
    "newVal": 21.38
  },
  {
    "path": "$body.data.estimatedStayMinutes",
    "oldVal": "<MISSING>",
    "newVal": 60
  },
  {
    "path": "$body.data.finalBattery",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.finalMeterReceived",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body.data.financialSnapshot",
    "oldVal": "<MISSING>",
    "newVal": "{\"units\":0.972,\"rate\":22,\"energySubtotal\":21.38135593220339,\"sessionFee\":4,\"convenienceFee\":7,\"grandTotal\":38.21,\"ownershipModel\":\"MODEL_C\",\"superAdminCommission\":15.8129912,\"adminCommission\":1.4795784,\"landOwnerCommission\":0,\"gatewayFee\":0.676317,\"ownerCommission\":20.2411134,\"landRentCut\":0,\"superAdminRate\":11,\"superAdminCommissionType\":\"PER_KWH\",\"superAdminPerKwhRate\":2.47,\"adminShareRate\":5,\"adminCommissionType\":\"PER_KWH\",\"adminPerKwhRate\":1.29,\"gatewayRate\":1.5,\"timestamp\":\"2026-12-08T11:08:01.859Z\",\"financialStatus\":\"SETTLED\"}"
  },
  {
    "path": "$body.data.financialStatus",
    "oldVal": "<MISSING>",
    "newVal": "SETTLED"
  },
  {
    "path": "$body.data.gatewayFeeAmount",
    "oldVal": "<MISSING>",
    "newVal": 0.676317
  },
  {
    "path": "$body.data.gatewayRate",
    "oldVal": "<MISSING>",
    "newVal": 1.5
  },
  {
    "path": "$body.data.gstAmount",
    "oldVal": "<MISSING>",
    "newVal": 5.83
  },
  {
    "path": "$body.data.gstPercent",
    "oldVal": "<MISSING>",
    "newVal": 18
  },
  {
    "path": "$body.data.initialBattery",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.data.isLive",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.isPaused",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.landOwnerCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.data.limitAmount",
    "oldVal": "<MISSING>",
    "newVal": 100
  },
  {
    "path": "$body.data.limitKwh",
    "oldVal": "<MISSING>",
    "newVal": 3.35
  },
  {
    "path": "$body.data.linkedTxDbId",
    "oldVal": "<MISSING>",
    "newVal": 423
  },
  {
    "path": "$body.data.maxPower",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.ownerCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": 20.2411134
  },
  {
    "path": "$body.data.ownerCommissionRate",
    "oldVal": "<MISSING>",
    "newVal": 79.35
  },
  {
    "path": "$body.data.ownerId",
    "oldVal": "<MISSING>",
    "newVal": "OWN-613"
  },
  {
    "path": "$body.data.paidFrom",
    "oldVal": "<MISSING>",
    "newVal": "wallet"
  },
  {
    "path": "$body.data.paymentDetails",
    "oldVal": {
      "actualAmount": 38.21,
      "actualAmountLabel": "₹38.21",
      "amountReserved": 100,
      "amountReservedLabel": "₹100.00",
      "currency": "INR",
      "gstAmount": 5.83,
      "gstLabel": "₹5.83",
      "gstPercent": 18,
      "paidFrom": "wallet",
      "refundedAmount": 61.79,
      "refundedLabel": "₹61.79"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.paymentMethod",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.power",
    "oldVal": "<MISSING>",
    "newVal": 240
  },
  {
    "path": "$body.data.ratePerKwh",
    "oldVal": "<MISSING>",
    "newVal": 22
  },
  {
    "path": "$body.data.refundedAmount",
    "oldVal": "<MISSING>",
    "newVal": 61.79
  },
  {
    "path": "$body.data.reservedUntil",
    "oldVal": "<MISSING>",
    "newVal": "2026-12-08T11:18:01.858Z"
  },
  {
    "path": "$body.data.reversed",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.sessionCharge",
    "oldVal": "<MISSING>",
    "newVal": 4
  },
  {
    "path": "$body.data.slotDate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.slotTime",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.startTime",
    "oldVal": "<MISSING>",
    "newVal": "2026-12-08T11:08:02.427Z"
  },
  {
    "path": "$body.data.station",
    "oldVal": {
      "address": "Tonk Road, Sector 5, Jaipur, Rajasthan",
      "fullAddress": "Tonk Road, Sector 5, Jaipur, 302018",
      "getDirectionUrl": "https://www.google.com/maps/dir/?api=1&destination=26.85,75.8",
      "id": "<VOLATILE_ID:string>",
      "image": "https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=600&q=80",
      "lat": 26.85,
      "lng": 75.8,
      "name": "Jigro 240kW EV Station"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stationDetails",
    "oldVal": "<MISSING>",
    "newVal": {
      "address": "Tonk Road, Sector 5",
      "adminCommissionType": "PER_KWH",
      "adminId": "AD_001",
      "adminPerKwhRate": 1.29,
      "agreementReference": null,
      "availableSlots": 2,
      "changeRequestNote": null,
      "city": "Jaipur",
      "closeTime": null,
      "cmsCommissionRate": 5,
      "connectorTypes": "CCS2",
      "contactNumber": "0000000000",
      "convenienceFee": 15,
      "convenienceFeeType": "fixed",
      "createdAt": "<VOLATILE:string>",
      "currency": "INR",
      "customAdminRate": 5,
      "customConvenienceFee": 7,
      "customConvenienceFeeBeneficiary": "superadmin",
      "customConvenienceFeeType": "fixed",
      "customGatewayRate": 1.5,
      "customSessionFee": 4,
      "customSessionFeeBeneficiary": "superadmin",
      "customSessionFeeType": "fixed",
      "customSuperAdminRate": 11,
      "facilities": null,
      "gstPercent": 18,
      "hasCustomCommission": true,
      "hasCustomConvenienceFee": true,
      "hasCustomSessionFee": true,
      "id": "<VOLATILE_ID:string>",
      "image": "/uploads/stations/1790747503967-879520252.jpg",
      "isFastCharging": true,
      "isOpen": true,
      "landOwnerId": null,
      "landOwnerType": "JAKHAR",
      "landRentAmount": 0,
      "landRentBasis": "FIXED_MONTHLY",
      "landRentCollectionRole": "JAKHAR_COLLECTS",
      "lat": 26.85,
      "lng": 75.8,
      "maxPower": 240,
      "name": "Jigro 240kW EV Station",
      "openTime": null,
      "ownerId": "OWN-613",
      "ownershipModel": "MODEL_C",
      "parkingFeePerHour": 0,
      "pincode": "302018",
      "platformCommission": 11,
      "priceAC": 18,
      "priceDC": 18,
      "pricePerUnit": 22,
      "rating": 5,
      "rejectionReason": null,
      "revenue": 0,
      "reviewCount": 36,
      "sacCode": "998714",
      "sector": null,
      "sessionFee": 20,
      "sessionFeeType": "fixed",
      "state": "Rajasthan",
      "stationOwnerShare": null,
      "stationOwnerType": "JAKHAR",
      "status": "approved",
      "superAdminCommissionType": "PER_KWH",
      "superAdminPerKwhRate": 2.47,
      "tariffPlanId": "DC Fast Charge Plan",
      "tenantId": "1",
      "totalChargers": 1,
      "totalSlots": 2,
      "updatedAt": "<VOLATILE:string>",
      "uptime": "<VOLATILE:number>"
    }
  },
  {
    "path": "$body.data.stationId",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body.data.statusLabel",
    "oldVal": "COMPLETED",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.statusMessage",
    "oldVal": "Session Stopped: Wallet Budget Exhausted.",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.superAdminCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": 15.8129912
  },
  {
    "path": "$body.data.superAdminCommissionRate",
    "oldVal": "<MISSING>",
    "newVal": 11
  },
  {
    "path": "$body.data.tenantId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.transactionId",
    "oldVal": "<MISSING>",
    "newVal": "TXN-20261208-00083"
  },
  {
    "path": "$body.data.updatedAt",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body.data.userDetails",
    "oldVal": "<MISSING>",
    "newVal": {
      "aadhaarCard": null,
      "accountHolder": null,
      "accountName": null,
      "accountNumber": null,
      "accountType": "Individual",
      "address": null,
      "addressProof": null,
      "agreementAccepted": false,
      "altPhone": null,
      "assignedAdminId": null,
      "avatar": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c",
      "bankName": null,
      "biometricEnabled": false,
      "bookingEvents": true,
      "branchName": null,
      "businessName": null,
      "businessType": null,
      "cancelledCheque": null,
      "chargerFaults": true,
      "chargingEvents": true,
      "cinNumber": null,
      "city": null,
      "company": null,
      "contacts": null,
      "countryCode": "+91",
      "createdAt": "<VOLATILE:string>",
      "createdBy": null,
      "currentSessionId": "<VOLATILE:string>",
      "customerReviews": true,
      "defaultRentAmount": 0,
      "defaultRentBasis": "FIXED_MONTHLY",
      "defaultRentCollectionRole": "JAKHAR_COLLECTS",
      "department": null,
      "email": "nitin.soni@jigrotech.com",
      "fcmToken": "cXdzsTL-TAyPh467gyodfo:APA91bHNeJQSdYxCBeVp-2sIXOEYGDuAzyR3XSdSnQUQX1iD2KbdLtiBKm4K9f2ZrlV2OvU-FqZFytlpFZtgfD1yIVXmNqDN1BA44IRB_ZtyS2F2ciD9m0s",
      "gstCertificate": null,
      "gstin": null,
      "id": "<VOLATILE_ID:string>",
      "identityProof": null,
      "ifsc": null,
      "incorporationCertificate": null,
      "industryType": null,
      "is2FAEnabled": false,
      "isEmailVerified": false,
      "isMobileVerified": false,
      "lastLogin": "<VOLATILE:string>",
      "latitude": 26.8841123,
      "loginAlerts": true,
      "longitude": 75.7377099,
      "micrCode": null,
      "mobile": "7878026183",
      "mpin": null,
      "name": "Nitin Soni",
      "otp": null,
      "otpExpiresAt": null,
      "pan": null,
      "panCard": null,
      "password": null,
      "passwordUpdatedAt": null,
      "permissionsMatrix": null,
      "phone": "7878026183",
      "photo": null,
      "pincode": null,
      "referralCode": null,
      "remarks": null,
      "role": "EV_USER",
      "sessionTimeout": 1440,
      "settlementUpdates": true,
      "state": null,
      "status": "Active",
      "tenantId": 1,
      "tradeLicense": null,
      "updatedAt": "<VOLATILE:string>",
      "upiId": null,
      "vehicles": null,
      "walletBalance": "3364.81"
    }
  },
  {
    "path": "$body.data.userId",
    "oldVal": "<MISSING>",
    "newVal": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17"
  },
  {
    "path": "$body.data.vehicle",
    "oldVal": {
      "displayName": "Honda QC1 - Nitin Soni",
      "id": "<VOLATILE_ID:string>",
      "name": "Honda QC1",
      "ownerName": "Nitin Soni",
      "regLabel": "Reg No: RJ14SR1100",
      "vehicleNumber": "RJ14SR1100"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.vehicleDetails",
    "oldVal": "<MISSING>",
    "newVal": {
      "batteryCapacity": "100-300 kWh",
      "brand": "Honda",
      "chargingType": "",
      "createdAt": "<VOLATILE:string>",
      "description": null,
      "id": "<VOLATILE_ID:string>",
      "image": null,
      "model": "QC1",
      "ownerName": "Nitin Soni",
      "range": 0,
      "status": "Active",
      "tenantId": null,
      "updatedAt": "<VOLATILE:string>",
      "userId": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17",
      "vehicleNumber": "RJ14SR1100",
      "vehicleType": "4-Wheeler"
    }
  },
  {
    "path": "$body.data.vehicleId",
    "oldVal": "<MISSING>",
    "newVal": "f99bb411-08fa-4778-bda3-39b20ca1ed78"
  },
  {
    "path": "$body.data.vehicleModel",
    "oldVal": "<MISSING>",
    "newVal": "Honda QC1"
  },
  {
    "path": "$body.data.vehiclePlate",
    "oldVal": "<MISSING>",
    "newVal": "RJ14SR1100"
  }
]
```

### Group10 GET /data/ev/cron/booking-automation (`GET /data/ev/cron/booking-automation` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.executedAt",
    "oldVal": "2026-12-09T08:33:23.866Z",
    "newVal": "2026-12-09T08:33:23.867Z"
  }
]
```

### Group10 GET /data/ev/cron/run (`GET /data/ev/cron/run` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.executedAt",
    "oldVal": "2026-12-09T08:33:23.882Z",
    "newVal": "2026-12-09T08:33:23.880Z"
  }
]
```

### Group10 GET /data/ev/payu/failure (`GET /data/ev/payu/failure` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$text",
    "oldVal": "\n          <html>\n            <head><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"></head>\n            <body style=\"text-align:center; padding-top:50px; font-family:sans-serif;\">\n              <h2>Payment Failed</h2>\n              <p>Payment was cancelled or failed.</p>\n        ",
    "newVal": "<html><head><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"></head><body style=\"text-align:center;padding-top:50px;font-family:sans-serif;\"><h2>Payment Failed</h2><p>PayU status: failure</p></body></html>"
  }
]
```

### Group10 GET /data/ev/payu/success (`GET /data/ev/payu/success` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$text",
    "oldVal": "\n          <html>\n            <head><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"></head>\n            <body>\n              <script>\n                setTimeout(function() {\n                  if (window.PayU) { window.PayU.close(); }\n                  try { window.close(); } catc",
    "newVal": "<html><head><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"></head><body><script>setTimeout(function(){if(window.PayU){window.PayU.close();}try{window.close();}catch(e){}},10);</script></body></html>"
  }
]
```

### Group10 GET /data/ev/profile (`GET /data/ev/profile` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.adminId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.bookingCount",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.data.contactPersons",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.designation",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.isEmailVerified",
    "oldVal": true,
    "newVal": false
  },
  {
    "path": "$body.data.language",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.mpin",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.parentAdminId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.password",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stationId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.timeZone",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.userId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.vehicleCount",
    "oldVal": "<MISSING>",
    "newVal": 0
  }
]
```

### Group10 GET /data/ev/profile/:userId (`GET /data/ev/profile/4d069cf8-3b5f-4457-9187-bbbaecc054c0` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.adminId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.bookingCount",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.data.contactPersons",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.designation",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.isEmailVerified",
    "oldVal": true,
    "newVal": false
  },
  {
    "path": "$body.data.language",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.mpin",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.parentAdminId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.password",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stationId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.timeZone",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.userId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.vehicleCount",
    "oldVal": "<MISSING>",
    "newVal": 0
  }
]
```

### Group10 GET /data/ev/search (`GET /data/ev/search` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data[0].availabilityLabel",
    "oldVal": "0/2 Available",
    "newVal": "0/20 Available"
  },
  {
    "path": "$body.data[0].connectorAvailabilityLabel",
    "oldVal": "0/2 Guns Available",
    "newVal": "0/20 Guns Available"
  },
  {
    "path": "$body.data[0].totalConnectors",
    "oldVal": 2,
    "newVal": 20
  },
  {
    "path": "$body.data[1].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data[1].connectorAvailabilityLabel",
    "oldVal": "0/1 Guns Available",
    "newVal": "0/2 Guns Available"
  },
  {
    "path": "$body.data[1].connectorTypes[0]",
    "oldVal": "Connector",
    "newVal": "DC"
  },
  {
    "path": "$body.data[1].totalConnectors",
    "oldVal": 1,
    "newVal": 2
  },
  {
    "path": "$body.data[3].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data[3].connectorAvailabilityLabel",
    "oldVal": "0/1 Guns Available",
    "newVal": "0/2 Guns Available"
  },
  {
    "path": "$body.data[3].totalConnectors",
    "oldVal": 1,
    "newVal": 2
  },
  {
    "path": "$body.data[4].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data[4].connectorAvailabilityLabel",
    "oldVal": "0/1 Guns Available",
    "newVal": "0/2 Guns Available"
  },
  {
    "path": "$body.data[4].totalConnectors",
    "oldVal": 1,
    "newVal": 2
  },
  {
    "path": "$body.data[5].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data[5].connectorAvailabilityLabel",
    "oldVal": "0/1 Guns Available",
    "newVal": "0/2 Guns Available"
  },
  {
    "path": "$body.data[5].totalConnectors",
    "oldVal": 1,
    "newVal": 2
  },
  {
    "path": "$body.data[6].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data[6].connectorAvailabilityLabel",
    "oldVal": "0/1 Guns Available",
    "newVal": "0/2 Guns Available"
  },
  {
    "path": "$body.data[6].totalConnectors",
    "oldVal": 1,
    "newVal": 2
  },
  {
    "path": "$body.data[7].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data[7].connectorAvailabilityLabel",
    "oldVal": "0/1 Guns Available",
    "newVal": "0/2 Guns Available"
  },
  {
    "path": "$body.data[7].totalConnectors",
    "oldVal": 1,
    "newVal": 2
  },
  {
    "path": "$body.data[8].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data[8].connectorAvailabilityLabel",
    "oldVal": "0/1 Guns Available",
    "newVal": "0/2 Guns Available"
  },
  {
    "path": "$body.data[8].totalConnectors",
    "oldVal": 1,
    "newVal": 2
  }
]
```

### Group10 GET /data/ev/security/status (`GET /data/ev/security/status` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.emailVerified",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.hasMpin",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body.data.hasPassword",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.mpinSet",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.phoneVerified",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.twoFactorEnabled",
    "oldVal": "<MISSING>",
    "newVal": false
  }
]
```

### Group10 GET /data/ev/sessions/:id (`GET /data/ev/sessions/c1dead86-dab9-4ff8-a785-aec3a7fb053d` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.actions.canNavigate",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.actions.canRaiseTicket",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body.data.actions.canRate",
    "oldVal": true,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.actions.invoiceDownloadUrl",
    "oldVal": "<MISSING>",
    "newVal": "http://127.0.0.1:PORT/data/ev/invoices/booking/c1dead86-dab9-4ff8-a785-aec3a7fb053d/download"
  },
  {
    "path": "$body.data.actions.invoiceUrl",
    "oldVal": "<MISSING>",
    "newVal": "http://127.0.0.1:PORT/data/ev/invoices/booking/c1dead86-dab9-4ff8-a785-aec3a7fb053d"
  },
  {
    "path": "$body.data.actions.supportUrl",
    "oldVal": "<MISSING>",
    "newVal": "http://127.0.0.1:PORT/support/ticket?bookingId=c1dead86-dab9-4ff8-a785-aec3a7fb053d"
  },
  {
    "path": "$body.data.bookingCode",
    "oldVal": "BK-2026-330346",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargingDetails",
    "oldVal": {
      "avgPower": null,
      "avgPowerLabel": null,
      "durationLabel": "1min",
      "durationMinutes": 1,
      "efficiency": null,
      "efficiencyLabel": null,
      "energyDelivered": 0.972,
      "energyDeliveredLabel": "0.972 kWh",
      "finalBattery": null,
      "initialBattery": 0,
      "maxPower": null,
      "maxPowerLabel": null
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.displayBookingId",
    "oldVal": "<MISSING>",
    "newVal": "BK-2026-330346"
  },
  {
    "path": "$body.data.id",
    "oldVal": "<VOLATILE_ID:string>",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.invoice",
    "oldVal": "<MISSING>",
    "newVal": {
      "hasRefund": true,
      "invoiceId": "<VOLATILE_ID:string>",
      "lineItems": [
        {
          "label": "Energy Charges (0.97 kWh)",
          "value": "₹21.38"
        },
        {
          "label": "Session Charges",
          "value": "₹4.00"
        },
        {
          "label": "Convenience Fee",
          "value": "₹7.00"
        },
        {
          "label": "CGST (9%)",
          "value": "₹2.92"
        },
        {
          "label": "SGST (9%)",
          "value": "₹2.91"
        }
      ],
      "refundAmountLabel": "₹61.79",
      "refundNote": "Refunded to original payment method",
      "status": "refunded",
      "totalAmountLabel": "₹38.21"
    }
  },
  {
    "path": "$body.data.paymentDetails",
    "oldVal": {
      "actualAmount": 38.21,
      "actualAmountLabel": "₹38.21",
      "amountReserved": 100,
      "amountReservedLabel": "₹100.00",
      "currency": "INR",
      "gstAmount": 5.83,
      "gstLabel": "₹5.83",
      "gstPercent": 18,
      "paidFrom": "wallet",
      "refundedAmount": 61.79,
      "refundedLabel": "₹61.79"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.paymentStatus",
    "oldVal": {
      "amount": 38.21,
      "amountLabel": "₹38.21",
      "completed": false,
      "paidVia": "wallet",
      "status": "refunded"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.quickStats",
    "oldVal": "<MISSING>",
    "newVal": [
      {
        "label": "Duration",
        "unit": "min",
        "value": "1"
      },
      {
        "label": "Energy",
        "unit": "kWh",
        "value": "0.97"
      },
      {
        "label": "Amount",
        "unit": ".21",
        "value": "₹38"
      }
    ]
  },
  {
    "path": "$body.data.rating",
    "oldVal": 5,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.sessionDetails",
    "oldVal": "<MISSING>",
    "newVal": {
      "connectorName": "Gun 1",
      "connectorSummary": "Gun 1 • 120kW Fast Charge",
      "connectorType": "CCS2",
      "dateLabel": "8 Dec 2026",
      "endTime": "04:38 pm",
      "rateLabel": "₹22.00 / kWh",
      "startTime": "04:38 pm",
      "timeLabel": "04:38 pm - 04:38 pm"
    }
  },
  {
    "path": "$body.data.station.fullAddress",
    "oldVal": "Tonk Road, Sector 5, Jaipur, 302018",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.station.getDirectionUrl",
    "oldVal": "https://www.google.com/maps/dir/?api=1&destination=26.85,75.8",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.station.image",
    "oldVal": "https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=600&q=80",
    "newVal": "/uploads/stations/1790747503967-879520252.jpg"
  },
  {
    "path": "$body.data.station.lat",
    "oldVal": 26.85,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.station.lng",
    "oldVal": 75.8,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.station.rating",
    "oldVal": "<MISSING>",
    "newVal": 5
  },
  {
    "path": "$body.data.station.reviewCount",
    "oldVal": "<MISSING>",
    "newVal": 36
  },
  {
    "path": "$body.data.statusLabel",
    "oldVal": "COMPLETED",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.statusMessage",
    "oldVal": "Session Stopped: Wallet Budget Exhausted.",
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/ev/wallet/cards (`GET /data/ev/wallet/cards` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data",
    "oldVal": {
      "cards": []
    },
    "newVal": []
  }
]
```

### Group10 GET /data/ev/wallet/topups (`GET /data/ev/wallet/topups` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.data[2].gatewayRef",
    "oldVal": "pay_0a911f46b3d54454ae",
    "newVal": "pay_c4dafdb195194629be"
  }
]
```

### Group10 GET /data/finance/wallet (`GET /data/finance/wallet` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].description",
    "oldVal": "PayU payout transfer of ₹100 — ref: po_da3fe3b68f54478c8655",
    "newVal": "PayU payout transfer of ₹100 — ref: po_ad326f557f854e4e9016"
  },
  {
    "path": "$body[0].reference",
    "oldVal": "po_da3fe3b68f54478c8655",
    "newVal": "po_ad326f557f854e4e9016"
  },
  {
    "path": "$body[2].reference",
    "oldVal": "wtu3c92cd91c6064ae78291",
    "newVal": "wtu1e75f5b7c0654422a9af"
  },
  {
    "path": "$body[3].reference",
    "oldVal": "wtu0e94110d05bf4bc0b7b0",
    "newVal": "wtuf1d3dcaae5414b3a84af"
  }
]
```

### Group10 GET /data/land-owner/settlements (`GET /data/land-owner/settlements` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.cutoffDate",
    "oldVal": "2026-12-02T08:33:24.880Z",
    "newVal": "2026-12-02T08:33:24.879Z"
  }
]
```

### Group10 GET /data/marketing/notifications/reach (`GET /data/marketing/notifications/reach` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.recipients",
    "oldVal": 6,
    "newVal": 48
  }
]
```

### Group10 GET /data/operational-notifications (`GET /data/operational-notifications` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[1].category",
    "oldVal": "campaign",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].desc",
    "oldVal": "Station Owner (Aditya Jakhar) raised ticket #SO-TK-1796805197616: Owner parity ticket",
    "newVal": "Ticket #SO-TK-1796805197622 (Aditya Jakhar): Owner parity ticket"
  },
  {
    "path": "$body[1].isCampaign",
    "oldVal": true,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].message",
    "oldVal": "Station Owner (Aditya Jakhar) raised ticket #SO-TK-1796805197616: Owner parity ticket",
    "newVal": "Ticket #SO-TK-1796805197622 (Aditya Jakhar): Owner parity ticket"
  },
  {
    "path": "$body[1].route",
    "oldVal": "/notifications",
    "newVal": "/tickets"
  },
  {
    "path": "$body[2].category",
    "oldVal": "<MISSING>",
    "newVal": "campaign"
  },
  {
    "path": "$body[2].desc",
    "oldVal": "Ticket #SO-TK-1796805197616 (Aditya Jakhar): Owner parity ticket",
    "newVal": "Use code PARITYOWN95829 to get discount on your next charge!"
  },
  {
    "path": "$body[2].isCampaign",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body[2].message",
    "oldVal": "Ticket #SO-TK-1796805197616 (Aditya Jakhar): Owner parity ticket",
    "newVal": "Use code PARITYOWN95829 to get discount on your next charge!"
  },
  {
    "path": "$body[2].route",
    "oldVal": "/tickets",
    "newVal": "/notifications"
  },
  {
    "path": "$body[2].title",
    "oldVal": "Station Owner Support Ticket",
    "newVal": "🎉 New Special Offer: PARITYOWN95829"
  },
  {
    "path": "$body[2].type",
    "oldVal": "support_ticket",
    "newVal": "offer"
  },
  {
    "path": "$body[3].desc",
    "oldVal": "Ticket #be6fdd9e-f8d9-454d-b320-5df0a17f658e (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #6e8ebfd2-9269-4abf-ae95-616ad5ca9a99 (Harshit Saini): Charging Issue - Charger not starting"
  },
  {
    "path": "$body[3].message",
    "oldVal": "Ticket #be6fdd9e-f8d9-454d-b320-5df0a17f658e (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #6e8ebfd2-9269-4abf-ae95-616ad5ca9a99 (Harshit Saini): Charging Issue - Charger not starting"
  }
]
```

### Group10 GET /data/station-owner/dashboard/stats (`GET /data/station-owner/dashboard/stats` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.revenue",
    "oldVal": 11192.240000000002,
    "newVal": 11192.24
  },
  {
    "path": "$body.stationPerformance[1].commission",
    "oldVal": 5.1,
    "newVal": 9.3
  }
]
```

### Group10 GET /data/station-owner/notifications (`GET /data/station-owner/notifications` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].actionLabel",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].actionRef",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].description",
    "oldVal": "Testing stubbed FCM & notification dispatch",
    "newVal": "Use code PARITYOWN95829 to get discount on your next charge!"
  },
  {
    "path": "$body[0].message",
    "oldVal": "<MISSING>",
    "newVal": "Use code PARITYOWN95829 to get discount on your next charge!"
  },
  {
    "path": "$body[0].tenantId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].title",
    "oldVal": "Parity Push Broadcast",
    "newVal": "🎉 New Special Offer: PARITYOWN95829"
  },
  {
    "path": "$body[0].type",
    "oldVal": "Push",
    "newVal": "offer"
  },
  {
    "path": "$body[0].userId",
    "oldVal": "<MISSING>",
    "newVal": "OWN-613"
  },
  {
    "path": "$body[1].actionLabel",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].actionRef",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].message",
    "oldVal": "<MISSING>",
    "newVal": "Nitin Soni gave a 5-star review for Jigro 240kW EV Station."
  },
  {
    "path": "$body[1].tenantId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].userId",
    "oldVal": "<MISSING>",
    "newVal": "OWN-613"
  },
  {
    "path": "$body[2].actionLabel",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[2].actionRef",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[2].message",
    "oldVal": "<MISSING>",
    "newVal": "Nitin Soni gave a 5-star review for Jigro 240kW EV Station."
  },
  {
    "path": "$body[2].tenantId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[2].userId",
    "oldVal": "<MISSING>",
    "newVal": "OWN-613"
  },
  {
    "path": "$body[3].actionLabel",
    "oldVal": "<MISSING>",
    "newVal": "View Ticket"
  },
  {
    "path": "$body[3].actionRef",
    "oldVal": "<MISSING>",
    "newVal": "/help-support"
  },
  {
    "path": "$body[3].message",
    "oldVal": "<MISSING>",
    "newVal": "Support ticket #SO-TK-1796711072127 (Charger Fault - Twest etst) has been marked as Resolved by Support Admin."
  },
  {
    "path": "$body[3].tenantId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[3].userId",
    "oldVal": "<MISSING>",
    "newVal": "OWN-613"
  },
  {
    "path": "$body[4].actionLabel",
    "oldVal": "<MISSING>",
    "newVal": "View Ticket"
  },
  {
    "path": "$body[4].actionRef",
    "oldVal": "<MISSING>",
    "newVal": "/help-support"
  },
  {
    "path": "$body[4].message",
    "oldVal": "<MISSING>",
    "newVal": "Support ticket #SO-TK-1796708943516 (Charger Fault - Charger Fault) has been marked as Resolved by Support Admin."
  },
  {
    "path": "$body[4].tenantId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[4].userId",
    "oldVal": "<MISSING>",
    "newVal": "OWN-613"
  }
]
```

### Group10 GET /data/superadmin/approvals (`GET /data/superadmin/approvals` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body",
    "oldVal": {
      "genericApprovals": [],
      "refunds": [],
      "stations": [
        {
          "address": null,
          "adminCommissionType": "PERCENTAGE",
          "adminId": "ADM-304",
          "adminPerKwhRate": 0,
          "agreementReference": null,
          "availableSlots": 0,
          "changeRequestNote": null,
          "city": null,
          "closeTime": null,
          "cmsCommissionRate": 5,
          "connectorTypes": null,
          "contactNumber": null,
          "convenienceFee": 11,
          "convenienceFeeType": "fixed",
          "createdAt": "<VOLATILE:string>",
          "currency": "INR",
          "customAdminRate": 6,
          "customConvenienceFee": 11,
          "customConvenienceFeeBeneficiary": "superadmin",
          "customConvenienceFeeType": "fixed",
          "customGatewayRate": 1.4,
          "customSessionFee": 17,
          "customSessionFeeBeneficiary": "superadmin",
          "customSessionFeeType": "fixed",
          "customSuperAdminRate": 9,
          "facilities": null,
          "gstPercent": 18,
          "hasCustomCommission": true,
          "hasCustomConvenienceFee": true,
          "hasCustomSessionFee": true,
          "id": "<VOLATILE_ID:string>",
          "image": null,
          "isFastCharging": false,
          "isOpen": true,
          "landOwnerId": "LND-797074",
          "landOwnerType": "JAKHAR",
          "landRentAmount": 2.4,
          "landRentBasis": "PERCENT_REVENUE",
          "landRentCollectionRole": "AGENT",
          "lat": null,
          "lng": null,
          "maxPower": 0,
          "name": "Third Station",
          "openTime": null,
          "ownerId": "OWN-3618",
          "ownershipModel": "MODEL_C",
          "parkingFeePerHour": 20,
          "pincode": null,
          "platformCommission": 9,
          "priceAC": 12,
          "priceDC": 18,
          "pricePerUnit": 19,
          "rating": 0,
          "rejectionReason": null,
          "revenue": 0,
          "reviewCount": 0,
          "sacCode": "998714",
          "sector": null,
          "sessionFee": 17,
          "sessionFeeType": "fixed",
          "state": null,
          "stationOwnerShare": null,
          "stationOwnerType": "JAKHAR",
          "status": "pending",
          "superAdminCommissionType": "PERCENTAGE",
          "superAdminPerKwhRate": 0,
          "tariffPlanId": null,
          "tenantId": null,
          "totalChargers": 0,
          "totalSlots": 20,
          "updatedAt": "<VOLATILE:string>",
          "uptime": "<VOLATILE:number>"
        }
      ],
      "wallets": [
        {
          "amount": 100,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "PayU top-up initiated ₹100.00",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtu802221889bcc4c35a4d7",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up (PayU)",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "4ce3b644-4ac7-4334-9e3a-037fe0eb4503"
        },
        {
          "amount": 9999,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "PayU top-up initiated ₹9999.00",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtu9c3dc364e5164367bd6f",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up (PayU)",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "ea698f1d-09fe-430a-8874-6cb4c233ae54"
        },
        {
          "amount": 1000,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "PayU top-up initiated ₹1000.00",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtuba903dc3dc1c420db7e1",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up (PayU)",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "39484eae-67d2-4284-836e-535668cfd83e"
        },
        {
          "amount": 500,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "PayU top-up initiated ₹500.00",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtu1d9b195edd274481bdb0",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up (PayU)",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "39484eae-67d2-4284-836e-535668cfd83e"
        },
        {
          "amount": 10,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "PayU top-up initiated ₹10.00",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtu7e2e188bb4bd4f449b32",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up (PayU)",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "39484eae-67d2-4284-836e-535668cfd83e"
        },
        {
          "amount": 1000,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "PayU top-up initiated ₹1000.00",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtubdb6b839f93a44cfbf1a",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up (PayU)",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "39484eae-67d2-4284-836e-535668cfd83e"
        },
        {
          "amount": 1000,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "PayU top-up initiated ₹1000.00",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtu82813e3b93b24d26a48d",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up (PayU)",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "39484eae-67d2-4284-836e-535668cfd83e"
        },
        {
          "amount": 10,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "PayU top-up initiated ₹10.00",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtuc418230120d04c10995e",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up (PayU)",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "39484eae-67d2-4284-836e-535668cfd83e"
        },
        {
          "amount": 1,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "PayU top-up initiated ₹1.00",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtudf43cc5dc587415cb2db",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up (PayU)",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "39484eae-67d2-4284-836e-535668cfd83e"
        },
        {
          "amount": 1,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "PayU top-up initiated ₹1.00",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtuf28cbcbcca904fcabfd4",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up (PayU)",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "39484eae-67d2-4284-836e-535668cfd83e"
        },
        {
          "amount": 1,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "Wallet top-up via PayU (₹1.00)",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtu77619115cb4b4847add7",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "39484eae-67d2-4284-836e-535668cfd83e"
        },
        {
          "amount": 150,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "PayU top-up initiated ₹150.00",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": "PayU",
          "reference": "wtu0e94110d05bf4bc0b7b0",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up (PayU)",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "4d069cf8-3b5f-4457-9187-bbbaecc054c0"
        },
        {
          "amount": 120,
          "category": "topup",
          "createdAt": "<VOLATILE:string>",
          "description": "Wallet top-up via PayU (₹120.00)",
          "id": "<VOLATILE_ID:string>",
          "paymentMode": null,
          "reference": "wtu3c92cd91c6064ae78291",
          "status": "Pending",
          "tenantId": null,
          "title": "Wallet Top-Up",
          "type": "credit",
          "updatedAt": "<VOLATILE:string>",
          "userId": "4d069cf8-3b5f-4457-9187-bbbaecc054c0"
        }
      ]
    },
    "newVal": [
      {
        "address": null,
        "adminCommissionType": "PERCENTAGE",
        "adminId": "ADM-304",
        "adminPerKwhRate": 0,
        "agreementReference": null,
        "availableSlots": 0,
        "changeRequestNote": null,
        "city": null,
        "closeTime": null,
        "cmsCommissionRate": 5,
        "connectorTypes": null,
        "contactNumber": null,
        "convenienceFee": 11,
        "convenienceFeeType": "fixed",
        "createdAt": "<VOLATILE:string>",
        "currency": "INR",
        "customAdminRate": 6,
        "customConvenienceFee": 11,
        "customConvenienceFeeBeneficiary": "superadmin",
        "customConvenienceFeeType": "fixed",
        "customGatewayRate": 1.4,
        "customSessionFee": 17,
        "customSessionFeeBeneficiary": "superadmin",
        "customSessionFeeType": "fixed",
        "customSuperAdminRate": 9,
        "facilities": null,
        "gstPercent": 18,
        "hasCustomCommission": true,
        "hasCustomConvenienceFee": true,
        "hasCustomSessionFee": true,
        "id": "<VOLATILE_ID:string>",
        "image": null,
        "isFastCharging": false,
        "isOpen": true,
        "landOwnerId": "LND-797074",
        "landOwnerType": "JAKHAR",
        "landRentAmount": 2.4,
        "landRentBasis": "PERCENT_REVENUE",
        "landRentCollectionRole": "AGENT",
        "lat": null,
        "lng": null,
        "maxPower": 0,
        "name": "Third Station",
        "openTime": null,
        "ownerId": "OWN-3618",
        "ownershipModel": "MODEL_C",
        "parkingFeePerHour": 20,
        "pincode": null,
        "platformCommission": 9,
        "priceAC": 12,
        "priceDC": 18,
        "pricePerUnit": 19,
        "priority": "High",
        "rating": 0,
        "rejectionReason": null,
        "requestType": "station",
        "revenue": 0,
        "reviewCount": 0,
        "sacCode": "998714",
        "sector": null,
        "sessionFee": 17,
        "sessionFeeType": "fixed",
        "state": null,
        "stationOwnerShare": null,
        "stationOwnerType": "JAKHAR",
        "status": "pending",
        "submittedBy": "OWN-3618",
        "summary": "Station Onboarding: Third Station (null)",
        "superAdminCommissionType": "PERCENTAGE",
        "superAdminPerKwhRate": 0,
        "tariffPlanId": null,
        "tenantId": null,
        "totalChargers": 0,
        "totalSlots": 20,
        "updatedAt": "<VOLATILE:string>",
        "uptime": "<VOLATILE:number>"
      },
      {
        "amount": 150,
        "completedAt": null,
        "createdAt": "<VOLATILE:string>",
        "failureReason": null,
        "gatewayRef": "Not Found",
        "id": "<VOLATILE_ID:string>",
        "paymentGateway": "payu",
        "paymentMethod": "payu",
        "paymentMethodId": null,
        "paymentMethodLabel": "PayU",
        "priority": "Low",
        "requestType": "wallet",
        "status": "pending",
        "submittedBy": "Harshit Saini",
        "summary": "Wallet top-up of ₹150 via payu — Status: pending",
        "tenantId": null,
        "updatedAt": "<VOLATILE:string>",
        "upiId": null,
        "userId": "4d069cf8-3b5f-4457-9187-bbbaecc054c0",
        "walletTransactionId": null
      }
    ]
  }
]
```

### Group10 GET /data/superadmin/bookings (`GET /data/superadmin/bookings` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].accountType",
    "oldVal": "<MISSING>",
    "newVal": "Individual"
  },
  {
    "path": "$body[0].battery",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].batteryLevel",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].category",
    "oldVal": "<MISSING>",
    "newVal": "Individual"
  },
  {
    "path": "$body[0].chargePercent",
    "oldVal": 0,
    "newVal": 100
  },
  {
    "path": "$body[0].charger",
    "oldVal": "<MISSING>",
    "newVal": "CHG-240-01"
  },
  {
    "path": "$body[0].chargerCapacity",
    "oldVal": "<MISSING>",
    "newVal": "240 kW"
  },
  {
    "path": "$body[0].chargerLabel",
    "oldVal": "<MISSING>",
    "newVal": "CHG-240-01"
  },
  {
    "path": "$body[0].chargerType",
    "oldVal": "<MISSING>",
    "newVal": "DC (CCS2)"
  },
  {
    "path": "$body[0].connectorLabel",
    "oldVal": "<MISSING>",
    "newVal": "CCS2"
  },
  {
    "path": "$body[0].cost",
    "oldVal": "<MISSING>",
    "newVal": "₹32.38"
  },
  {
    "path": "$body[0].customer",
    "oldVal": "<MISSING>",
    "newVal": "Nitin Soni"
  },
  {
    "path": "$body[0].customerCategory",
    "oldVal": "<MISSING>",
    "newVal": "Individual"
  },
  {
    "path": "$body[0].customerEmail",
    "oldVal": null,
    "newVal": "nitin.soni@jigrotech.com"
  },
  {
    "path": "$body[0].customerPhone",
    "oldVal": null,
    "newVal": "7878026183"
  },
  {
    "path": "$body[0].date",
    "oldVal": "<MISSING>",
    "newVal": "2026-12-08"
  },
  {
    "path": "$body[0].durationMin",
    "oldVal": "<MISSING>",
    "newVal": 1
  },
  {
    "path": "$body[0].email",
    "oldVal": "<MISSING>",
    "newVal": "nitin.soni@jigrotech.com"
  },
  {
    "path": "$body[0].endSoc",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].endTimeFormatted",
    "oldVal": "08/12/2026, 16:38:16",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].energyKwh",
    "oldVal": "<MISSING>",
    "newVal": 0.972
  },
  {
    "path": "$body[0].gunId",
    "oldVal": "<MISSING>",
    "newVal": "GUN-1"
  },
  {
    "path": "$body[0].gunLabel",
    "oldVal": "<MISSING>",
    "newVal": "GUN-1"
  },
  {
    "path": "$body[0].loc",
    "oldVal": "Jigro 240kW EV Station",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].payment",
    "oldVal": {
      "amount": 61.79,
      "category": "refund",
      "createdAt": "<VOLATILE:string>",
      "description": "Charging session refund",
      "id": "<VOLATILE_ID:string>",
      "paymentMode": "Wallet",
      "reference": "c1dead86-dab9-4ff8-a785-aec3a7fb053d",
      "status": "Success",
      "tenantId": null,
      "title": "Session Refund",
      "type": "credit",
      "updatedAt": "<VOLATILE:string>",
      "userId": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].paymentMethodLabel",
    "oldVal": "<MISSING>",
    "newVal": "wallet"
  },
  {
    "path": "$body[0].paymentStatusLabel",
    "oldVal": "<MISSING>",
    "newVal": "refunded"
  },
  {
    "path": "$body[0].percentComplete",
    "oldVal": "<MISSING>",
    "newVal": 100
  },
  {
    "path": "$body[0].rate",
    "oldVal": "<MISSING>",
    "newVal": 22
  },
  {
    "path": "$body[0].reservedUntilFormatted",
    "oldVal": "08/12/2026, 16:48:01",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].slot",
    "oldVal": "<MISSING>",
    "newVal": "16:38 - 16:38"
  },
  {
    "path": "$body[0].speed",
    "oldVal": "<MISSING>",
    "newVal": "Fast"
  },
  {
    "path": "$body[0].startSoc",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body[0].startTimeFormatted",
    "oldVal": "08/12/2026, 16:38:02",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stopTime",
    "oldVal": "2026-12-08T11:08:16.599Z",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stopTimeFormatted",
    "oldVal": "08/12/2026, 16:38:16",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].tax",
    "oldVal": "<MISSING>",
    "newVal": "₹5.83"
  },
  {
    "path": "$body[0].totalAmount",
    "oldVal": "<MISSING>",
    "newVal": "38.21"
  },
  {
    "path": "$body[0].txnId",
    "oldVal": "<MISSING>",
    "newVal": "TXN-20261208-00083"
  },
  {
    "path": "$body[0].units",
    "oldVal": "<MISSING>",
    "newVal": "1.0 kWh"
  },
  {
    "path": "$body[0].user",
    "oldVal": {
      "aadhaarCard": null,
      "accountHolder": null,
      "accountName": null,
      "accountNumber": null,
      "accountType": "Individual",
      "address": null,
      "addressProof": null,
      "agreementAccepted": false,
      "altPhone": null,
      "assignedAdminId": null,
      "avatar": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c",
      "bankName": null,
      "biometricEnabled": false,
      "bookingEvents": true,
      "branchName": null,
      "businessName": null,
      "businessType": null,
      "cancelledCheque": null,
      "chargerFaults": true,
      "chargingEvents": true,
      "cinNumber": null,
      "city": null,
      "company": null,
      "contacts": null,
      "countryCode": "+91",
      "createdAt": "<VOLATILE:string>",
      "createdBy": null,
      "currentSessionId": "<VOLATILE:string>",
      "customerReviews": true,
      "defaultRentAmount": 0,
      "defaultRentBasis": "FIXED_MONTHLY",
      "defaultRentCollectionRole": "JAKHAR_COLLECTS",
      "department": null,
      "email": "nitin.soni@jigrotech.com",
      "fcmToken": "cXdzsTL-TAyPh467gyodfo:APA91bHNeJQSdYxCBeVp-2sIXOEYGDuAzyR3XSdSnQUQX1iD2KbdLtiBKm4K9f2ZrlV2OvU-FqZFytlpFZtgfD1yIVXmNqDN1BA44IRB_ZtyS2F2ciD9m0s",
      "gstCertificate": null,
      "gstin": null,
      "id": "<VOLATILE_ID:string>",
      "identityProof": null,
      "ifsc": null,
      "incorporationCertificate": null,
      "industryType": null,
      "is2FAEnabled": false,
      "isEmailVerified": false,
      "isMobileVerified": false,
      "lastLogin": "<VOLATILE:string>",
      "latitude": 26.8841123,
      "loginAlerts": true,
      "longitude": 75.7377099,
      "micrCode": null,
      "mobile": "7878026183",
      "mpin": null,
      "name": "Nitin Soni",
      "otp": null,
      "otpExpiresAt": null,
      "pan": null,
      "panCard": null,
      "password": null,
      "passwordUpdatedAt": null,
      "permissionsMatrix": null,
      "phone": "7878026183",
      "photo": null,
      "pincode": null,
      "referralCode": null,
      "remarks": null,
      "role": "EV_USER",
      "sessionTimeout": 1440,
      "settlementUpdates": true,
      "state": null,
      "status": "Active",
      "tenantId": 1,
      "tradeLicense": null,
      "updatedAt": "<VOLATILE:string>",
      "upiId": null,
      "vehicles": null,
      "walletBalance": "3364.81"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].userEmail",
    "oldVal": "<MISSING>",
    "newVal": "nitin.soni@jigrotech.com"
  },
  {
    "path": "$body[0].userPhone",
    "oldVal": "<MISSING>",
    "newVal": "7878026183"
  },
  {
    "path": "$body[0].userWallet",
    "oldVal": "<MISSING>",
    "newVal": "3364.81"
  },
  {
    "path": "$body[0].vehicle",
    "oldVal": {
      "batteryCapacity": "100-300 kWh",
      "brand": "Honda",
      "chargingType": "",
      "createdAt": "<VOLATILE:string>",
      "description": null,
      "id": "<VOLATILE_ID:string>",
      "image": null,
      "model": "QC1",
      "ownerName": "Nitin Soni",
      "range": 0,
      "status": "Active",
      "tenantId": null,
      "updatedAt": "<VOLATILE:string>",
      "userId": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17",
      "vehicleNumber": "RJ14SR1100",
      "vehicleType": "4-Wheeler"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].vehicleBatterySoC",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].vehicleNumber",
    "oldVal": "<MISSING>",
    "newVal": "RJ14SR1100"
  }
]
```

### Group10 GET /data/superadmin/chargers (`GET /data/superadmin/chargers` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].connectors",
    "oldVal": null,
    "newVal": [
      {
        "connectorId": 1,
        "connectorType": "CCS2",
        "gunNumber": 1,
        "maxPower": 240,
        "status": "Offline",
        "type": "CCS2"
      },
      {
        "connectorId": 2,
        "connectorType": "CCS2",
        "gunNumber": 2,
        "maxPower": 240,
        "status": "Offline",
        "type": "CCS2"
      }
    ]
  },
  {
    "path": "$body[0].current",
    "oldVal": "<MISSING>",
    "newVal": 32
  },
  {
    "path": "$body[0].isOnline",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body[0].power",
    "oldVal": 240,
    "newVal": 480
  },
  {
    "path": "$body[0].status",
    "oldVal": "offline",
    "newVal": "Offline"
  },
  {
    "path": "$body[0].temperature",
    "oldVal": "<MISSING>",
    "newVal": 45
  },
  {
    "path": "$body[0].voltage",
    "oldVal": "<MISSING>",
    "newVal": 230
  },
  {
    "path": "$body[1].connectors",
    "oldVal": null,
    "newVal": [
      {
        "connectorId": 1,
        "connectorType": "CCS2",
        "gunNumber": 1,
        "maxPower": 50,
        "status": "Available",
        "type": "CCS2"
      },
      {
        "connectorId": 2,
        "connectorType": "CCS2",
        "gunNumber": 2,
        "maxPower": 50,
        "status": "Available",
        "type": "CCS2"
      }
    ]
  },
  {
    "path": "$body[1].current",
    "oldVal": "<MISSING>",
    "newVal": 32
  },
  {
    "path": "$body[1].isOnline",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body[1].power",
    "oldVal": 50,
    "newVal": 100
  },
  {
    "path": "$body[1].temperature",
    "oldVal": "<MISSING>",
    "newVal": 45
  },
  {
    "path": "$body[1].voltage",
    "oldVal": "<MISSING>",
    "newVal": 230
  },
  {
    "path": "$body[2].connectors[0].gunNumber",
    "oldVal": "<MISSING>",
    "newVal": 1
  },
  {
    "path": "$body[2].connectors[1].gunNumber",
    "oldVal": "<MISSING>",
    "newVal": 2
  },
  {
    "path": "$body[2].current",
    "oldVal": "<MISSING>",
    "newVal": 32
  },
  {
    "path": "$body[2].isOnline",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body[2].status",
    "oldVal": "offline",
    "newVal": "Offline"
  },
  {
    "path": "$body[2].temperature",
    "oldVal": "<MISSING>",
    "newVal": 45
  },
  {
    "path": "$body[2].voltage",
    "oldVal": "<MISSING>",
    "newVal": 230
  },
  {
    "path": "$body[3].connectors",
    "oldVal": null,
    "newVal": [
      {
        "connectorId": 1,
        "connectorType": "CCS2",
        "gunNumber": 1,
        "maxPower": 60,
        "status": "Offline",
        "type": "CCS2"
      },
      {
        "connectorId": 2,
        "connectorType": "CCS2",
        "gunNumber": 2,
        "maxPower": 60,
        "status": "Offline",
        "type": "CCS2"
      }
    ]
  },
  {
    "path": "$body[3].current",
    "oldVal": "<MISSING>",
    "newVal": 32
  },
  {
    "path": "$body[3].isOnline",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body[3].power",
    "oldVal": 60,
    "newVal": 120
  },
  {
    "path": "$body[3].status",
    "oldVal": "active",
    "newVal": "Offline"
  },
  {
    "path": "$body[3].temperature",
    "oldVal": "<MISSING>",
    "newVal": 45
  },
  {
    "path": "$body[3].voltage",
    "oldVal": "<MISSING>",
    "newVal": 230
  }
]
```

### Group10 GET /data/superadmin/chargers/:id (`GET /data/superadmin/chargers/CP180` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.history",
    "oldVal": [
      {
        "cost": "₹480",
        "date": "2026-12-09T07:33:25.794Z",
        "duration": "45 min",
        "energy": "32 kWh",
        "id": "<VOLATILE_ID:string>",
        "status": "Completed",
        "user": "Rahul S."
      },
      {
        "cost": "₹225",
        "date": "2026-12-09T06:33:25.794Z",
        "duration": "20 min",
        "energy": "15 kWh",
        "id": "<VOLATILE_ID:string>",
        "status": "Completed",
        "user": "Amit K."
      },
      {
        "cost": "₹675",
        "date": "2026-12-09T04:33:25.794Z",
        "duration": "60 min",
        "energy": "45 kWh",
        "id": "<VOLATILE_ID:string>",
        "status": "Completed",
        "user": "Priya M."
      }
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.usage",
    "oldVal": [
      {
        "date": "2026-07-01",
        "energy": 240,
        "sessions": 12
      },
      {
        "date": "2026-07-02",
        "energy": 310,
        "sessions": 15
      },
      {
        "date": "2026-07-03",
        "energy": 205,
        "sessions": 10
      },
      {
        "date": "2026-07-04",
        "energy": 380,
        "sessions": 18
      },
      {
        "date": "2026-07-05",
        "energy": 290,
        "sessions": 14
      },
      {
        "date": "2026-07-06",
        "energy": 410,
        "sessions": 20
      },
      {
        "date": "2026-07-07",
        "energy": 150,
        "sessions": 8
      }
    ],
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/superadmin/dashboard/charts (`GET /data/superadmin/dashboard/charts` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.allBookings",
    "oldVal": "<MISSING>",
    "newVal": [
      {
        "Amount": "₹38.21",
        "BookingID": "BK-2026-330346",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹20.24",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "8/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹5.83",
        "Phone": "7878026183",
        "SessionID": "SES-2026-330346",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "04:38 pm",
        "TotalFee": "₹11.00",
        "TotalPrice": "₹32.38",
        "TotalUnitPrice": "₹21.38",
        "UnitPrice": "₹22.00",
        "Units": "0.97 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 1.4795784,
        "adminCommissionRate": 5,
        "commission": 20.2411134,
        "ownerCommission": 20.2411134,
        "ownerCommissionAmount": 20.2411134,
        "ownerCommissionRate": 79.35
      },
      {
        "Amount": "₹0.00",
        "BookingID": "BK-2026-905790",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹0.00",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "8/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹0.00",
        "Phone": "7878026183",
        "SessionID": "SES-2026-905790",
        "Station": "Jigro 240kW EV Station",
        "Status": "cancelled",
        "Time": "04:36 pm",
        "TotalFee": "₹0.00",
        "TotalPrice": "₹0.00",
        "TotalUnitPrice": "₹0.00",
        "UnitPrice": "₹22.00",
        "Units": "0.00 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 0,
        "adminCommissionRate": 5,
        "commission": 0,
        "ownerCommission": 0,
        "ownerCommissionAmount": 0,
        "ownerCommissionRate": 79.35
      },
      {
        "Amount": "₹164.40",
        "BookingID": "BK-2026-666416",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹122.63",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "8/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹25.08",
        "Phone": "7878026183",
        "SessionID": "SES-2026-666416",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "04:29 pm",
        "TotalFee": "₹11.00",
        "TotalPrice": "₹139.32",
        "TotalUnitPrice": "₹128.32",
        "UnitPrice": "₹22.00",
        "Units": "5.83 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 8.878992599999997,
        "adminCommissionRate": 5,
        "commission": 122.63026560000002,
        "ownerCommission": 122.63026560000002,
        "ownerCommissionAmount": 122.63026560000002,
        "ownerCommissionRate": 79.35
      },
      {
        "Amount": "₹214.90",
        "BookingID": "BK-2026-665091",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹163.61",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "8/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹32.78",
        "Phone": "7878026183",
        "SessionID": "SES-2026-665091",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:04 pm",
        "TotalFee": "₹11.00",
        "TotalPrice": "₹182.12",
        "TotalUnitPrice": "₹171.12",
        "UnitPrice": "₹22.00",
        "Units": "7.78 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 11.83967160000001,
        "adminCommissionRate": 5,
        "commission": 163.60683959999997,
        "ownerCommission": 163.60683959999997,
        "ownerCommissionAmount": 163.60683959999997,
        "ownerCommissionRate": 79.35
      },
      {
        "Amount": "₹113.94",
        "BookingID": "BK-2026-901307",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹81.69",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹17.38",
        "Phone": "7878026183",
        "SessionID": "SES-2026-901307",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "04:59 pm",
        "TotalFee": "₹11.00",
        "TotalPrice": "₹96.56",
        "TotalUnitPrice": "₹85.56",
        "UnitPrice": "₹22.00",
        "Units": "3.89 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 5.9198357999999995,
        "adminCommissionRate": 5,
        "commission": 81.6885468,
        "ownerCommission": 81.6885468,
        "ownerCommissionAmount": 81.6885468,
        "ownerCommissionRate": 79.35
      },
      {
        "Amount": "₹214.90",
        "BookingID": "BK-2026-442137",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹161.77",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹32.78",
        "Phone": "7878026183",
        "SessionID": "SES-2026-442137",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:58 pm",
        "TotalFee": "₹11.00",
        "TotalPrice": "₹182.12",
        "TotalUnitPrice": "₹171.12",
        "UnitPrice": "₹22.00",
        "Units": "7.78 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 10.096000000000002,
        "adminCommissionRate": 5,
        "commission": 161.77067,
        "ownerCommission": 161.77067,
        "ownerCommissionAmount": 161.77067,
        "ownerCommissionRate": 79.35
      },
      {
        "Amount": "₹113.94",
        "BookingID": "BK-2026-581721",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹80.77",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹17.38",
        "Phone": "7878026183",
        "SessionID": "SES-2026-581721",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:29 pm",
        "TotalFee": "₹11.00",
        "TotalPrice": "₹96.56",
        "TotalUnitPrice": "₹85.56",
        "UnitPrice": "₹22.00",
        "Units": "3.89 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 5.048000000000001,
        "adminCommissionRate": 5,
        "commission": 80.770462,
        "ownerCommission": 80.770462,
        "ownerCommissionAmount": 80.770462,
        "ownerCommissionRate": 79.35
      },
      {
        "Amount": "₹100.00",
        "BookingID": "BK-2026-587615",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹76.92",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹15.25",
        "Phone": "7878026183",
        "SessionID": "SES-2026-587615",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:27 pm",
        "TotalFee": "₹3.42",
        "TotalPrice": "₹84.75",
        "TotalUnitPrice": "₹81.32",
        "UnitPrice": "₹22.00",
        "Units": "3.89 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 4.798083120000001,
        "adminCommissionRate": 5,
        "commission": 76.91856316799999,
        "ownerCommission": 76.91856316799999,
        "ownerCommissionAmount": 76.91856316799999,
        "ownerCommissionRate": 79.35
      },
      {
        "Amount": "₹91.77",
        "BookingID": "BK-2026-516161",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹39.72",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹14.00",
        "Phone": "7878026183",
        "SessionID": "SES-2026-516161",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:24 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹77.77",
        "TotalUnitPrice": "₹42.77",
        "UnitPrice": "₹22.00",
        "Units": "1.94 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 2.5235000000000003,
        "adminCommissionRate": 5,
        "commission": 39.72432800000001,
        "ownerCommission": 39.72432800000001,
        "ownerCommissionAmount": 39.72432800000001,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹91.77",
        "BookingID": "BK-2026-311624",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹39.72",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹14.00",
        "Phone": "7878026183",
        "SessionID": "SES-2026-311624",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:23 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹77.77",
        "TotalUnitPrice": "₹42.77",
        "UnitPrice": "₹22.00",
        "Units": "1.94 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 2.5235000000000003,
        "adminCommissionRate": 5,
        "commission": 39.72432800000001,
        "ownerCommission": 39.72432800000001,
        "ownerCommissionAmount": 39.72432800000001,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹117.02",
        "BookingID": "BK-2026-301265",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹60.09",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹17.85",
        "Phone": "7878026183",
        "SessionID": "SES-2026-301265",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:22 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹99.17",
        "TotalUnitPrice": "₹64.17",
        "UnitPrice": "₹22.00",
        "Units": "2.92 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 3.7860000000000005,
        "adminCommissionRate": 5,
        "commission": 60.085927999999996,
        "ownerCommission": 60.085927999999996,
        "ownerCommissionAmount": 60.085927999999996,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹91.79",
        "BookingID": "BK-2026-808206",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹36.16",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹14.00",
        "Phone": "7878026183",
        "SessionID": "SES-2026-808206",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:21 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹77.79",
        "TotalUnitPrice": "₹42.79",
        "UnitPrice": "₹22.00",
        "Units": "1.95 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 2.5245,
        "adminCommissionRate": 5,
        "commission": 36.160056000000004,
        "ownerCommission": 36.160056000000004,
        "ownerCommissionAmount": 36.160056000000004,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹66.53",
        "BookingID": "BK-2026-364573",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹17.58",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹10.15",
        "Phone": "7878026183",
        "SessionID": "SES-2026-364573",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:20 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹56.38",
        "TotalUnitPrice": "₹21.38",
        "UnitPrice": "₹22.00",
        "Units": "0.97 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 1.2615,
        "adminCommissionRate": 5,
        "commission": 17.581472000000005,
        "ownerCommission": 17.581472000000005,
        "ownerCommissionAmount": 17.581472000000005,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹91.77",
        "BookingID": "BK-2026-404763",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹36.15",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹14.00",
        "Phone": "7878026183",
        "SessionID": "SES-2026-404763",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:19 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹77.77",
        "TotalUnitPrice": "₹42.77",
        "UnitPrice": "₹22.00",
        "Units": "1.94 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 2.5235000000000003,
        "adminCommissionRate": 5,
        "commission": 36.145888,
        "ownerCommission": 36.145888,
        "ownerCommissionAmount": 36.145888,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹91.79",
        "BookingID": "BK-2026-439119",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹40.75",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹14.00",
        "Phone": "7878026183",
        "SessionID": "SES-2026-439119",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:18 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹77.79",
        "TotalUnitPrice": "₹42.79",
        "UnitPrice": "₹22.00",
        "Units": "1.95 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 2.5245,
        "adminCommissionRate": 5,
        "commission": 40.75025600000001,
        "ownerCommission": 40.75025600000001,
        "ownerCommissionAmount": 40.75025600000001,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹91.77",
        "BookingID": "BK-2026-432438",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹40.73",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹14.00",
        "Phone": "7878026183",
        "SessionID": "SES-2026-432438",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:17 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹77.77",
        "TotalUnitPrice": "₹42.77",
        "UnitPrice": "₹22.00",
        "Units": "1.94 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 2.5235000000000003,
        "adminCommissionRate": 5,
        "commission": 40.733728000000006,
        "ownerCommission": 40.733728000000006,
        "ownerCommissionAmount": 40.733728000000006,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹109.08",
        "BookingID": "BK-2026-757520",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹55.04",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹16.64",
        "Phone": "7878026183",
        "SessionID": "SES-2026-757520",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:15 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹92.44",
        "TotalUnitPrice": "₹57.44",
        "UnitPrice": "₹22.00",
        "Units": "2.61 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 3.389000000000001,
        "adminCommissionRate": 5,
        "commission": 55.03871199999999,
        "ownerCommission": 55.03871199999999,
        "ownerCommissionAmount": 55.03871199999999,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹176.86",
        "BookingID": "BK-2026-334841",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹111.05",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹26.98",
        "Phone": "7878026183",
        "SessionID": "SES-2026-334841",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:14 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹149.88",
        "TotalUnitPrice": "₹114.88",
        "UnitPrice": "₹22.00",
        "Units": "5.22 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 6.778000000000002,
        "adminCommissionRate": 5,
        "commission": 111.05210400000001,
        "ownerCommission": 111.05210400000001,
        "ownerCommissionAmount": 111.05210400000001,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹210.77",
        "BookingID": "BK-2026-765500",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹145.52",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹32.15",
        "Phone": "7878026183",
        "SessionID": "SES-2026-765500",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:12 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹178.62",
        "TotalUnitPrice": "₹143.62",
        "UnitPrice": "₹22.00",
        "Units": "6.53 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 0,
        "adminCommissionRate": 0,
        "commission": 145.51518800000002,
        "ownerCommission": 145.51518800000002,
        "ownerCommissionAmount": 145.51518800000002,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹210.77",
        "BookingID": "BK-2026-313794",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹137.04",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹32.15",
        "Phone": "7878026183",
        "SessionID": "SES-2026-313794",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:11 pm",
        "TotalFee": "₹35.00",
        "TotalPrice": "₹178.62",
        "TotalUnitPrice": "₹143.62",
        "UnitPrice": "₹22.00",
        "Units": "6.53 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 8.473500000000001,
        "adminCommissionRate": 5,
        "commission": 137.04168800000002,
        "ownerCommission": 137.04168800000002,
        "ownerCommissionAmount": 137.04168800000002,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹480.26",
        "BookingID": "BK-2026-118366",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹310.42",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹73.26",
        "Phone": "7878026183",
        "SessionID": "SES-2026-118366",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "12:48 pm",
        "TotalFee": "₹33.00",
        "TotalPrice": "₹407.00",
        "TotalUnitPrice": "₹374.00",
        "UnitPrice": "₹22.00",
        "Units": "17.00 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 60.18,
        "adminCommissionRate": 5,
        "commission": 310.4182104,
        "ownerCommission": 310.4182104,
        "ownerCommissionAmount": 310.4182104,
        "ownerCommissionRate": 77.344
      },
      {
        "Amount": "₹476.72",
        "BookingID": "BK-2026-673726",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹363.87",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "7/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹72.72",
        "Phone": "7878026183",
        "SessionID": "SES-2026-673726",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "12:41 pm",
        "TotalFee": "₹30.00",
        "TotalPrice": "₹404.00",
        "TotalUnitPrice": "₹374.00",
        "UnitPrice": "₹22.00",
        "Units": "17.00 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 22.066000000000003,
        "adminCommissionRate": 5,
        "commission": 363.87140800000003,
        "ownerCommission": 363.87140800000003,
        "ownerCommissionAmount": 363.87140800000003,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹485.36",
        "BookingID": "BK-2026-573589",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹371.01",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "5/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹74.04",
        "Phone": "7878026183",
        "SessionID": "SES-2026-573589",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:13 pm",
        "TotalFee": "₹30.00",
        "TotalPrice": "₹411.32",
        "TotalUnitPrice": "₹381.32",
        "UnitPrice": "₹22.00",
        "Units": "17.33 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 22.498000000000005,
        "adminCommissionRate": 5,
        "commission": 371.011504,
        "ownerCommission": 371.011504,
        "ownerCommissionAmount": 371.011504,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹199.81",
        "BookingID": "BK-2026-239821",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹135.03",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "2/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹30.48",
        "Phone": "7878026183",
        "SessionID": "SES-2026-239821",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "02:33 pm",
        "TotalFee": "₹30.00",
        "TotalPrice": "₹169.33",
        "TotalUnitPrice": "₹139.33",
        "UnitPrice": "₹22.00",
        "Units": "6.33 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 8.220500000000001,
        "adminCommissionRate": 5,
        "commission": 135.032984,
        "ownerCommission": 135.032984,
        "ownerCommissionAmount": 135.032984,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹191.16",
        "BookingID": "BK-2026-962755",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹127.88",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "2/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹29.16",
        "Phone": "7878026183",
        "SessionID": "SES-2026-962755",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "12:15 pm",
        "TotalFee": "₹30.00",
        "TotalPrice": "₹162.00",
        "TotalUnitPrice": "₹132.00",
        "UnitPrice": "₹22.00",
        "Units": "6.00 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 7.788,
        "adminCommissionRate": 5,
        "commission": 127.884624,
        "ownerCommission": 127.884624,
        "ownerCommissionAmount": 127.884624,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹0.00",
        "BookingID": "BK-2026-390413",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹0.00",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "2/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹0.00",
        "Phone": "7878026183",
        "SessionID": "SES-2026-390413",
        "Station": "Jigro 240kW EV Station",
        "Status": "cancelled",
        "Time": "12:14 pm",
        "TotalFee": "₹0.00",
        "TotalPrice": "₹0.00",
        "TotalUnitPrice": "₹0.00",
        "UnitPrice": "₹22.00",
        "Units": "0.00 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 0,
        "adminCommissionRate": 5,
        "commission": 0,
        "ownerCommission": 0,
        "ownerCommissionAmount": 0,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹139.24",
        "BookingID": "BK-2026-699309",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹84.98",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "2/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹21.24",
        "Phone": "7878026183",
        "SessionID": "SES-2026-699309",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "12:10 pm",
        "TotalFee": "₹30.00",
        "TotalPrice": "₹118.00",
        "TotalUnitPrice": "₹88.00",
        "UnitPrice": "₹22.00",
        "Units": "4.00 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 5.192000000000001,
        "adminCommissionRate": 5,
        "commission": 84.977936,
        "ownerCommission": 84.977936,
        "ownerCommissionAmount": 84.977936,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹191.16",
        "BookingID": "BK-2026-923734",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹127.88",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "2/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹29.16",
        "Phone": "7878026183",
        "SessionID": "SES-2026-923734",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "12:04 pm",
        "TotalFee": "₹30.00",
        "TotalPrice": "₹162.00",
        "TotalUnitPrice": "₹132.00",
        "UnitPrice": "₹22.00",
        "Units": "6.00 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 7.788,
        "adminCommissionRate": 5,
        "commission": 127.884624,
        "ownerCommission": 127.884624,
        "ownerCommissionAmount": 127.884624,
        "ownerCommissionRate": 79.94
      },
      {
        "Amount": "₹51.92",
        "BookingID": "BK-2026-439138",
        "Charger": "CHG-240-01",
        "ChargerID": "CHG-240-01",
        "Commission": "₹42.91",
        "Customer": "Nitin Soni",
        "CustomerName": "Nitin Soni",
        "Date": "2/12/2026",
        "Email": "nitin.soni@jigrotech.com",
        "GST18": "₹7.92",
        "Phone": "7878026183",
        "SessionID": "SES-2026-439138",
        "Station": "Jigro 240kW EV Station",
        "Status": "completed",
        "Time": "12:03 pm",
        "TotalFee": "₹0.00",
        "TotalPrice": "₹44.00",
        "TotalUnitPrice": "₹44.00",
        "UnitPrice": "₹22.00",
        "Units": "2.00 kWh",
        "Vehicle": "Honda QC1 (RJ14SR1100)",
        "adminCommissionAmount": 0,
        "adminCommissionRate": 5,
        "commission": 42.906688,
        "ownerCommission": 42.906688,
        "ownerCommissionAmount": 0,
        "ownerCommissionRate": 79.94
      }
    ]
  },
  {
    "path": "$body.recentSessions",
    "oldVal": "<MISSING>",
    "newVal": [
      {
        "bookingCode": "BK-2026-330346",
        "connectorId": "1",
        "cost": 38.21,
        "createdAt": "<VOLATILE:string>",
        "customerName": "EV Driver",
        "energy": "0.97",
        "id": "<VOLATILE_ID:string>",
        "stationId": "STN-JIGRO-240",
        "stationName": "Jigro 240kW EV Station",
        "status": "completed",
        "vehicleModel": "Honda QC1",
        "vehiclePlate": "RJ14SR1100"
      },
      {
        "bookingCode": "BK-2026-905790",
        "connectorId": "1",
        "cost": 0,
        "createdAt": "<VOLATILE:string>",
        "customerName": "EV Driver",
        "energy": "0.00",
        "id": "<VOLATILE_ID:string>",
        "stationId": "STN-JIGRO-240",
        "stationName": "Jigro 240kW EV Station",
        "status": "cancelled",
        "vehicleModel": "Honda QC1",
        "vehiclePlate": "RJ14SR1100"
      },
      {
        "bookingCode": "BK-2026-666416",
        "connectorId": "1",
        "cost": 164.4,
        "createdAt": "<VOLATILE:string>",
        "customerName": "EV Driver",
        "energy": "5.83",
        "id": "<VOLATILE_ID:string>",
        "stationId": "STN-JIGRO-240",
        "stationName": "Jigro 240kW EV Station",
        "status": "completed",
        "vehicleModel": "Honda QC1",
        "vehiclePlate": "RJ14SR1100"
      },
      {
        "bookingCode": "BK-2026-665091",
        "connectorId": "1",
        "cost": 214.9,
        "createdAt": "<VOLATILE:string>",
        "customerName": "EV Driver",
        "energy": "7.78",
        "id": "<VOLATILE_ID:string>",
        "stationId": "STN-JIGRO-240",
        "stationName": "Jigro 240kW EV Station",
        "status": "completed",
        "vehicleModel": "Honda QC1",
        "vehiclePlate": "RJ14SR1100"
      },
      {
        "bookingCode": "BK-2026-901307",
        "connectorId": "1",
        "cost": 113.94,
        "createdAt": "<VOLATILE:string>",
        "customerName": "EV Driver",
        "energy": "3.89",
        "id": "<VOLATILE_ID:string>",
        "stationId": "STN-JIGRO-240",
        "stationName": "Jigro 240kW EV Station",
        "status": "completed",
        "vehicleModel": "Honda QC1",
        "vehiclePlate": "RJ14SR1100"
      },
      {
        "bookingCode": "BK-2026-442137",
        "connectorId": "1",
        "cost": 214.9,
        "createdAt": "<VOLATILE:string>",
        "customerName": "EV Driver",
        "energy": "7.78",
        "id": "<VOLATILE_ID:string>",
        "stationId": "STN-JIGRO-240",
        "stationName": "Jigro 240kW EV Station",
        "status": "completed",
        "vehicleModel": "Honda QC1",
        "vehiclePlate": "RJ14SR1100"
      }
    ]
  },
  {
    "path": "$body.topCities.length",
    "oldVal": 1,
    "newVal": 2
  },
  {
    "path": "$body.topCities[0].name",
    "oldVal": "India",
    "newVal": "Jaipur"
  },
  {
    "path": "$body.topCities[0].sessions",
    "oldVal": 27,
    "newVal": 29
  },
  {
    "path": "$body.topStations.length",
    "oldVal": 1,
    "newVal": 17
  },
  {
    "path": "$body.topStations[0].city",
    "oldVal": "<MISSING>",
    "newVal": "Jaipur"
  },
  {
    "path": "$body.topStations[0].color",
    "oldVal": "#16a34a",
    "newVal": "#2563eb"
  },
  {
    "path": "$body.topStations[0].name",
    "oldVal": "Station #STN-JIGRO-240",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body.topStations[0].sessions",
    "oldVal": 27,
    "newVal": 29
  },
  {
    "path": "$body.topStations[0].stationId",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body.topStations[0].stationName",
    "oldVal": "Station #STN-JIGRO-240",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body.topStations[0].status",
    "oldVal": "<MISSING>",
    "newVal": "approved"
  },
  {
    "path": "$body.userGrowthTrend",
    "oldVal": [
      {
        "month": "Jan",
        "val": 0
      },
      {
        "month": "Feb",
        "val": 0
      },
      {
        "month": "Mar",
        "val": 0
      },
      {
        "month": "Apr",
        "val": 0
      },
      {
        "month": "May",
        "val": 0
      },
      {
        "month": "Jun",
        "val": 0
      },
      {
        "month": "Jul",
        "val": 14
      },
      {
        "month": "Aug",
        "val": 3
      },
      {
        "month": "Sep",
        "val": 5
      },
      {
        "month": "Oct",
        "val": 21
      },
      {
        "month": "Nov",
        "val": 4
      },
      {
        "month": "Dec",
        "val": 1
      }
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.utilizationTrend",
    "oldVal": [
      {
        "time": "00-04",
        "val": 0
      },
      {
        "time": "04-08",
        "val": 0
      },
      {
        "time": "08-12",
        "val": 0
      },
      {
        "time": "12-16",
        "val": 100
      },
      {
        "time": "16-20",
        "val": 13
      },
      {
        "time": "20-24",
        "val": 0
      }
    ],
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/superadmin/dashboard/recent-activity (`GET /data/superadmin/dashboard/recent-activity` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].createdAt",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body[0].data",
    "oldVal": {
      "adminId": null,
      "assignedTo": "Super Admin",
      "attachment": null,
      "category": "Hardware",
      "chargerId": null,
      "contactEmail": null,
      "contactPhone": null,
      "createdAt": "<VOLATILE:string>",
      "description": "",
      "id": "<VOLATILE_ID:string>",
      "messages": [],
      "priority": "medium",
      "stationId": "STN-C-SCHEME",
      "status": "open",
      "subCategory": null,
      "subject": "Owner parity ticket",
      "tenantId": null,
      "transactionId": null,
      "updatedAt": "<VOLATILE:string>",
      "userId": "OWN_001"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].date",
    "oldVal": "2026-12-09T08:33:17.616Z",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].description",
    "oldVal": "Owner parity ticket",
    "newVal": "New support ticket #SO-TK-1796805197622 raised"
  },
  {
    "path": "$body[0].id",
    "oldVal": "<VOLATILE_ID:string>",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].title",
    "oldVal": "Ticket SO-TK-1796805197616 - open",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].type",
    "oldVal": "ticket",
    "newVal": "ticket_created"
  },
  {
    "path": "$body[1].createdAt",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body[1].data",
    "oldVal": {
      "adminId": null,
      "assignedTo": null,
      "attachment": null,
      "category": "Charging Issue",
      "chargerId": null,
      "contactEmail": null,
      "contactPhone": null,
      "createdAt": "<VOLATILE:string>",
      "description": "Parity support ticket test",
      "id": "<VOLATILE_ID:string>",
      "messages": [
        {
          "sender": "user",
          "text": "Parity support ticket test",
          "timestamp": "<VOLATILE:string>"
        },
        {
          "sender": "user",
          "text": "Parity reply text",
          "timestamp": "<VOLATILE:string>"
        }
      ],
      "priority": "medium",
      "stationId": null,
      "status": "open",
      "subCategory": "Charger not starting",
      "subject": "Charging Issue - Charger not starting",
      "tenantId": null,
      "transactionId": null,
      "updatedAt": "<VOLATILE:string>",
      "userId": "4d069cf8-3b5f-4457-9187-bbbaecc054c0"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].date",
    "oldVal": "2026-12-09T08:33:10.146Z",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].description",
    "oldVal": "Charging Issue - Charger not starting",
    "newVal": "New support ticket #6e8ebfd2-9269-4abf-ae95-616ad5ca9a99 raised"
  },
  {
    "path": "$body[1].id",
    "oldVal": "<VOLATILE_ID:string>",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].title",
    "oldVal": "Ticket be6fdd9e-f8d9-454d-b320-5df0a17f658e - open",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].type",
    "oldVal": "ticket",
    "newVal": "ticket_created"
  },
  {
    "path": "$body[2].createdAt",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body[2].data",
    "oldVal": {
      "actualAmount": 38.21,
      "adminCommissionAmount": 1.4795784,
      "adminCommissionRate": 5,
      "adminId": "AD_001",
      "amount": 100,
      "amountReserved": 100,
      "avgPower": null,
      "bookingCode": "BK-2026-330346",
      "cancelReason": null,
      "cancelRemarks": null,
      "chargePercent": 0,
      "chargerId": "CHG-240-01",
      "chargingType": null,
      "commissionGstRate": 18,
      "confirmedAt": "2026-12-08T11:08:01.858Z",
      "connectorId": "1",
      "connectorName": "Jigro 240kW Dual Gun DC Charger",
      "connectorType": "\"CCS2\"",
      "convenienceFee": 7,
      "createdAt": "<VOLATILE:string>",
      "currentCost": 38.21311999999985,
      "currentPower": null,
      "customerEmail": null,
      "customerName": null,
      "customerPhone": null,
      "durationMinutes": 1,
      "efficiency": null,
      "endTime": "2026-12-08T11:08:16.599Z",
      "energy": 0.972,
      "energyCharge": 21.38,
      "estimatedStayMinutes": 60,
      "finalBattery": null,
      "finalMeterReceived": true,
      "financialSnapshot": "{\"units\":0.972,\"rate\":22,\"energySubtotal\":21.38135593220339,\"sessionFee\":4,\"convenienceFee\":7,\"grandTotal\":38.21,\"ownershipModel\":\"MODEL_C\",\"superAdminCommission\":15.8129912,\"adminCommission\":1.4795784,\"landOwnerCommission\":0,\"gatewayFee\":0.676317,\"ownerCommission\":20.2411134,\"landRentCut\":0,\"superAdminRate\":11,\"superAdminCommissionType\":\"PER_KWH\",\"superAdminPerKwhRate\":2.47,\"adminShareRate\":5,\"adminCommissionType\":\"PER_KWH\",\"adminPerKwhRate\":1.29,\"gatewayRate\":1.5,\"timestamp\":\"2026-12-08T11:08:01.859Z\",\"financialStatus\":\"SETTLED\"}",
      "financialStatus": "SETTLED",
      "gatewayFeeAmount": 0.676317,
      "gatewayRate": 1.5,
      "gstAmount": 5.83,
      "gstPercent": 18,
      "id": "<VOLATILE_ID:string>",
      "initialBattery": 0,
      "isLive": false,
      "isPaused": false,
      "landOwnerCommissionAmount": 0,
      "limitAmount": 100,
      "limitKwh": 3.35,
      "linkedTxDbId": 423,
      "maxPower": null,
      "ownerCommissionAmount": 20.2411134,
      "ownerCommissionRate": 79.35,
      "ownerId": "OWN-613",
      "paidFrom": "wallet",
      "paymentMethod": null,
      "paymentStatus": "refunded",
      "power": 240,
      "ratePerKwh": 22,
      "rating": 5,
      "refundedAmount": 61.79,
      "reservedUntil": "2026-12-08T11:18:01.858Z",
      "reversed": false,
      "sessionCharge": 4,
      "slotDate": null,
      "slotTime": null,
      "startTime": "2026-12-08T11:08:02.427Z",
      "stationId": "STN-JIGRO-240",
      "status": "completed",
      "superAdminCommissionAmount": 15.8129912,
      "superAdminCommissionRate": 11,
      "tenantId": null,
      "transactionId": "TXN-20261208-00083",
      "updatedAt": "<VOLATILE:string>",
      "userId": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17",
      "vehicleId": "f99bb411-08fa-4778-bda3-39b20ca1ed78",
      "vehicleModel": "Honda QC1",
      "vehiclePlate": "RJ14SR1100"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].date",
    "oldVal": "2026-12-08T11:08:01.859Z",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].description",
    "oldVal": "Booking amount: 38.21",
    "newVal": "Wallet recharged ₹120 by Harshit Saini"
  },
  {
    "path": "$body[2].id",
    "oldVal": "<VOLATILE_ID:string>",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].title",
    "oldVal": "New Booking c1dead86-dab9-4ff8-a785-aec3a7fb053d",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].type",
    "oldVal": "booking",
    "newVal": "wallet_recharge"
  },
  {
    "path": "$body[3].createdAt",
    "oldVal": "<MISSING>",
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body[3].data",
    "oldVal": {
      "actualAmount": 0,
      "adminCommissionAmount": 0,
      "adminCommissionRate": 5,
      "adminId": "AD_001",
      "amount": 100,
      "amountReserved": 100,
      "avgPower": null,
      "bookingCode": "BK-2026-905790",
      "cancelReason": null,
      "cancelRemarks": null,
      "chargePercent": 0,
      "chargerId": "CHG-240-01",
      "chargingType": null,
      "commissionGstRate": 18,
      "confirmedAt": "2026-12-08T11:06:54.818Z",
      "connectorId": "1",
      "connectorName": "Jigro 240kW Dual Gun DC Charger",
      "connectorType": "\"CCS2\"",
      "convenienceFee": 0,
      "createdAt": "<VOLATILE:string>",
      "currentCost": 0,
      "currentPower": null,
      "customerEmail": null,
      "customerName": null,
      "customerPhone": null,
      "durationMinutes": 1,
      "efficiency": null,
      "endTime": "2026-12-08T11:07:38.951Z",
      "energy": 0,
      "energyCharge": 0,
      "estimatedStayMinutes": 60,
      "finalBattery": null,
      "finalMeterReceived": true,
      "financialSnapshot": "{\"units\":0,\"rate\":22,\"energySubtotal\":0,\"sessionFee\":0,\"convenienceFee\":0,\"grandTotal\":0,\"ownershipModel\":\"MODEL_C\",\"superAdminCommission\":0,\"adminCommission\":0,\"landOwnerCommission\":0,\"gatewayFee\":0,\"ownerCommission\":0,\"landRentCut\":0,\"superAdminRate\":11,\"superAdminCommissionType\":\"PER_KWH\",\"superAdminPerKwhRate\":2.47,\"adminShareRate\":5,\"adminCommissionType\":\"PER_KWH\",\"adminPerKwhRate\":1.29,\"gatewayRate\":1.5,\"timestamp\":\"2026-12-08T11:06:54.819Z\",\"financialStatus\":\"NEEDS_REVIEW\",\"reviewReason\":\"Zero meter session finalized via fallback\"}",
      "financialStatus": "NEEDS_REVIEW",
      "gatewayFeeAmount": 0,
      "gatewayRate": 1.5,
      "gstAmount": 0,
      "gstPercent": 18,
      "id": "<VOLATILE_ID:string>",
      "initialBattery": 0,
      "isLive": false,
      "isPaused": false,
      "landOwnerCommissionAmount": 0,
      "limitAmount": 100,
      "limitKwh": 3.35,
      "linkedTxDbId": 422,
      "maxPower": null,
      "ownerCommissionAmount": 0,
      "ownerCommissionRate": 79.35,
      "ownerId": "OWN-613",
      "paidFrom": "wallet",
      "paymentMethod": null,
      "paymentStatus": "refunded",
      "power": 240,
      "ratePerKwh": 22,
      "rating": 5,
      "refundedAmount": 100,
      "reservedUntil": "2026-12-08T11:16:54.818Z",
      "reversed": false,
      "sessionCharge": 0,
      "slotDate": null,
      "slotTime": null,
      "startTime": "2026-12-08T11:06:55.490Z",
      "stationId": "STN-JIGRO-240",
      "status": "cancelled",
      "superAdminCommissionAmount": 0,
      "superAdminCommissionRate": 11,
      "tenantId": null,
      "transactionId": "TXN-20261208-00082",
      "updatedAt": "<VOLATILE:string>",
      "userId": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17",
      "vehicleId": "f99bb411-08fa-4778-bda3-39b20ca1ed78",
      "vehicleModel": "Honda QC1",
      "vehiclePlate": "RJ14SR1100"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[3].date",
    "oldVal": "2026-12-08T11:06:54.819Z",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[3].description",
    "oldVal": "Booking amount: 0",
    "newVal": "Wallet recharged ₹150 by Harshit Saini"
  },
  {
    "path": "$body[3].id",
    "oldVal": "<VOLATILE_ID:string>",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[3].title",
    "oldVal": "New Booking 44742fb7-1f56-4a4b-8769-3d5c842ffd19",
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/superadmin/dashboard/stats (`GET /data/superadmin/dashboard/stats` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.adminCommission",
    "oldVal": "<MISSING>",
    "newVal": 223.22
  },
  {
    "path": "$body.chargingRevenue",
    "oldVal": 4622.4,
    "newVal": 4617.61
  },
  {
    "path": "$body.configuredUnitRate",
    "oldVal": "<MISSING>",
    "newVal": 18.03
  },
  {
    "path": "$body.gatewayFee",
    "oldVal": "<MISSING>",
    "newVal": 104.44
  },
  {
    "path": "$body.govtEnergyCost",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.ownerCommission",
    "oldVal": "<MISSING>",
    "newVal": 3035.32
  },
  {
    "path": "$body.platformEarnings",
    "oldVal": "<MISSING>",
    "newVal": 1222.28
  },
  {
    "path": "$body.revenue",
    "oldVal": 4622.4,
    "newVal": 4617.61
  },
  {
    "path": "$body.superAdminCommission",
    "oldVal": "<MISSING>",
    "newVal": 1222.28
  },
  {
    "path": "$body.totalCommission",
    "oldVal": "<MISSING>",
    "newVal": 223.22
  },
  {
    "path": "$body.totalRevenue",
    "oldVal": 4622.4,
    "newVal": 4617.61
  }
]
```

### Group10 GET /data/superadmin/finance/revenue (`GET /data/superadmin/finance/revenue` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.adminCommission",
    "oldVal": "<MISSING>",
    "newVal": 1587.65
  },
  {
    "path": "$body.allStationsList",
    "oldVal": "<MISSING>",
    "newVal": [
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Jaipur Superfast 18 EV Station",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Jigro 240kW EV Station",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Darryl Wood",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Vaishali Eco Charge Hub",
        "revenue": 0
      },
      {
        "city": null,
        "id": "<VOLATILE_ID:string>",
        "name": "LandOwner Test Station",
        "revenue": 0
      },
      {
        "city": null,
        "id": "<VOLATILE_ID:string>",
        "name": "Third Station",
        "revenue": 0
      },
      {
        "city": null,
        "id": "<VOLATILE_ID:string>",
        "name": "Admin Test Station",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Raja Park Quick EV Station",
        "revenue": 0
      },
      {
        "city": null,
        "id": "<VOLATILE_ID:string>",
        "name": "StationOwner Test Station",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Amer Fort View AC EV Charger",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Jigro Single 240kW Station",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Tonk Road Hyper Fast EV Station",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "C-Scheme Central EV Hub",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Ajmer Highway EV Express Station",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Cleo Jensen",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Sindhi Camp Central EV Station",
        "revenue": 0
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "200 Feet Bypass EV Charging Hub",
        "revenue": 0
      }
    ]
  },
  {
    "path": "$body.city[0].revenue",
    "oldVal": 49602.130000000034,
    "newVal": 70840.42584
  },
  {
    "path": "$body.city[1].revenue",
    "oldVal": 30038.74999999999,
    "newVal": 22977.309999999998
  },
  {
    "path": "$body.gatewayFee",
    "oldVal": "<MISSING>",
    "newVal": 1573.11
  },
  {
    "path": "$body.govtCost",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.kpis.daily",
    "oldVal": 0,
    "newVal": 3127
  },
  {
    "path": "$body.kpis.weekly",
    "oldVal": 4044.13,
    "newVal": 3358.96
  },
  {
    "path": "$body.kpis.yearly",
    "oldVal": 79640.88000000002,
    "newVal": 93817.73583999995
  },
  {
    "path": "$body.ownerCommission",
    "oldVal": "<MISSING>",
    "newVal": 46991.56
  },
  {
    "path": "$body.platformEarnings",
    "oldVal": "<MISSING>",
    "newVal": 17050.55
  },
  {
    "path": "$body.station.length",
    "oldVal": 5,
    "newVal": 20
  },
  {
    "path": "$body.station[0].revenue",
    "oldVal": 19922.49,
    "newVal": 33433.39
  },
  {
    "path": "$body.station[1].revenue",
    "oldVal": 11928.219999999998,
    "newVal": 12628.219999999998
  },
  {
    "path": "$body.station[2].revenue",
    "oldVal": 11897.94,
    "newVal": 12416.500000000002
  },
  {
    "path": "$body.station[3].revenue",
    "oldVal": 11192.240000000002,
    "newVal": 11692.240000000002
  },
  {
    "path": "$body.station[4].revenue",
    "oldVal": 10000,
    "newVal": 6741.715839999998
  },
  {
    "path": "$body.station[4].station",
    "oldVal": "LandOwner Test Station",
    "newVal": "Jaipur Superfast 18 EV Station"
  },
  {
    "path": "$body.superAdminCommission",
    "oldVal": "<MISSING>",
    "newVal": 17050.55
  },
  {
    "path": "$body.totalCommission",
    "oldVal": "<MISSING>",
    "newVal": 1587.65
  },
  {
    "path": "$body.trend.length",
    "oldVal": 12,
    "newVal": 7
  },
  {
    "path": "$body.trend[0].label",
    "oldVal": "Jan",
    "newVal": "Dec 03"
  },
  {
    "path": "$body.trend[1].label",
    "oldVal": "Feb",
    "newVal": "Dec 04"
  },
  {
    "path": "$body.trend[2].label",
    "oldVal": "Mar",
    "newVal": "Dec 05"
  },
  {
    "path": "$body.trend[2].revenue",
    "oldVal": 0,
    "newVal": 485.36
  }
]
```

### Group10 GET /data/superadmin/finance/wallet (`GET /data/superadmin/finance/wallet` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[0].description",
    "oldVal": "PayU payout transfer of ₹100 — ref: po_da3fe3b68f54478c8655",
    "newVal": "PayU payout transfer of ₹100 — ref: po_ad326f557f854e4e9016"
  },
  {
    "path": "$body[0].email",
    "oldVal": "<MISSING>",
    "newVal": "harshit.saini@jigrotech.com"
  },
  {
    "path": "$body[0].phone",
    "oldVal": "<MISSING>",
    "newVal": "--"
  },
  {
    "path": "$body[0].reference",
    "oldVal": "po_da3fe3b68f54478c8655",
    "newVal": "po_ad326f557f854e4e9016"
  },
  {
    "path": "$body[0].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[1].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[1].email",
    "oldVal": "<MISSING>",
    "newVal": "harshit.saini@jigrotech.com"
  },
  {
    "path": "$body[1].phone",
    "oldVal": "<MISSING>",
    "newVal": "--"
  },
  {
    "path": "$body[1].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[2].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[2].email",
    "oldVal": "<MISSING>",
    "newVal": "harshit.saini@jigrotech.com"
  },
  {
    "path": "$body[2].phone",
    "oldVal": "<MISSING>",
    "newVal": "--"
  },
  {
    "path": "$body[2].reference",
    "oldVal": "wtu3c92cd91c6064ae78291",
    "newVal": "wtu1e75f5b7c0654422a9af"
  },
  {
    "path": "$body[2].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[3].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[3].email",
    "oldVal": "<MISSING>",
    "newVal": "harshit.saini@jigrotech.com"
  },
  {
    "path": "$body[3].phone",
    "oldVal": "<MISSING>",
    "newVal": "--"
  },
  {
    "path": "$body[3].reference",
    "oldVal": "wtu0e94110d05bf4bc0b7b0",
    "newVal": "wtuf1d3dcaae5414b3a84af"
  },
  {
    "path": "$body[3].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[4].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[4].email",
    "oldVal": "<MISSING>",
    "newVal": "harshit.saini@jigrotech.com"
  },
  {
    "path": "$body[4].phone",
    "oldVal": "<MISSING>",
    "newVal": "--"
  },
  {
    "path": "$body[4].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[5].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[5].email",
    "oldVal": "<MISSING>",
    "newVal": "nitin.soni@jigrotech.com"
  },
  {
    "path": "$body[5].phone",
    "oldVal": "<MISSING>",
    "newVal": "7878026183"
  },
  {
    "path": "$body[5].station",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body[5].stationId",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body[5].stationName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body[5].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  }
]
```

### Group10 GET /data/superadmin/marketing/notifications/reach (`GET /data/superadmin/marketing/notifications/reach` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.recipients",
    "oldVal": 6,
    "newVal": 48
  }
]
```

### Group10 GET /data/superadmin/operational-notifications (`GET /data/superadmin/operational-notifications` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[1].category",
    "oldVal": "campaign",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].desc",
    "oldVal": "Station Owner (Aditya Jakhar) raised ticket #SO-TK-1796805197616: Owner parity ticket",
    "newVal": "Ticket #SO-TK-1796805197622 (Aditya Jakhar): Owner parity ticket"
  },
  {
    "path": "$body[1].isCampaign",
    "oldVal": true,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].message",
    "oldVal": "Station Owner (Aditya Jakhar) raised ticket #SO-TK-1796805197616: Owner parity ticket",
    "newVal": "Ticket #SO-TK-1796805197622 (Aditya Jakhar): Owner parity ticket"
  },
  {
    "path": "$body[1].route",
    "oldVal": "/notifications",
    "newVal": "/tickets"
  },
  {
    "path": "$body[2].category",
    "oldVal": "<MISSING>",
    "newVal": "campaign"
  },
  {
    "path": "$body[2].desc",
    "oldVal": "Ticket #SO-TK-1796805197616 (Aditya Jakhar): Owner parity ticket",
    "newVal": "Use code PARITYOWN95829 to get discount on your next charge!"
  },
  {
    "path": "$body[2].isCampaign",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body[2].message",
    "oldVal": "Ticket #SO-TK-1796805197616 (Aditya Jakhar): Owner parity ticket",
    "newVal": "Use code PARITYOWN95829 to get discount on your next charge!"
  },
  {
    "path": "$body[2].route",
    "oldVal": "/tickets",
    "newVal": "/notifications"
  },
  {
    "path": "$body[2].title",
    "oldVal": "Station Owner Support Ticket",
    "newVal": "🎉 New Special Offer: PARITYOWN95829"
  },
  {
    "path": "$body[2].type",
    "oldVal": "support_ticket",
    "newVal": "offer"
  },
  {
    "path": "$body[3].desc",
    "oldVal": "Ticket #be6fdd9e-f8d9-454d-b320-5df0a17f658e (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #6e8ebfd2-9269-4abf-ae95-616ad5ca9a99 (Harshit Saini): Charging Issue - Charger not starting"
  },
  {
    "path": "$body[3].message",
    "oldVal": "Ticket #be6fdd9e-f8d9-454d-b320-5df0a17f658e (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #6e8ebfd2-9269-4abf-ae95-616ad5ca9a99 (Harshit Saini): Charging Issue - Charger not starting"
  }
]
```

### Group10 GET /data/superadmin/refunds (`GET /data/superadmin/refunds` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[0].email",
    "oldVal": "<MISSING>",
    "newVal": "nitin.soni@jigrotech.com"
  },
  {
    "path": "$body[0].expectedRefundTime",
    "oldVal": "<MISSING>",
    "newVal": "Instant (Wallet)"
  },
  {
    "path": "$body[0].phone",
    "oldVal": "<MISSING>",
    "newVal": "7878026183"
  },
  {
    "path": "$body[0].refundMethod",
    "oldVal": "<MISSING>",
    "newVal": "Wallet"
  },
  {
    "path": "$body[0].stationCode",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body[0].stationName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body[0].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[1].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[1].email",
    "oldVal": "<MISSING>",
    "newVal": "nitin.soni@jigrotech.com"
  },
  {
    "path": "$body[1].expectedRefundTime",
    "oldVal": "<MISSING>",
    "newVal": "Instant (Wallet)"
  },
  {
    "path": "$body[1].phone",
    "oldVal": "<MISSING>",
    "newVal": "7878026183"
  },
  {
    "path": "$body[1].refundMethod",
    "oldVal": "<MISSING>",
    "newVal": "Wallet"
  },
  {
    "path": "$body[1].stationCode",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body[1].stationName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body[1].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[2].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[2].email",
    "oldVal": "<MISSING>",
    "newVal": "nitin.soni@jigrotech.com"
  },
  {
    "path": "$body[2].expectedRefundTime",
    "oldVal": "<MISSING>",
    "newVal": "Instant (Wallet)"
  },
  {
    "path": "$body[2].phone",
    "oldVal": "<MISSING>",
    "newVal": "7878026183"
  },
  {
    "path": "$body[2].refundMethod",
    "oldVal": "<MISSING>",
    "newVal": "Wallet"
  },
  {
    "path": "$body[2].stationCode",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body[2].stationName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body[2].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[3].avatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  },
  {
    "path": "$body[3].email",
    "oldVal": "<MISSING>",
    "newVal": "nitin.soni@jigrotech.com"
  },
  {
    "path": "$body[3].expectedRefundTime",
    "oldVal": "<MISSING>",
    "newVal": "Instant (Wallet)"
  },
  {
    "path": "$body[3].phone",
    "oldVal": "<MISSING>",
    "newVal": "7878026183"
  },
  {
    "path": "$body[3].refundMethod",
    "oldVal": "<MISSING>",
    "newVal": "Wallet"
  },
  {
    "path": "$body[3].stationCode",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body[3].stationName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body[3].userAvatar",
    "oldVal": "<MISSING>",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c"
  }
]
```

### Group10 GET /data/superadmin/settings/activity-logs (`GET /data/superadmin/settings/activity-logs` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].activity",
    "oldVal": "Profile Updated",
    "newVal": "Profile Updates"
  },
  {
    "path": "$body[0].date",
    "oldVal": "2026-12-09T08:33:10.326Z",
    "newVal": "2026-12-09T08:33:10.285Z"
  },
  {
    "path": "$body[0].details",
    "oldVal": "Account information updated",
    "newVal": "Profile Updated: Account information updated"
  },
  {
    "path": "$body[0].icon",
    "oldVal": "Pencil",
    "newVal": "ShieldCheck"
  },
  {
    "path": "$body[0].iconColor",
    "oldVal": "bg-blue-50 text-blue-600",
    "newVal": "bg-emerald-50 text-[#1da039]"
  },
  {
    "path": "$body[0].type",
    "oldVal": "Profile Updates",
    "newVal": "PROFILE"
  }
]
```

### Group10 GET /data/superadmin/settings/profile (`GET /data/superadmin/settings/profile` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.profile.activeSessions",
    "oldVal": "<MISSING>",
    "newVal": [
      {
        "date": "Dec 09, 2026",
        "device": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWeb",
        "id": "<VOLATILE_ID:string>",
        "ip": "::1",
        "isCurrent": true,
        "location": "Platform Network",
        "status": "Active",
        "time": "10:48 am"
      },
      {
        "date": "Dec 08, 2026",
        "device": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWeb",
        "id": "<VOLATILE_ID:string>",
        "ip": "::1",
        "isCurrent": false,
        "location": "Platform Network",
        "status": "Active",
        "time": "06:00 pm"
      },
      {
        "date": "Dec 08, 2026",
        "device": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWeb",
        "id": "<VOLATILE_ID:string>",
        "ip": "::1",
        "isCurrent": false,
        "location": "Platform Network",
        "status": "Active",
        "time": "12:55 pm"
      },
      {
        "date": "Dec 08, 2026",
        "device": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWeb",
        "id": "<VOLATILE_ID:string>",
        "ip": "::1",
        "isCurrent": false,
        "location": "Platform Network",
        "status": "Active",
        "time": "11:04 am"
      },
      {
        "date": "Dec 07, 2026",
        "device": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWeb",
        "id": "<VOLATILE_ID:string>",
        "ip": "::1",
        "isCurrent": false,
        "location": "Platform Network",
        "status": "Active",
        "time": "04:57 pm"
      }
    ]
  },
  {
    "path": "$body.profile.assignedOwners",
    "oldVal": "<MISSING>",
    "newVal": []
  },
  {
    "path": "$body.profile.assignedStations",
    "oldVal": "<MISSING>",
    "newVal": []
  },
  {
    "path": "$body.profile.city",
    "oldVal": "Jaipur",
    "newVal": ""
  },
  {
    "path": "$body.profile.joinedOn",
    "oldVal": "<MISSING>",
    "newVal": "2026-07-16T10:31:14.298Z"
  },
  {
    "path": "$body.profile.updatedAt",
    "oldVal": "<VOLATILE:string>",
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/superadmin/stations (`GET /data/superadmin/stations` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].aadhaarCard",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].address",
    "oldVal": "Tonk Road, Jaipur, Rajasthan",
    "newVal": null
  },
  {
    "path": "$body[0].addressProof",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].businessName",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].cancelledCheque",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].chargers",
    "oldVal": [
      {
        "additionalFeatures": null,
        "address": null,
        "availableSlots": 0,
        "baySpot": null,
        "connectorStandard": null,
        "connectorType": "CCS2",
        "connectors": null,
        "coolingType": null,
        "createdAt": "<VOLATILE:string>",
        "currency": null,
        "description": null,
        "efficiency": null,
        "floorLevel": null,
        "frequency": null,
        "gracePeriod": null,
        "id": "<VOLATILE_ID:string>",
        "idleFee": null,
        "ikRating": null,
        "image": null,
        "inputVoltage": null,
        "installationDate": null,
        "ipRating": null,
        "latitude": null,
        "longitude": null,
        "manufacturer": null,
        "maxTemp": null,
        "minTemp": null,
        "model": null,
        "name": "Dual Gun 240kW DC Fast Charger",
        "noiseLevel": null,
        "numberOfConnectors": null,
        "ocppId": "CP180",
        "outputType": null,
        "phaseType": null,
        "power": 240,
        "powerEfficiency": null,
        "powerFactor": null,
        "powerLabel": "240 kW",
        "pricePerUnit": 18,
        "pricingModel": null,
        "serialNumber": null,
        "stationId": "STN-TEST-18",
        "status": "offline",
        "taxType": null,
        "taxValue": null,
        "tenantId": null,
        "timeBasedPricing": null,
        "totalSlots": 0,
        "type": "DC",
        "updatedAt": "<VOLATILE:string>",
        "uptime": "<VOLATILE:number>"
      },
      {
        "additionalFeatures": null,
        "address": null,
        "availableSlots": 0,
        "baySpot": null,
        "connectorStandard": null,
        "connectorType": "[\"CCS2\"]",
        "connectors": null,
        "coolingType": null,
        "createdAt": "<VOLATILE:string>",
        "currency": null,
        "description": null,
        "efficiency": null,
        "floorLevel": null,
        "frequency": null,
        "gracePeriod": null,
        "id": "<VOLATILE_ID:string>",
        "idleFee": null,
        "ikRating": null,
        "image": null,
        "inputVoltage": null,
        "installationDate": null,
        "ipRating": null,
        "latitude": null,
        "longitude": null,
        "manufacturer": null,
        "maxTemp": null,
        "minTemp": null,
        "model": null,
        "name": "API Test 240kW Charger",
        "noiseLevel": null,
        "numberOfConnectors": 2,
        "ocppId": "CHG-TEST-API-99",
        "outputType": null,
        "phaseType": null,
        "power": 240,
        "powerEfficiency": null,
        "powerFactor": null,
        "powerLabel": null,
        "pricePerUnit": 18,
        "pricingModel": null,
        "serialNumber": null,
        "stationId": "STN-TEST-18",
        "status": "Available",
        "taxType": null,
        "taxValue": null,
        "tenantId": null,
        "timeBasedPricing": null,
        "totalSlots": 0,
        "type": "DC",
        "updatedAt": "<VOLATILE:string>",
        "uptime": "<VOLATILE:number>"
      }
    ],
    "newVal": 0
  },
  {
    "path": "$body[0].chargersCount",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body[0].city",
    "oldVal": "Jaipur",
    "newVal": null
  },
  {
    "path": "$body[0].connectorTypes",
    "oldVal": "CCS2",
    "newVal": null
  },
  {
    "path": "$body[0].contact",
    "oldVal": "<MISSING>",
    "newVal": "9876500083"
  },
  {
    "path": "$body[0].contactNumber",
    "oldVal": "0000000000",
    "newVal": "9876500083"
  },
  {
    "path": "$body[0].email",
    "oldVal": "<MISSING>",
    "newVal": "cron.so@test.com"
  },
  {
    "path": "$body[0].gstCertificate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].gstin",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].identityProof",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].incorporationCertificate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].isFastCharging",
    "oldVal": true,
    "newVal": false
  },
  {
    "path": "$body[0].lat",
    "oldVal": 26.8,
    "newVal": null
  },
  {
    "path": "$body[0].lng",
    "oldVal": 75.8,
    "newVal": null
  },
  {
    "path": "$body[0].maxPower",
    "oldVal": 240,
    "newVal": 0
  },
  {
    "path": "$body[0].name",
    "oldVal": "Jaipur Superfast 18 EV Station",
    "newVal": "StationOwner Test Station"
  },
  {
    "path": "$body[0].owner",
    "oldVal": "<MISSING>",
    "newVal": "Cron StationOwner"
  },
  {
    "path": "$body[0].ownerEmail",
    "oldVal": "<MISSING>",
    "newVal": "cron.so@test.com"
  },
  {
    "path": "$body[0].ownerId",
    "oldVal": "OWN_001",
    "newVal": "SO-CRON-TEST-88"
  },
  {
    "path": "$body[0].ownerName",
    "oldVal": "<MISSING>",
    "newVal": "Cron StationOwner"
  },
  {
    "path": "$body[0].panCard",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].phone",
    "oldVal": "<MISSING>",
    "newVal": "9876500083"
  },
  {
    "path": "$body[0].photo",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].tariffPlan",
    "oldVal": "<MISSING>",
    "newVal": "Standard Charging Plan"
  },
  {
    "path": "$body[0].tradeLicense",
    "oldVal": "<MISSING>",
    "newVal": null
  }
]
```

### Group10 GET /data/superadmin/stations/:id (`GET /data/superadmin/stations/STN-C-SCHEME` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.email",
    "oldVal": "<MISSING>",
    "newVal": "--"
  },
  {
    "path": "$body.owner",
    "oldVal": "<MISSING>",
    "newVal": "--"
  },
  {
    "path": "$body.ownerEmail",
    "oldVal": "<MISSING>",
    "newVal": "--"
  },
  {
    "path": "$body.ownerName",
    "oldVal": "<MISSING>",
    "newVal": "--"
  }
]
```

### Group10 GET /data/superadmin/stations/unassigned (`GET /data/superadmin/stations/unassigned` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].address",
    "oldVal": "Amrapali Circle, Vaishali Nagar, Jaipur, Rajasthan",
    "newVal": null
  },
  {
    "path": "$body[0].adminCommissionType",
    "oldVal": "PERCENTAGE",
    "newVal": null
  },
  {
    "path": "$body[0].adminId",
    "oldVal": null,
    "newVal": "ADM-CRON-TEST-88"
  },
  {
    "path": "$body[0].adminPerKwhRate",
    "oldVal": 0,
    "newVal": null
  },
  {
    "path": "$body[0].availableSlots",
    "oldVal": 8,
    "newVal": 0
  },
  {
    "path": "$body[0].chargers",
    "oldVal": [
      {
        "additionalFeatures": null,
        "address": null,
        "availableSlots": 2,
        "baySpot": null,
        "connectorStandard": null,
        "connectorType": "CCS2",
        "connectors": null,
        "coolingType": null,
        "createdAt": "<VOLATILE:string>",
        "currency": null,
        "description": null,
        "efficiency": null,
        "floorLevel": null,
        "frequency": null,
        "gracePeriod": null,
        "id": "<VOLATILE_ID:string>",
        "idleFee": null,
        "ikRating": null,
        "image": null,
        "inputVoltage": null,
        "installationDate": null,
        "ipRating": null,
        "latitude": null,
        "longitude": null,
        "manufacturer": null,
        "maxTemp": null,
        "minTemp": null,
        "model": null,
        "name": "Dual Gun 30kW DC Fast Charger",
        "noiseLevel": null,
        "numberOfConnectors": null,
        "ocppId": "CP003",
        "outputType": null,
        "phaseType": null,
        "power": 30,
        "powerEfficiency": null,
        "powerFactor": null,
        "powerLabel": "30 kW",
        "pricePerUnit": null,
        "pricingModel": null,
        "serialNumber": null,
        "stationId": "STN-VAISHALI-NGR",
        "status": "active",
        "taxType": null,
        "taxValue": null,
        "tenantId": "1",
        "timeBasedPricing": null,
        "totalSlots": 2,
        "type": null,
        "updatedAt": "<VOLATILE:string>",
        "uptime": "<VOLATILE:number>"
      }
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].city",
    "oldVal": "Jaipur",
    "newVal": null
  },
  {
    "path": "$body[0].connectorTypes",
    "oldVal": "CCS2",
    "newVal": null
  },
  {
    "path": "$body[0].customAdminRate",
    "oldVal": 9,
    "newVal": null
  },
  {
    "path": "$body[0].customGatewayRate",
    "oldVal": 2,
    "newVal": null
  },
  {
    "path": "$body[0].customSuperAdminRate",
    "oldVal": 13,
    "newVal": null
  },
  {
    "path": "$body[0].hasCustomCommission",
    "oldVal": true,
    "newVal": false
  },
  {
    "path": "$body[0].image",
    "oldVal": "https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=600&q=80",
    "newVal": null
  },
  {
    "path": "$body[0].isFastCharging",
    "oldVal": true,
    "newVal": false
  },
  {
    "path": "$body[0].lat",
    "oldVal": 26.908,
    "newVal": null
  },
  {
    "path": "$body[0].lng",
    "oldVal": 75.748,
    "newVal": null
  },
  {
    "path": "$body[0].maxPower",
    "oldVal": 30,
    "newVal": 0
  },
  {
    "path": "$body[0].name",
    "oldVal": "Vaishali Eco Charge Hub",
    "newVal": "Admin Test Station"
  },
  {
    "path": "$body[0].platformCommission",
    "oldVal": 13,
    "newVal": null
  },
  {
    "path": "$body[0].priceAC",
    "oldVal": 10,
    "newVal": 12
  },
  {
    "path": "$body[0].priceDC",
    "oldVal": 14,
    "newVal": 18
  },
  {
    "path": "$body[0].pricePerUnit",
    "oldVal": 14,
    "newVal": 0
  },
  {
    "path": "$body[0].rating",
    "oldVal": 4.5,
    "newVal": 0
  },
  {
    "path": "$body[0].reviewCount",
    "oldVal": 18,
    "newVal": 0
  },
  {
    "path": "$body[0].state",
    "oldVal": "Rajasthan",
    "newVal": null
  }
]
```

### Group10 GET /data/superadmin/support-tickets (`GET /data/superadmin/support-tickets` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].assignedToName",
    "oldVal": "Unassigned",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].attachment",
    "oldVal": null,
    "newVal": ""
  },
  {
    "path": "$body[0].chargerName",
    "oldVal": "<MISSING>",
    "newVal": "--"
  },
  {
    "path": "$body[0].chargerType",
    "oldVal": "<MISSING>",
    "newVal": ""
  },
  {
    "path": "$body[0].description",
    "oldVal": "",
    "newVal": "Owner parity ticket"
  },
  {
    "path": "$body[0].priority",
    "oldVal": "medium",
    "newVal": "Medium"
  },
  {
    "path": "$body[0].stationAddress",
    "oldVal": "<MISSING>",
    "newVal": "Ashok Nagar, C-Scheme, Jaipur, Rajasthan"
  },
  {
    "path": "$body[0].stationCity",
    "oldVal": "<MISSING>",
    "newVal": "Jaipur"
  },
  {
    "path": "$body[0].stationName",
    "oldVal": "<MISSING>",
    "newVal": "C-Scheme Central EV Hub"
  },
  {
    "path": "$body[0].status",
    "oldVal": "open",
    "newVal": "Open"
  },
  {
    "path": "$body[0].userEmail",
    "oldVal": "<MISSING>",
    "newVal": "stationowner@jakhar.com"
  },
  {
    "path": "$body[0].userPhone",
    "oldVal": "<MISSING>",
    "newVal": "8094061721"
  },
  {
    "path": "$body[0].userRole",
    "oldVal": "<MISSING>",
    "newVal": "STATION_OWNER"
  },
  {
    "path": "$body[1].assignedToName",
    "oldVal": "Unassigned",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].attachment",
    "oldVal": null,
    "newVal": ""
  },
  {
    "path": "$body[1].chargerName",
    "oldVal": "<MISSING>",
    "newVal": "--"
  },
  {
    "path": "$body[1].chargerType",
    "oldVal": "<MISSING>",
    "newVal": ""
  },
  {
    "path": "$body[1].priority",
    "oldVal": "medium",
    "newVal": "Medium"
  },
  {
    "path": "$body[1].stationAddress",
    "oldVal": "<MISSING>",
    "newVal": ""
  },
  {
    "path": "$body[1].stationCity",
    "oldVal": "<MISSING>",
    "newVal": ""
  },
  {
    "path": "$body[1].stationName",
    "oldVal": "<MISSING>",
    "newVal": "--"
  },
  {
    "path": "$body[1].status",
    "oldVal": "open",
    "newVal": "Open"
  },
  {
    "path": "$body[1].userEmail",
    "oldVal": "<MISSING>",
    "newVal": "harshit.saini@jigrotech.com"
  },
  {
    "path": "$body[1].userPhone",
    "oldVal": "<MISSING>",
    "newVal": ""
  },
  {
    "path": "$body[1].userRole",
    "oldVal": "<MISSING>",
    "newVal": "EV_USER"
  }
]
```

### Group10 GET /data/superadmin/systemConfig (`GET /data/superadmin/systemConfig` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.currency",
    "oldVal": "<MISSING>",
    "newVal": "INR (₹)"
  },
  {
    "path": "$body.defaultLanguage",
    "oldVal": "<MISSING>",
    "newVal": "English (IN)"
  },
  {
    "path": "$body.gstRate",
    "oldVal": "<MISSING>",
    "newVal": 18
  },
  {
    "path": "$body.logoUrl",
    "oldVal": "<MISSING>",
    "newVal": "https://cdn.jakharpower.in/logo.svg"
  },
  {
    "path": "$body.maintenanceMode",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.notifications",
    "oldVal": {
      "emailEnabled": true,
      "smsEnabled": false
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.platform",
    "oldVal": {
      "maintenanceMode": false,
      "version": "1.0.0"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.platformName",
    "oldVal": "<MISSING>",
    "newVal": "Jakhar's Power Point"
  },
  {
    "path": "$body.pricing",
    "oldVal": {
      "baseFee": 5,
      "margin": 10
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.supportEmail",
    "oldVal": "<MISSING>",
    "newVal": "support@jakharpower.in"
  },
  {
    "path": "$body.timeZone",
    "oldVal": "<MISSING>",
    "newVal": "Asia/Kolkata (IST)"
  }
]
```

### Group10 GET /data/superadmin/tickets (`GET /data/superadmin/tickets` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].attachment",
    "oldVal": null,
    "newVal": ""
  },
  {
    "path": "$body[0].chargerName",
    "oldVal": "",
    "newVal": "--"
  },
  {
    "path": "$body[0].description",
    "oldVal": "",
    "newVal": "Owner parity ticket"
  },
  {
    "path": "$body[0].priority",
    "oldVal": "medium",
    "newVal": "Medium"
  },
  {
    "path": "$body[0].status",
    "oldVal": "open",
    "newVal": "Open"
  },
  {
    "path": "$body[0].techAfterPhotos",
    "oldVal": [],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].techBeforePhotos",
    "oldVal": [],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].technicianNote",
    "oldVal": "",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].attachment",
    "oldVal": null,
    "newVal": ""
  },
  {
    "path": "$body[1].chargerName",
    "oldVal": "",
    "newVal": "--"
  },
  {
    "path": "$body[1].priority",
    "oldVal": "medium",
    "newVal": "Medium"
  },
  {
    "path": "$body[1].stationName",
    "oldVal": "",
    "newVal": "--"
  },
  {
    "path": "$body[1].status",
    "oldVal": "open",
    "newVal": "Open"
  },
  {
    "path": "$body[1].techAfterPhotos",
    "oldVal": [],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].techBeforePhotos",
    "oldVal": [],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].technicianNote",
    "oldVal": "",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].attachment",
    "oldVal": null,
    "newVal": ""
  },
  {
    "path": "$body[2].chargerName",
    "oldVal": "",
    "newVal": "--"
  },
  {
    "path": "$body[2].priority",
    "oldVal": "medium",
    "newVal": "Medium"
  },
  {
    "path": "$body[2].techAfterPhotos",
    "oldVal": [],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].techBeforePhotos",
    "oldVal": [],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].technicianNote",
    "oldVal": "",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[3].attachment",
    "oldVal": null,
    "newVal": ""
  },
  {
    "path": "$body[3].chargerName",
    "oldVal": "",
    "newVal": "--"
  },
  {
    "path": "$body[3].priority",
    "oldVal": "medium",
    "newVal": "Medium"
  },
  {
    "path": "$body[3].techAfterPhotos",
    "oldVal": [],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[3].techBeforePhotos",
    "oldVal": [],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[3].technicianNote",
    "oldVal": "",
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/superadmin/transactions (`GET /data/superadmin/transactions` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[2].endTime",
    "oldVal": "<MISSING>",
    "newVal": null
  }
]
```

### Group10 GET /data/superadmin/users/admins (`GET /data/superadmin/users/admins` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.length",
    "oldVal": 3,
    "newVal": 5
  },
  {
    "path": "$body[0].activityLog",
    "oldVal": [
      {
        "act": "Assigned support ticket: \"charger broken\" (Resolved)",
        "d": "17 Sept 2026, 10:59 am",
        "ip": "192.168.1.94"
      }
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].avatar",
    "oldVal": "RS",
    "newVal": null
  },
  {
    "path": "$body[0].currentSessionId",
    "oldVal": "<VOLATILE:string>",
    "newVal": null
  },
  {
    "path": "$body[0].department",
    "oldVal": "Field Operations",
    "newVal": null
  },
  {
    "path": "$body[0].email",
    "oldVal": "technician@jakhar.com",
    "newVal": "cron.adm@test.com"
  },
  {
    "path": "$body[0].mobile",
    "oldVal": "7822075000",
    "newVal": "9876500082"
  },
  {
    "path": "$body[0].name",
    "oldVal": "Rahul Sharma",
    "newVal": "Cron Admin"
  },
  {
    "path": "$body[0].password",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].permissions",
    "oldVal": [
      "view_dashboard",
      "view_jobs",
      "create_jobs",
      "edit_jobs",
      "delete_jobs",
      "approve_jobs",
      "view_stations",
      "create_stations",
      "edit_stations",
      "delete_stations",
      "approve_stations",
      "view_charger faults",
      "edit_charger faults",
      "delete_charger faults",
      "view_maintenance checklist",
      "create_maintenance checklist",
      "edit_maintenance checklist",
      "delete_maintenance checklist",
      "approve_maintenance checklist",
      "view_service reports",
      "create_service reports",
      "edit_service reports",
      "delete_service reports",
      "approve_service reports",
      "view_inventory",
      "create_inventory",
      "edit_inventory",
      "delete_inventory",
      "approve_inventory",
      "view_history",
      "view_support",
      "create_support",
      "edit_support",
      "delete_support",
      "approve_support",
      "view_settings",
      "edit_settings",
      "view_notifications",
      "create_notifications",
      "edit_notifications",
      "delete_notifications",
      "approve_notifications"
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].permissionsMatrix",
    "oldVal": [
      {
        "approve": false,
        "create": false,
        "delete": false,
        "edit": false,
        "module": "Dashboard",
        "view": true
      },
      {
        "approve": true,
        "create": true,
        "delete": true,
        "edit": true,
        "module": "Jobs",
        "view": true
      },
      {
        "approve": true,
        "create": true,
        "delete": true,
        "edit": true,
        "module": "Stations",
        "view": true
      },
      {
        "approve": false,
        "create": false,
        "delete": true,
        "edit": true,
        "module": "Charger Faults",
        "view": true
      },
      {
        "approve": true,
        "create": true,
        "delete": true,
        "edit": true,
        "module": "Maintenance Checklist",
        "view": true
      },
      {
        "approve": true,
        "create": true,
        "delete": true,
        "edit": true,
        "module": "Service Reports",
        "view": true
      },
      {
        "approve": true,
        "create": true,
        "delete": true,
        "edit": true,
        "module": "Inventory",
        "view": true
      },
      {
        "approve": false,
        "create": false,
        "delete": false,
        "edit": false,
        "module": "History",
        "view": true
      },
      {
        "approve": true,
        "create": true,
        "delete": true,
        "edit": true,
        "module": "Support",
        "view": true
      },
      {
        "approve": false,
        "create": false,
        "delete": false,
        "edit": true,
        "module": "Settings",
        "view": true
      },
      {
        "approve": true,
        "create": true,
        "delete": true,
        "edit": true,
        "module": "Notifications",
        "view": true
      }
    ],
    "newVal": null
  },
  {
    "path": "$body[0].phone",
    "oldVal": "7822075000",
    "newVal": "9876500082"
  },
  {
    "path": "$body[0].role",
    "oldVal": "TECHNICIAN",
    "newVal": "ADMIN"
  },
  {
    "path": "$body[0].status",
    "oldVal": "Available",
    "newVal": null
  },
  {
    "path": "$body[0].systemPermissions",
    "oldVal": "Field Access (14/40)",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].tenantId",
    "oldVal": 1,
    "newVal": null
  },
  {
    "path": "$body[0].vehicles",
    "oldVal": 0,
    "newVal": null
  },
  {
    "path": "$body[0].walletBalance",
    "oldVal": "0",
    "newVal": "0.00"
  },
  {
    "path": "$body[1].activityLog",
    "oldVal": [
      {
        "act": "Admin login session initiated",
        "d": "03 Nov 2026, 10:59 am",
        "ip": "192.168.1.75"
      }
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].currentSessionId",
    "oldVal": null,
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body[1].department",
    "oldVal": "Operations",
    "newVal": null
  },
  {
    "path": "$body[1].email",
    "oldVal": "cron.adm@test.com",
    "newVal": "divya.shau@jigrotech.com"
  },
  {
    "path": "$body[1].mobile",
    "oldVal": "9876500082",
    "newVal": null
  },
  {
    "path": "$body[1].name",
    "oldVal": "Cron Admin",
    "newVal": "Divya Sahu"
  },
  {
    "path": "$body[1].password",
    "oldVal": "<MISSING>",
    "newVal": "$2a$10$HQV5XQ4CJ4rBHxTcu/kOSOVmwYk7R894GRCEvgCdPQaEXJUQoqGDS"
  },
  {
    "path": "$body[1].permissions",
    "oldVal": [
      "view_users",
      "create_users",
      "edit_users",
      "delete_users",
      "approve_users",
      "view_stations",
      "view_chargers",
      "create_chargers",
      "edit_chargers",
      "delete_chargers",
      "approve_chargers",
      "view_revenue",
      "view_wallet",
      "create_wallet",
      "edit_wallet",
      "delete_wallet",
      "approve_wallet",
      "view_settlements",
      "view_reports",
      "create_reports",
      "edit_reports",
      "delete_reports",
      "approve_reports"
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].systemPermissions",
    "oldVal": "Standard Access (24/40)",
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/superadmin/users/ev (`GET /data/superadmin/users/ev` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.length",
    "oldVal": 39,
    "newVal": 40
  },
  {
    "path": "$body[0].activityLogs",
    "oldVal": "<MISSING>",
    "newVal": []
  },
  {
    "path": "$body[0].avatar",
    "oldVal": "https://ui-avatars.com/api/?name=shakti&background=0D8ABC&color=fff",
    "newVal": null
  },
  {
    "path": "$body[0].avgSessionDuration",
    "oldVal": "0m",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].bookings",
    "oldVal": "<MISSING>",
    "newVal": []
  },
  {
    "path": "$body[0].bookingsList",
    "oldVal": [],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].cancelledSessions",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].city",
    "oldVal": "Jaipur",
    "newVal": "N/A"
  },
  {
    "path": "$body[0].completedSessions",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].currentSessionId",
    "oldVal": null,
    "newVal": "<VOLATILE:string>"
  },
  {
    "path": "$body[0].email",
    "oldVal": "jsr215520@gmail.com",
    "newVal": "parity.driver@example.com"
  },
  {
    "path": "$body[0].image",
    "oldVal": "https://ui-avatars.com/api/?name=shakti&background=0D8ABC&color=fff",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].joinedOn",
    "oldVal": "26 Jul 2026",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].lastSession",
    "oldVal": "N/A",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].mobile",
    "oldVal": null,
    "newVal": "9999999999"
  },
  {
    "path": "$body[0].mpin",
    "oldVal": "192a3ba75158c7b0ef592c4896c8ede776f7f7dd7980d840fbe77141a6b7a3cc",
    "newVal": null
  },
  {
    "path": "$body[0].name",
    "oldVal": "shakti",
    "newVal": "Parity Driver"
  },
  {
    "path": "$body[0].ongoingSessions",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].openTickets",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].password",
    "oldVal": "8ceefcefeac434ba0ea04a6735d285f67b74276490bbbcbc7dfff3f9043d893b",
    "newVal": null
  },
  {
    "path": "$body[0].photo",
    "oldVal": "https://ui-avatars.com/api/?name=shakti&background=0D8ABC&color=fff",
    "newVal": null
  },
  {
    "path": "$body[0].preferredConnector",
    "oldVal": "CCS2",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].primaryVehicle",
    "oldVal": "Tata Tiago EV (RJ60SE2690)",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].profilePicture",
    "oldVal": "https://ui-avatars.com/api/?name=shakti&background=0D8ABC&color=fff",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].refundReceived",
    "oldVal": "0.00",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].totalAdded",
    "oldVal": "1000.00",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].totalEnergyConsumed",
    "oldVal": "0.0",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].totalSessions",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].totalSpend",
    "oldVal": "0.00",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].totalVehicles",
    "oldVal": 3,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/superadmin/users/owners (`GET /data/superadmin/users/owners` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].aadhaar",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].authorizedStationName",
    "oldVal": "StationOwner Test Station",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].businessName",
    "oldVal": "Cron StationOwner's Network",
    "newVal": null
  },
  {
    "path": "$body[0].cheque",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].panNumber",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].revenue",
    "oldVal": 4000,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationName",
    "oldVal": "StationOwner Test Station",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationNames",
    "oldVal": [
      "StationOwner Test Station"
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stations",
    "oldVal": [
      {
        "city": null,
        "id": "<VOLATILE_ID:string>",
        "name": "StationOwner Test Station",
        "state": null,
        "status": "Active"
      }
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationsCount",
    "oldVal": 1,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].aadhaar",
    "oldVal": "<MISSING>",
    "newVal": "/uploads/kyc/1790585282120-858435951.jpg"
  },
  {
    "path": "$body[1].aadhaarCard",
    "oldVal": "/uploads/kyc/1789538423103-497419737.png",
    "newVal": "/uploads/kyc/1790585282120-858435951.jpg"
  },
  {
    "path": "$body[1].accountHolder",
    "oldVal": null,
    "newVal": "Parity Partner Bank"
  },
  {
    "path": "$body[1].accountName",
    "oldVal": "Aditya Jakhar",
    "newVal": "Phillip Whitney"
  },
  {
    "path": "$body[1].accountNumber",
    "oldVal": null,
    "newVal": "987654321098"
  },
  {
    "path": "$body[1].accountType",
    "oldVal": null,
    "newVal": "Current Account"
  },
  {
    "path": "$body[1].address",
    "oldVal": "Jaipur, 302021",
    "newVal": "123 Main St"
  },
  {
    "path": "$body[1].addressProof",
    "oldVal": "/uploads/kyc/1789538429342-481726990.png",
    "newVal": "/uploads/kyc/1790585288058-782496503.jpg"
  },
  {
    "path": "$body[1].agreementAccepted",
    "oldVal": false,
    "newVal": true
  },
  {
    "path": "$body[1].assignedAdminId",
    "oldVal": null,
    "newVal": "AD_001"
  },
  {
    "path": "$body[1].authorizedStationName",
    "oldVal": "Jaipur Superfast 18 EV Station",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].avatar",
    "oldVal": "/uploads/kyc/1789538436390-786294794.png",
    "newVal": null
  },
  {
    "path": "$body[1].bankName",
    "oldVal": null,
    "newVal": "ICICI Bank"
  },
  {
    "path": "$body[1].branchName",
    "oldVal": null,
    "newVal": "Alma Summers"
  },
  {
    "path": "$body[1].businessName",
    "oldVal": "Jakhar Powerpoint Corp",
    "newVal": "Ainsley Reynolds Test"
  },
  {
    "path": "$body[1].cheque",
    "oldVal": "<MISSING>",
    "newVal": "/uploads/bank/1790585346011-772818028.png"
  },
  {
    "path": "$body[1].panNumber",
    "oldVal": "<MISSING>",
    "newVal": "ABCDE1234F"
  },
  {
    "path": "$body[1].revenue",
    "oldVal": 5677.119999999998,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stationName",
    "oldVal": "Jaipur Superfast 18 EV Station",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stationNames",
    "oldVal": [
      "Jaipur Superfast 18 EV Station",
      "Cleo Jensen"
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stations",
    "oldVal": [
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Jaipur Superfast 18 EV Station",
        "state": "Rajasthan",
        "status": "approved"
      },
      {
        "city": "Jaipur",
        "id": "<VOLATILE_ID:string>",
        "name": "Cleo Jensen",
        "state": "Rajasthan",
        "status": "Approved"
      }
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stationsCount",
    "oldVal": 2,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/superadmin/users/owners/:id (`GET /data/superadmin/users/owners/OWN-613` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.assignedStationId",
    "oldVal": "<MISSING>",
    "newVal": "STN-JIGRO-240"
  },
  {
    "path": "$body.avatar",
    "oldVal": "/uploads/kyc/1790585295426-413049755.jpg",
    "newVal": null
  },
  {
    "path": "$body.contactPersons",
    "oldVal": null,
    "newVal": [
      {
        "altPhone": "",
        "department": "Expedita consectetur facere debitis modi dignissi",
        "designation": "Irure sed qui et obcaecati aut ex sit",
        "email": "nixyfesuva@gmail.com",
        "id": "<VOLATILE_ID:number>",
        "isPrimary": false,
        "name": "Nisi deleniti at omnis esse",
        "phone": "7822075099",
        "preference": "SMS"
      }
    ]
  },
  {
    "path": "$body.stationCity",
    "oldVal": "<MISSING>",
    "newVal": "Jaipur"
  },
  {
    "path": "$body.stationName",
    "oldVal": "<MISSING>",
    "newVal": "Jigro 240kW EV Station"
  },
  {
    "path": "$body.stationState",
    "oldVal": "<MISSING>",
    "newVal": "Rajasthan"
  }
]
```

### Group10 GET /data/superadmin/users/station-owners (`GET /data/superadmin/users/station-owners` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/superadmin/users/technicians (`GET /data/superadmin/users/technicians` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].assignedChargers",
    "oldVal": 56,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].avgResolution",
    "oldVal": "2.4h",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].department",
    "oldVal": "Field Operations",
    "newVal": null
  },
  {
    "path": "$body[0].joined",
    "oldVal": "Jul 2026",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].rating",
    "oldVal": 4.5,
    "newVal": 4.8
  },
  {
    "path": "$body[0].skills",
    "oldVal": "DC Fast, AC, Electrical",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationsCount",
    "oldVal": 3,
    "newVal": 0
  },
  {
    "path": "$body[0].systemPermissions",
    "oldVal": "Field Access (14/40)",
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/superadmin/users/technicians/:id/activity-logs (`GET /data/superadmin/users/technicians/TEC_001/activity-logs` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].act",
    "oldVal": "Completed Inspection Checklist",
    "newVal": "Resolved Ticket #TKT-333217"
  },
  {
    "path": "$body[0].d",
    "oldVal": "2026-12-09T08:33:17.741Z",
    "newVal": "2026-09-17T05:31:37.842Z"
  },
  {
    "path": "$body[0].details",
    "oldVal": "Inspection checklist submitted for Station Charger",
    "newVal": "charger broken - Priority: medium"
  },
  {
    "path": "$body[0].location",
    "oldVal": "Field Location",
    "newVal": "Field"
  },
  {
    "path": "$body[0].type",
    "oldVal": "Maintenance",
    "newVal": "Ticket Update"
  },
  {
    "path": "$body[1].act",
    "oldVal": "Resolved Ticket #TKT-333217",
    "newVal": "Fault #FLT-8821 (In Progress)"
  },
  {
    "path": "$body[1].d",
    "oldVal": "2026-09-17T05:31:37.842Z",
    "newVal": "2026-07-16T10:31:10.854Z"
  },
  {
    "path": "$body[1].details",
    "oldVal": "charger broken - Priority: medium",
    "newVal": "Fault report - Status: In Progress"
  },
  {
    "path": "$body[1].location",
    "oldVal": "Field",
    "newVal": "Field Location"
  },
  {
    "path": "$body[1].type",
    "oldVal": "Ticket Update",
    "newVal": "Fault Action"
  },
  {
    "path": "$body[2].act",
    "oldVal": "Fault #FLT-8821 (In Progress)",
    "newVal": "Fault #FLT-8822 (Open)"
  },
  {
    "path": "$body[2].details",
    "oldVal": "Fault report - Status: In Progress",
    "newVal": "Fault report - Status: Open"
  },
  {
    "path": "$body[3].act",
    "oldVal": "Fault #FLT-8822 (Open)",
    "newVal": "Completed Inspection Checklist"
  },
  {
    "path": "$body[3].details",
    "oldVal": "Fault report - Status: Open",
    "newVal": "Inspection checklist submitted for Station Charger"
  },
  {
    "path": "$body[3].type",
    "oldVal": "Fault Action",
    "newVal": "Maintenance"
  }
]
```

### Group10 GET /data/transactions (`GET /data/transactions` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[2].endTime",
    "oldVal": "<MISSING>",
    "newVal": null
  }
]
```

### Group10 GET /data/users/owners (`GET /data/users/owners` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].adminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].contactPersons",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].designation",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].language",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].parentAdminId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].stationId",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].timeZone",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[2].userId",
    "oldVal": null,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/users/owners/:id (`GET /data/users/owners/OWN-613` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.aadhaar",
    "oldVal": "/uploads/kyc/1790585282120-858435951.jpg",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.cheque",
    "oldVal": "/uploads/bank/1790585346011-772818028.png",
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /payment_tester (`GET /payment_tester` — Group10/InventoryGET)
- Old status: `302` | New status: `302`
```json
[
  {
    "path": "$headers.content-type",
    "oldVal": "",
    "newVal": "text/plain"
  },
  {
    "path": "$text",
    "oldVal": "",
    "newVal": "Found. Redirecting to /payment_tester.html"
  }
]
```

### Group10 GET /payout-test (`GET /payout-test` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$headers.content-type",
    "oldVal": "text/html",
    "newVal": "application/json"
  },
  {
    "path": "$text",
    "oldVal": "\n<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"UTF-8\">\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n  <title>PayU Payout — Interactive Testing Dashboard</title>\n  <link rel=\"preconnect\" href=\"https://fonts.googleapis.com\">\n  <link rel=\"preconnect\" href=\"https:/",
    "newVal": "{\"status\":\"payout-test-ready\"}"
  }
]
```

### Group10 GET /payu-test (`GET /payu-test` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$headers.content-type",
    "oldVal": "text/html",
    "newVal": "application/json"
  },
  {
    "path": "$text",
    "oldVal": "\n<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"UTF-8\">\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n  <title>PayU Payment Gateway — Interactive Tester</title>\n  <link rel=\"preconnect\" href=\"https://fonts.googleapis.com\">\n  <link rel=\"preconnect\" href=\"https://f",
    "newVal": "{\"status\":\"payu-test-ready\"}"
  }
]
```

## Remaining Uncovered Old Inventory Routes

- `POST /api/crm-requests`
- `POST /api/crm/charger/update-request`
- `PATCH /api/crm/chargers/:id`
- `PUT /api/crm/chargers/:id`
- `PATCH /api/crm/chargers/:id/update`
- `POST /api/crm/chargers/:id/update`
- `POST /api/crm/chargers/request`
- `POST /api/crm/chargers/submit`
- `POST /api/crm/chargers/update`
- `POST /api/crm/onboarding`
- `PATCH /api/crm/onboarding/:id`
- `POST /api/crm/onboarding/:id`
- `PUT /api/crm/onboarding/:id`
- `PATCH /api/crm/onboarding/:id/charger`
- `POST /api/crm/onboarding/:id/charger`
- `PUT /api/crm/onboarding/:id/charger`
- `PATCH /api/crm/onboarding/:id/owner`
- `POST /api/crm/onboarding/:id/owner`
- `PUT /api/crm/onboarding/:id/owner`
- `POST /api/crm/onboarding/:id/reject`
- `PATCH /api/crm/onboarding/:id/station`
- `POST /api/crm/onboarding/:id/station`
- `PUT /api/crm/onboarding/:id/station`
- `PATCH /api/crm/onboarding/:id/update`
- `POST /api/crm/onboarding/:id/update`
- `PUT /api/crm/onboarding/:id/update`
- `POST /api/crm/onboarding/charger/:id`
- `POST /api/crm/onboarding/charger/:id/update`
- `POST /api/crm/onboarding/owner/:id`
- `POST /api/crm/onboarding/owner/:id/update`
- `POST /api/crm/onboarding/station/:id`
- `POST /api/crm/onboarding/station/:id/update`
- `POST /api/crm/onboarding/submit`
- `POST /api/crm/onboarding/upload`
- `PATCH /api/crm/owners/:id`
- `POST /api/crm/owners/:id`
- `PUT /api/crm/owners/:id`
- `PATCH /api/crm/owners/:id/update`
- `POST /api/crm/owners/:id/update`
- `POST /api/crm/requests`
- `PATCH /api/crm/requests/:id`
- `POST /api/crm/requests/:id`
- `PUT /api/crm/requests/:id`
- `POST /api/crm/requests/:id/update`
- `PATCH /api/crm/stations/:id`
- `POST /api/crm/stations/:id`
- `PUT /api/crm/stations/:id`
- `PATCH /api/crm/stations/:id/update`
- `POST /api/crm/stations/:id/update`
- `POST /api/crm/upload`
- `POST /api/ev/bookmarks`
- `DELETE /api/ev/bookmarks/:id`
- `POST /api/settlements/:id/raise-issue`
- `POST /api/station-owner/bookings/:id/cancel`
- `POST /api/station-owner/bookings/:id/reschedule`
- `POST /api/station-owner/bookings/reschedule`
- `POST /api/station-owner/chargers`
- `PUT /api/station-owner/chargers/:id`
- `POST /api/station-owner/chargers/:id/status`
- `POST /api/station-owner/chargers/request`
- `POST /api/station-owner/live-sessions/:id/start`
- `POST /api/station-owner/live-sessions/:id/stop`
- `POST /api/station-owner/live-sessions/report-issue`
- `POST /api/station-owner/maintenance/request`
- `PATCH /api/station-owner/marketing/offers/:id`
- `POST /api/station-owner/notifications/:id/dismiss`
- `POST /api/station-owner/notifications/read-all`
- `POST /api/station-owner/requests/station`
- `POST /api/station-owner/sessions/:id/stop`
- `POST /api/station-owner/settings/change-password`
- `DELETE /api/station-owner/settings/devices/:deviceId`
- `PUT /api/station-owner/settings/profile`
- `POST /api/station-owner/settlements/:id/raise-issue`
- `POST /api/station-owner/stations/request`
- `POST /api/technician/faults/:id/accept`
- `POST /api/technician/faults/:id/complete`
- `POST /api/technician/faults/:id/escalate`
- `POST /api/technician/faults/:id/resolve`
- `POST /api/technician/faults/action`
- `POST /api/technician/faults/escalate`
- `POST /api/technician/inventory/usage`
- `POST /api/technician/notifications/:id/dismiss`
- `POST /api/technician/notifications/read-all`
- `POST /api/technician/reports`
- `POST /api/technician/settings/change-password`
- `DELETE /api/technician/settings/devices/:deviceId`
- `PUT /api/technician/settings/profile`
- `POST /api/technician/support`
- `POST /api/upload`
- `POST /auth/send-otp`
- `POST /auth/verify-otp`
- `POST /data/admin/account-delete-requests/:id/approve`
- `POST /data/admin/account-delete-requests/:id/reject`
- `PUT /data/admin/app-version`
- `POST /data/admin/approvals/:id/action`
- `POST /data/admin/auth/login`
- `POST /data/admin/auth/password/forgot`
- `POST /data/admin/auth/password/reset`
- `POST /data/admin/auth/resend-otp`
- `POST /data/admin/auth/verify-otp`
- `POST /data/admin/authorizations`
- `DELETE /data/admin/authorizations/:id`
- `POST /data/admin/blogs`
- `DELETE /data/admin/blogs/:id`
- `PUT /data/admin/blogs/:id`
- `POST /data/admin/bookings/:id/cancel`
- `POST /data/admin/charger-requests/:id/action`
- `POST /data/admin/chargers`
- `DELETE /data/admin/chargers/:id`
- `PUT /data/admin/chargers/:id`
- `DELETE /data/admin/chargers/:id/purge-data`
- `POST /data/admin/chargers/:id/purge-data`
- `POST /data/admin/chargers/:id/status`
- `PUT /data/admin/chargers/:id/status`
- `POST /data/admin/connectors`
- `POST /data/admin/crm-requests/:id/action`
- `POST /data/admin/crm-requests/:id/reject`
- `POST /data/admin/expenses`
- `DELETE /data/admin/expenses/:id`
- `PUT /data/admin/expenses/:id`
- `POST /data/admin/finance/commission`
- `PUT /data/admin/finance/commission/station/:id`
- `POST /data/admin/locations`
- `POST /data/admin/marketing/campaign`
- `POST /data/admin/marketing/notifications`
- `PUT /data/admin/marketing/offers/:id`
- `POST /data/admin/marketing/offers/:id/push-notification`
- `DELETE /data/admin/offers/:id`
- `POST /data/admin/operations/tickets`
- `PUT /data/admin/operations/tickets/:id/status`
- `POST /data/admin/partners`
- `DELETE /data/admin/partners/:id`
- `POST /data/admin/refunds/:id/action`
- `POST /data/admin/roles`
- `POST /data/admin/settings/change-password`
- `DELETE /data/admin/settings/devices/:deviceId`
- `PUT /data/admin/settings/roles/2fa`
- `PUT /data/admin/settings/station`
- `POST /data/admin/settlements/:id/forward`
- `POST /data/admin/settlements/:id/verify`
- `POST /data/admin/stations`
- `DELETE /data/admin/stations/:id`
- `PUT /data/admin/stations/:id`
- `POST /data/admin/stations/:id/forward`
- `POST /data/admin/stations/:id/request-changes`
- `POST /data/admin/support-tickets`
- `DELETE /data/admin/support-tickets/:id`
- `POST /data/admin/support-tickets/:id/assign`
- `PUT /data/admin/support-tickets/:id/assign`
- `POST /data/admin/support-tickets/:id/escalate`
- `POST /data/admin/support-tickets/:id/in-progress`
- `POST /data/admin/support-tickets/:id/reply`
- `POST /data/admin/support-tickets/:id/request-to-superadmin`
- `POST /data/admin/support-tickets/:id/resolve`
- `POST /data/admin/support-tickets/:id/status`
- `PUT /data/admin/support-tickets/:id/status`
- `PUT /data/admin/supportTickets/:id`
- `PUT /data/admin/supportTickets/:id/status`
- `PUT /data/admin/systemConfig`
- `DELETE /data/admin/tariff/:id`
- `POST /data/admin/tariffs`
- `DELETE /data/admin/tariffs/:id`
- `PUT /data/admin/tariffs/:id`
- `POST /data/admin/tickets/:id/assign`
- `POST /data/admin/tickets/:id/close`
- `POST /data/admin/tickets/:id/message`
- `POST /data/admin/tickets/:id/respond`
- `POST /data/admin/users`
- `DELETE /data/admin/users/:id`
- `PUT /data/admin/users/:id`
- `POST /data/admin/users/:id/block`
- `POST /data/admin/users/:id/force-logout`
- `POST /data/admin/users/:id/reset-mpin`
- `DELETE /data/admin/users/ev/:id`
- `POST /data/admin/users/ev/:id/deactivate`
- `POST /data/admin/users/ev/register`
- `POST /data/admin/users/land-owners`
- `DELETE /data/admin/users/land-owners/:id`
- `PUT /data/admin/users/land-owners/:id`
- `POST /data/admin/users/owners`
- `DELETE /data/admin/users/owners/:id`
- `PUT /data/admin/users/owners/:id`
- `POST /data/admin/users/station-owners`
- `DELETE /data/admin/users/station-owners/:id`
- `PUT /data/admin/users/station-owners/:id`
- `POST /data/admin/users/technicians/:id/assign-stations`
- `POST /data/admin/users/technicians/:id/status`
- `POST /data/admin/vehicles`
- `POST /data/admin/wallet/bank-refund`
- `DELETE /data/admin/website/queries/:id`
- `POST /data/auth/login`
- `POST /data/auth/login-otp`
- `POST /data/auth/logout`
- `POST /data/auth/password/change`
- `PUT /data/auth/profile/update`
- `POST /data/auth/resend-otp`
- `POST /data/auth/send-otp`
- `POST /data/auth/send-otp-generic`
- `POST /data/auth/verify-otp`
- `POST /data/auth/verify-otp-generic`
- `POST /data/chargers`
- `PUT /data/chargers/:id`
- `POST /data/crm-requests`
- `PATCH /data/crm-requests/:id`
- `POST /data/crm-requests/:id`
- `PUT /data/crm-requests/:id`
- `POST /data/crm-requests/:id/action`
- `POST /data/crm-requests/:id/reject`
- `POST /data/crm/charger/update-request`
- `PATCH /data/crm/chargers/:id`
- `PUT /data/crm/chargers/:id`
- `PATCH /data/crm/chargers/:id/update`
- `POST /data/crm/chargers/:id/update`
- `POST /data/crm/chargers/request`
- `POST /data/crm/chargers/submit`
- `POST /data/crm/chargers/update`
- `PATCH /data/crm/onboarding/:id`
- `POST /data/crm/onboarding/:id`
- `PUT /data/crm/onboarding/:id`
- `PATCH /data/crm/onboarding/:id/charger`
- `POST /data/crm/onboarding/:id/charger`
- `PUT /data/crm/onboarding/:id/charger`
- `PATCH /data/crm/onboarding/:id/owner`
- `POST /data/crm/onboarding/:id/owner`
- `PUT /data/crm/onboarding/:id/owner`
- `POST /data/crm/onboarding/:id/reject`
- `PATCH /data/crm/onboarding/:id/station`
- `POST /data/crm/onboarding/:id/station`
- `PUT /data/crm/onboarding/:id/station`
- `PATCH /data/crm/onboarding/:id/update`
- `POST /data/crm/onboarding/:id/update`
- `PUT /data/crm/onboarding/:id/update`
- `POST /data/crm/onboarding/charger/:id`
- `POST /data/crm/onboarding/charger/:id/update`
- `POST /data/crm/onboarding/owner/:id`
- `POST /data/crm/onboarding/owner/:id/update`
- `POST /data/crm/onboarding/station/:id`
- `POST /data/crm/onboarding/station/:id/update`
- `POST /data/crm/onboarding/submit`
- `POST /data/crm/onboarding/upload`
- `PATCH /data/crm/owners/:id`
- `POST /data/crm/owners/:id`
- `PUT /data/crm/owners/:id`
- `PATCH /data/crm/owners/:id/update`
- `POST /data/crm/owners/:id/update`
- `POST /data/crm/requests`
- `PATCH /data/crm/requests/:id`
- `POST /data/crm/requests/:id`
- `PUT /data/crm/requests/:id`
- `POST /data/crm/requests/:id/update`
- `PATCH /data/crm/stations/:id`
- `POST /data/crm/stations/:id`
- `PUT /data/crm/stations/:id`
- `POST /data/crm/stations/:stationId/chargers`
- `POST /data/crm/stations/:stationId/chargers/request`
- `PATCH /data/crm/stations/:id/update`
- `POST /data/crm/stations/:id/update`
- `POST /data/ev/account/delete-request`
- `POST /data/ev/admin/payment-gateways/reorder`
- `POST /data/ev/auth/apple`
- `POST /data/ev/auth/google`
- `POST /data/ev/auth/login`
- `POST /data/ev/auth/login-otp`
- `POST /data/ev/auth/register`
- `POST /data/ev/auth/send-otp`
- `POST /data/ev/auth/signout`
- `POST /data/ev/auth/signup`
- `POST /data/ev/auth/verify-otp`
- `POST /data/ev/bookings/:id/cancel`
- `PUT /data/ev/bookings/:id/cancel`
- `POST /data/ev/bookings/:bookingId/invoice/download`
- `POST /data/ev/bookings/:id/pay`
- `POST /data/ev/bookings/:id/rebook`
- `POST /data/ev/charger/:chargerId/clear-cache`
- `GET /data/ev/charging/:bookingId/socket`
- `POST /data/ev/invoices/:bookingId/download`
- `POST /data/ev/invoices/booking/:bookingId/download`
- `POST /data/ev/invoices/download/:bookingId`
- `POST /data/ev/jigropay/verify/:txnid`
- `POST /data/ev/notifications`
- `DELETE /data/ev/notifications/delete-all`
- `DELETE /data/ev/notifications/item/:id`
- `PUT /data/ev/notifications/item/:id/read`
- `PUT /data/ev/notifications/read-all`
- `POST /data/ev/payu/failure`
- `POST /data/ev/payu/sdk/verify`
- `POST /data/ev/payu/success`
- `PUT /data/ev/policy`
- `PUT /data/ev/profile`
- `PUT /data/ev/profile/:userId`
- `POST /data/ev/profile/change-password`
- `DELETE /data/ev/profile/delete-account`
- `POST /data/ev/profile/password/reset`
- `POST /data/ev/profile/password/send-otp`
- `POST /data/ev/ratings/:id/dislike`
- `POST /data/ev/ratings/:id/like`
- `POST /data/ev/security/biometric`
- `POST /data/ev/security/biometric/login`
- `POST /data/ev/security/mpin/forgot`
- `POST /data/ev/security/mpin/send-otp`
- `POST /data/ev/security/mpin/set`
- `POST /data/ev/security/mpin/update`
- `POST /data/ev/security/mpin/verify`
- `PUT /data/ev/support/:id/resolve`
- `PUT /data/ev/support/:id/status`
- `PUT /data/ev/user/fcm-token`
- `PUT /data/ev/vehicles/:id/active`
- `POST /data/ev/wallet/topup/:id/confirm`
- `PUT /data/ev/wallet/topup/:id/status`
- `POST /data/finance/commission`
- `PUT /data/finance/commission/station/:id`
- `POST /data/marketing/campaign`
- `POST /data/marketing/notifications`
- `PUT /data/settings/profile`
- `PUT /data/station-owner/chargers/:id`
- `POST /data/station-owner/marketing/offers`
- `PUT /data/station-owner/marketing/offers/:id`
- `POST /data/station-owner/settlements/request`
- `POST /data/superadmin/approvals/:id/action`
- `POST /data/superadmin/charger-requests/:id/action`
- `POST /data/superadmin/charger-requests/:id/approve`
- `POST /data/superadmin/charger-requests/:id/reject`
- `POST /data/superadmin/chargers`
- `DELETE /data/superadmin/chargers/:id`
- `PUT /data/superadmin/chargers/:id`
- `DELETE /data/superadmin/chargers/:id/purge-data`
- `POST /data/superadmin/chargers/:id/purge-data`
- `POST /data/superadmin/chargers/:id/status`
- `PUT /data/superadmin/chargers/:id/status`
- `POST /data/superadmin/crm-requests/:id/action`
- `POST /data/superadmin/crm-requests/:id/reject`
- `DELETE /data/superadmin/expenses/:id`
- `PUT /data/superadmin/expenses/:id`
- `POST /data/superadmin/finance/commission`
- `PUT /data/superadmin/finance/commission/station/:id`
- `POST /data/superadmin/marketing/campaign`
- `POST /data/superadmin/masters/charger-types`
- `POST /data/superadmin/masters/commissions`
- `DELETE /data/superadmin/masters/commissions/:id`
- `PUT /data/superadmin/masters/commissions/:id`
- `POST /data/superadmin/masters/connector-types`
- `POST /data/superadmin/masters/document-types`
- `DELETE /data/superadmin/masters/document-types/:id`
- `PUT /data/superadmin/masters/document-types/:id`
- `PUT /data/superadmin/masters/locations/:id`
- `POST /data/superadmin/masters/notification-templates`
- `DELETE /data/superadmin/masters/notification-templates/:id`
- `PUT /data/superadmin/masters/notification-templates/:id`
- `POST /data/superadmin/masters/offer-categories`
- `DELETE /data/superadmin/masters/offer-categories/:id`
- `PUT /data/superadmin/masters/offer-categories/:id`
- `POST /data/superadmin/masters/pricing-plans`
- `POST /data/superadmin/masters/station-types`
- `POST /data/superadmin/masters/support-categories`
- `DELETE /data/superadmin/masters/support-categories/:id`
- `PUT /data/superadmin/masters/support-categories/:id`
- `POST /data/superadmin/masters/vehicle/brands`
- `DELETE /data/superadmin/masters/vehicle/brands/:id`
- `PUT /data/superadmin/masters/vehicle/brands/:id`
- `POST /data/superadmin/masters/vehicle/models`
- `DELETE /data/superadmin/masters/vehicle/models/:id`
- `PUT /data/superadmin/masters/vehicle/models/:id`
- `POST /data/superadmin/public/partner-requests`
- `POST /data/superadmin/public/queries`
- `DELETE /data/superadmin/settings/devices/:deviceId`
- `PUT /data/superadmin/settings/profile`
- `POST /data/superadmin/settings/roles`
- `PUT /data/superadmin/settings/roles/:id`
- `POST /data/superadmin/settings/roles/:id/permissions`
- `PUT /data/superadmin/settings/station`
- `POST /data/superadmin/settlements/:id/approve`
- `POST /data/superadmin/settlements/:id/pay`
- `POST /data/superadmin/settlements/:id/reject`
- `POST /data/superadmin/stations`
- `DELETE /data/superadmin/stations/:id`
- `PUT /data/superadmin/stations/:id`
- `POST /data/superadmin/support-tickets`
- `DELETE /data/superadmin/support-tickets/:id`
- `POST /data/superadmin/support-tickets/:id/assign`
- `PUT /data/superadmin/support-tickets/:id/assign`
- `POST /data/superadmin/support-tickets/:id/escalate`
- `POST /data/superadmin/support-tickets/:id/in-progress`
- `POST /data/superadmin/support-tickets/:id/reassign`
- `POST /data/superadmin/support-tickets/:id/reply`
- `POST /data/superadmin/support-tickets/:id/request-to-superadmin`
- `POST /data/superadmin/support-tickets/:id/resolve`
- `POST /data/superadmin/support-tickets/:id/status`
- `PUT /data/superadmin/support-tickets/:id/status`
- `PUT /data/superadmin/systemConfig`
- `POST /data/superadmin/tickets`
- `DELETE /data/superadmin/tickets/:id`
- `POST /data/superadmin/tickets/:id/assign`
- `POST /data/superadmin/tickets/:id/in-progress`
- `POST /data/superadmin/tickets/:id/reassign`
- `POST /data/superadmin/tickets/:id/reply`
- `POST /data/superadmin/tickets/:id/resolve`
- `POST /data/superadmin/users`
- `PUT /data/superadmin/users/:id`
- `POST /data/superadmin/users/:id/block`
- `POST /data/superadmin/users/:id/force-logout`
- `POST /data/superadmin/users/:id/permissions`
- `POST /data/superadmin/users/:id/reset-mpin`
- `DELETE /data/superadmin/users/admins/:id`
- `POST /data/superadmin/users/admins/:id/deactivate`
- `POST /data/superadmin/users/check-exists`
- `DELETE /data/superadmin/users/ev/:id`
- `POST /data/superadmin/users/ev/:id/deactivate`
- `POST /data/superadmin/users/ev/register`
- `POST /data/superadmin/users/land-owners`
- `DELETE /data/superadmin/users/land-owners/:id`
- `PUT /data/superadmin/users/land-owners/:id`
- `POST /data/superadmin/users/owners`
- `DELETE /data/superadmin/users/owners/:id`
- `PUT /data/superadmin/users/owners/:id`
- `POST /data/superadmin/users/owners/:id/reset`
- `POST /data/superadmin/users/owners/:id/suspend`
- `POST /data/superadmin/users/station-owners`
- `DELETE /data/superadmin/users/station-owners/:id`
- `PUT /data/superadmin/users/station-owners/:id`
- `DELETE /data/superadmin/users/technicians/:id`
- `POST /data/superadmin/users/technicians/:id/assign-stations`
- `POST /data/superadmin/users/technicians/:id/deactivate`
- `POST /data/superadmin/users/technicians/:id/status`
- `DELETE /data/superadmin/website/partner-requests/:id`
- `POST /data/support-tickets`
- `POST /data/support-tickets/:id/assign`
- `PUT /data/support-tickets/:id/assign`
- `POST /data/support-tickets/:id/escalate`
- `POST /data/support-tickets/:id/in-progress`
- `POST /data/support-tickets/:id/request-to-superadmin`
- `POST /data/support-tickets/:id/resolve`
- `POST /data/support-tickets/:id/status`
- `PUT /data/support-tickets/:id/status`
- `POST /data/tickets/:id/assign`
- `POST /data/users/owners`
- `DELETE /data/users/owners/:id`
- `PUT /data/users/owners/:id`
- `POST /data/users/technicians/:id/assign-stations`
- `POST /data/users/technicians/:id/status`
- `GET /uploads/*`
- `POST /v1/auth/mpin/change`
- `POST /v1/auth/mpin/reset`
- `POST /v1/auth/social/apple`
- `POST /v1/auth/social/google`
- `POST /v1/mpin/change`
- `POST /v1/mpin/reset`
- `POST /v1/mpin/reset/request`
- `POST /v1/mpin/setup`
- `POST /v1/mpin/verify`
- `POST /v1/user/contact/request`
- `POST /v1/user/contact/verify`
