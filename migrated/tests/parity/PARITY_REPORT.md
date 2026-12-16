# Dual-Server Full-Inventory Parity Report

Generated: 2026-12-16T10:46:08.787Z
Old Server: Fastify (`apps/Server`, port `18080`, DB `jakhar_parity_old`)
New Server: Express (`migrated`, port `28080`, DB `jakhar_parity_new`)

## Summary
- **Total Endpoints & WS Flows Tested:** 696
- **Matches:** 680
- **Mismatches:** 16
- **Old Fastify Core Inventory Coverage:** 669 / 1117 (448 remaining mutating/specialty operations untested here)
- **OpenAPI Spec Operations Covered (of 1317):** 672 (645 untested)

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

### Group10 GET /data/admin/approvals (`GET /data/admin/approvals` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.length",
    "oldVal": 2,
    "newVal": 1
  }
]
```

### Group10 GET /data/admin/dashboard/recent-activity (`GET /data/admin/dashboard/recent-activity` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[3].description",
    "oldVal": "Wallet recharged ?120 by Harshit Saini",
    "newVal": "Wallet recharged ₹120 by Harshit Saini"
  },
  {
    "path": "$body[4].description",
    "oldVal": "Wallet recharged ?150 by Harshit Saini",
    "newVal": "Wallet recharged ₹150 by Harshit Saini"
  },
  {
    "path": "$body[5].description",
    "oldVal": "Wallet recharged ?50 by Harshit Saini",
    "newVal": "Wallet recharged ₹50 by Harshit Saini"
  },
  {
    "path": "$body[7].description",
    "oldVal": "Wallet recharged ?61.79 by Nitin Soni",
    "newVal": "Wallet recharged ₹61.79 by Nitin Soni"
  },
  {
    "path": "$body[8].description",
    "oldVal": "Wallet recharged ?100 by Nitin Soni",
    "newVal": "Wallet recharged ₹100 by Nitin Soni"
  }
]
```

### Group10 GET /data/admin/operational-notifications (`GET /data/admin/operational-notifications` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.length",
    "oldVal": 11,
    "newVal": 12
  },
  {
    "path": "$body[3].category",
    "oldVal": "<MISSING>",
    "newVal": "campaign"
  },
  {
    "path": "$body[3].desc",
    "oldVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>",
    "newVal": "Use code PARITYOWN56160 to get discount on your next charge!"
  },
  {
    "path": "$body[3].isCampaign",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body[3].message",
    "oldVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>",
    "newVal": "Use code PARITYOWN56160 to get discount on your next charge!"
  },
  {
    "path": "$body[3].route",
    "oldVal": "/tickets",
    "newVal": "/notifications"
  },
  {
    "path": "$body[3].title",
    "oldVal": "Station Owner Support Ticket",
    "newVal": "🎉 New Special Offer: PARITYOWN56160"
  },
  {
    "path": "$body[3].type",
    "oldVal": "support_ticket",
    "newVal": "offer"
  },
  {
    "path": "$body[4].desc",
    "oldVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>"
  },
  {
    "path": "$body[4].message",
    "oldVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>"
  },
  {
    "path": "$body[4].title",
    "oldVal": "Support Ticket Alert",
    "newVal": "Station Owner Support Ticket"
  },
  {
    "path": "$body[5].desc",
    "oldVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline.",
    "newVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting"
  },
  {
    "path": "$body[5].message",
    "oldVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline.",
    "newVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting"
  },
  {
    "path": "$body[5].route",
    "oldVal": "/network/chargers",
    "newVal": "/tickets"
  },
  {
    "path": "$body[5].title",
    "oldVal": "Charger Fault Alert",
    "newVal": "Support Ticket Alert"
  },
  {
    "path": "$body[5].type",
    "oldVal": "charger_fault",
    "newVal": "support_ticket"
  },
  {
    "path": "$body[6].category",
    "oldVal": "campaign",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[6].desc",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst",
    "newVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline."
  },
  {
    "path": "$body[6].isCampaign",
    "oldVal": true,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[6].message",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst",
    "newVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline."
  },
  {
    "path": "$body[6].route",
    "oldVal": "/notifications",
    "newVal": "/network/chargers"
  },
  {
    "path": "$body[6].title",
    "oldVal": "Station Owner Support Ticket",
    "newVal": "Charger Fault Alert"
  },
  {
    "path": "$body[6].type",
    "oldVal": "support_ticket",
    "newVal": "charger_fault"
  },
  {
    "path": "$body[7].desc",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Settlement Issue - Issue find\n",
    "newVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst"
  },
  {
    "path": "$body[7].message",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Settlement Issue - Issue find\n",
    "newVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst"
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
    "path": "$body.data.mpin",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.password",
    "oldVal": null,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/ev/profile/:userId (`GET /data/ev/profile/4d069cf8-3b5f-4457-9187-bbbaecc054c0` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.mpin",
    "oldVal": null,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.password",
    "oldVal": null,
    "newVal": "<MISSING>"
  }
]
```

### Group10 GET /data/ev/wallet/topups (`GET /data/ev/wallet/topups` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.data[1].gatewayRef",
    "oldVal": "Not Found",
    "newVal": null
  },
  {
    "path": "$body.data.data[1].status",
    "oldVal": "pending",
    "newVal": "processing"
  }
]
```

### Group10 GET /data/operational-notifications (`GET /data/operational-notifications` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.length",
    "oldVal": 11,
    "newVal": 12
  },
  {
    "path": "$body[3].category",
    "oldVal": "<MISSING>",
    "newVal": "campaign"
  },
  {
    "path": "$body[3].desc",
    "oldVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>",
    "newVal": "Use code PARITYOWN56160 to get discount on your next charge!"
  },
  {
    "path": "$body[3].isCampaign",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body[3].message",
    "oldVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>",
    "newVal": "Use code PARITYOWN56160 to get discount on your next charge!"
  },
  {
    "path": "$body[3].route",
    "oldVal": "/tickets",
    "newVal": "/notifications"
  },
  {
    "path": "$body[3].title",
    "oldVal": "Station Owner Support Ticket",
    "newVal": "🎉 New Special Offer: PARITYOWN56160"
  },
  {
    "path": "$body[3].type",
    "oldVal": "support_ticket",
    "newVal": "offer"
  },
  {
    "path": "$body[4].desc",
    "oldVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>"
  },
  {
    "path": "$body[4].message",
    "oldVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>"
  },
  {
    "path": "$body[4].title",
    "oldVal": "Support Ticket Alert",
    "newVal": "Station Owner Support Ticket"
  },
  {
    "path": "$body[5].desc",
    "oldVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline.",
    "newVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting"
  },
  {
    "path": "$body[5].message",
    "oldVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline.",
    "newVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting"
  },
  {
    "path": "$body[5].route",
    "oldVal": "/network/chargers",
    "newVal": "/tickets"
  },
  {
    "path": "$body[5].title",
    "oldVal": "Charger Fault Alert",
    "newVal": "Support Ticket Alert"
  },
  {
    "path": "$body[5].type",
    "oldVal": "charger_fault",
    "newVal": "support_ticket"
  },
  {
    "path": "$body[6].category",
    "oldVal": "campaign",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[6].desc",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst",
    "newVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline."
  },
  {
    "path": "$body[6].isCampaign",
    "oldVal": true,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[6].message",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst",
    "newVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline."
  },
  {
    "path": "$body[6].route",
    "oldVal": "/notifications",
    "newVal": "/network/chargers"
  },
  {
    "path": "$body[6].title",
    "oldVal": "Station Owner Support Ticket",
    "newVal": "Charger Fault Alert"
  },
  {
    "path": "$body[6].type",
    "oldVal": "support_ticket",
    "newVal": "charger_fault"
  },
  {
    "path": "$body[7].desc",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Settlement Issue - Issue find\n",
    "newVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst"
  },
  {
    "path": "$body[7].message",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Settlement Issue - Issue find\n",
    "newVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst"
  }
]
```

### Group10 GET /data/station-owner/notifications (`GET /data/station-owner/notifications` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.length",
    "oldVal": 6,
    "newVal": 7
  },
  {
    "path": "$body[0].description",
    "oldVal": "Testing stubbed FCM & notification dispatch",
    "newVal": "Use code PARITYOWN56160 to get discount on your next charge!"
  },
  {
    "path": "$body[0].title",
    "oldVal": "Parity Push Broadcast",
    "newVal": "🎉 New Special Offer: PARITYOWN56160"
  },
  {
    "path": "$body[0].type",
    "oldVal": "Push",
    "newVal": "offer"
  },
  {
    "path": "$body[1].description",
    "oldVal": "Nitin Soni gave a 5-star review for Jigro 240kW EV Station.",
    "newVal": "Testing stubbed FCM & notification dispatch"
  },
  {
    "path": "$body[1].title",
    "oldVal": "New Review",
    "newVal": "Parity Push Broadcast"
  },
  {
    "path": "$body[1].type",
    "oldVal": "review",
    "newVal": "Push"
  },
  {
    "path": "$body[3].description",
    "oldVal": "Support ticket #<GEN_TK> (Charger Fault - Twest etst) has been marked as Resolved by Support Admin.",
    "newVal": "Nitin Soni gave a 5-star review for Jigro 240kW EV Station."
  },
  {
    "path": "$body[3].isRead",
    "oldVal": true,
    "newVal": false
  },
  {
    "path": "$body[3].title",
    "oldVal": "Support Ticket Resolved",
    "newVal": "New Review"
  },
  {
    "path": "$body[3].type",
    "oldVal": "SUPPORT_TICKET",
    "newVal": "review"
  },
  {
    "path": "$body[4].description",
    "oldVal": "Support ticket #<GEN_TK> (Charger Fault - Charger Fault) has been marked as Resolved by Support Admin.",
    "newVal": "Support ticket #<GEN_TK> (Charger Fault - Twest etst) has been marked as Resolved by Support Admin."
  },
  {
    "path": "$body[5].description",
    "oldVal": "Support ticket #<GEN_TK> (Charger Fault - Charger Fault) has been marked as In Progress by Support Admin.",
    "newVal": "Support ticket #<GEN_TK> (Charger Fault - Charger Fault) has been marked as Resolved by Support Admin."
  },
  {
    "path": "$body[5].title",
    "oldVal": "Support Ticket In Progress",
    "newVal": "Support Ticket Resolved"
  }
]
```

### Group10 GET /data/superadmin/operational-notifications (`GET /data/superadmin/operational-notifications` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.length",
    "oldVal": 11,
    "newVal": 12
  },
  {
    "path": "$body[3].category",
    "oldVal": "<MISSING>",
    "newVal": "campaign"
  },
  {
    "path": "$body[3].desc",
    "oldVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>",
    "newVal": "Use code PARITYOWN56160 to get discount on your next charge!"
  },
  {
    "path": "$body[3].isCampaign",
    "oldVal": "<MISSING>",
    "newVal": true
  },
  {
    "path": "$body[3].message",
    "oldVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>",
    "newVal": "Use code PARITYOWN56160 to get discount on your next charge!"
  },
  {
    "path": "$body[3].route",
    "oldVal": "/tickets",
    "newVal": "/notifications"
  },
  {
    "path": "$body[3].title",
    "oldVal": "Station Owner Support Ticket",
    "newVal": "🎉 New Special Offer: PARITYOWN56160"
  },
  {
    "path": "$body[3].type",
    "oldVal": "support_ticket",
    "newVal": "offer"
  },
  {
    "path": "$body[4].desc",
    "oldVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>"
  },
  {
    "path": "$body[4].message",
    "oldVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting",
    "newVal": "Ticket #<GEN_TK> (Quemby Heath): Dispute on Settlement #<GEN_SET>"
  },
  {
    "path": "$body[4].title",
    "oldVal": "Support Ticket Alert",
    "newVal": "Station Owner Support Ticket"
  },
  {
    "path": "$body[5].desc",
    "oldVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline.",
    "newVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting"
  },
  {
    "path": "$body[5].message",
    "oldVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline.",
    "newVal": "Ticket #<GEN_UUID> (Harshit Saini): Charging Issue - Charger not starting"
  },
  {
    "path": "$body[5].route",
    "oldVal": "/network/chargers",
    "newVal": "/tickets"
  },
  {
    "path": "$body[5].title",
    "oldVal": "Charger Fault Alert",
    "newVal": "Support Ticket Alert"
  },
  {
    "path": "$body[5].type",
    "oldVal": "charger_fault",
    "newVal": "support_ticket"
  },
  {
    "path": "$body[6].category",
    "oldVal": "campaign",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[6].desc",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst",
    "newVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline."
  },
  {
    "path": "$body[6].isCampaign",
    "oldVal": true,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[6].message",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst",
    "newVal": "Charger CHG-240-01 on Station STN-JIGRO-240 is currently offline."
  },
  {
    "path": "$body[6].route",
    "oldVal": "/notifications",
    "newVal": "/network/chargers"
  },
  {
    "path": "$body[6].title",
    "oldVal": "Station Owner Support Ticket",
    "newVal": "Charger Fault Alert"
  },
  {
    "path": "$body[6].type",
    "oldVal": "support_ticket",
    "newVal": "charger_fault"
  },
  {
    "path": "$body[7].desc",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Settlement Issue - Issue find\n",
    "newVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst"
  },
  {
    "path": "$body[7].message",
    "oldVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Settlement Issue - Issue find\n",
    "newVal": "Station Owner (Quemby Heath) raised ticket #<GEN_TK>: Charger Fault - Twest etst"
  }
]
```

### Group10 GET /payout-test (`GET /payout-test` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$text",
    "oldVal": "\n<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"UTF-8\">\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n  <title>PayU Payout — Interactive Testing Dashboard</title>\n  <link rel=\"preconnect\" href=\"https://fonts.googleapis.com\">\n  <link rel=\"preconnect\" href=\"https:/",
    "newVal": "<!DOCTYPE html>\n<html lang=\"en\">\n<head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\"><title>PayU Payout — Interactive Testing Dashboard</title></head>\n<body><h1>PayU Payout Interactive Testing Dashboard</h1><p>Use /data/ev/payu/payout/* endpoints to test"
  }
]
```

### Group10 GET /payu-test (`GET /payu-test` — Group10/InventoryGET)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$text",
    "oldVal": "\n<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"UTF-8\">\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n  <title>PayU Payment Gateway — Interactive Tester</title>\n  <link rel=\"preconnect\" href=\"https://fonts.googleapis.com\">\n  <link rel=\"preconnect\" href=\"https://f",
    "newVal": "<!DOCTYPE html>\n<html lang=\"en\">\n<head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\"><title>PayU Payment Gateway — Interactive Tester</title></head>\n<body><h1>PayU Payment Gateway Interactive Tester</h1><p>Use /data/ev/payu/initiate to test sandbox check"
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
- `POST /data/superadmin/settlements/:id/pay`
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
