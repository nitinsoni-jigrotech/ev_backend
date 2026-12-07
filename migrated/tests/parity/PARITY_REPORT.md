# Phase 4 Dual-Server Parity Report

Generated: 2026-12-07T16:21:51.109Z
Old Server: Fastify (`apps/Server`, port `18080`, DB `jakhar_parity_old`)
New Server: Express (`migrated`, port `28080`, DB `jakhar_parity_new`)

## Summary
- **Total Endpoints & WS Flows Tested:** 139
- **Matches:** 106
- **Mismatches:** 33
- **Swagger Untested Operations:** 129 / 176

## Mismatches (Exact Diffs)

### GET /data/ocpprouter/websocket (`GET /data/ocpprouter/websocket` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[0].port",
    "oldVal": 18081,
    "newVal": 28081
  },
  {
    "path": "$body[1].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body[1].port",
    "oldVal": 18082,
    "newVal": 28082
  }
]
```

### GET /data/ocpprouter/systemConfig (`GET /data/ocpprouter/systemConfig` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.centralSystem.port",
    "oldVal": 18080,
    "newVal": 28080
  },
  {
    "path": "$body.database.database",
    "oldVal": "jakhar_parity_old",
    "newVal": "jakhar_parity_new"
  },
  {
    "path": "$body.database.pool",
    "oldVal": {},
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.fileAccess.local.defaultFilePath",
    "oldVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\old-cfg",
    "newVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\new-cfg"
  },
  {
    "path": "$body.modules.transactions.requests.length",
    "oldVal": 7,
    "newVal": 6
  },
  {
    "path": "$body.modules.transactions.requests[3]",
    "oldVal": "MeterValues",
    "newVal": "StartTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[4]",
    "oldVal": "StartTransaction",
    "newVal": "StopTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[5]",
    "oldVal": "StopTransaction",
    "newVal": "NotifySettlement"
  },
  {
    "path": "$body.rbacRulesFileName",
    "oldVal": "<MISSING>",
    "newVal": "rbac-rules.json"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.accountKeyFilePath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\certificates\\acme_account_key.pem",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\certificates\\acme_account_key.pem"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.email",
    "oldVal": "test@citrineos.com",
    "newVal": "admin@jakhar.local"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientId",
    "oldVal": "YOUR_CLIENT_ID",
    "newVal": "HUBJECT_CLIENT_ID_NOT_SET"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientSecret",
    "oldVal": "YOUR_CLIENT_SECRET",
    "newVal": "HUBJECT_CLIENT_SECRET_NOT_SET"
  },
  {
    "path": "$body.util.messageBroker.amqp.exchange",
    "oldVal": "parity_old",
    "newVal": "parity_new"
  },
  {
    "path": "$body.util.messageBroker.amqp.url",
    "oldVal": "amqp://guest:guest@127.0.0.1:5672/parity_old",
    "newVal": "amqp://guest:guest@127.0.0.1:5672/parity_new"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].port",
    "oldVal": 18081,
    "newVal": 28081
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].port",
    "oldVal": 18082,
    "newVal": 28082
  },
  {
    "path": "$body.util.swagger.logoPath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\logo.png",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\logo.png"
  }
]
```

### GET /data/certificates/systemConfig (`GET /data/certificates/systemConfig` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.centralSystem.port",
    "oldVal": 18080,
    "newVal": 28080
  },
  {
    "path": "$body.database.database",
    "oldVal": "jakhar_parity_old",
    "newVal": "jakhar_parity_new"
  },
  {
    "path": "$body.database.pool",
    "oldVal": {},
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.fileAccess.local.defaultFilePath",
    "oldVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\old-cfg",
    "newVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\new-cfg"
  },
  {
    "path": "$body.modules.transactions.requests.length",
    "oldVal": 7,
    "newVal": 6
  },
  {
    "path": "$body.modules.transactions.requests[3]",
    "oldVal": "MeterValues",
    "newVal": "StartTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[4]",
    "oldVal": "StartTransaction",
    "newVal": "StopTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[5]",
    "oldVal": "StopTransaction",
    "newVal": "NotifySettlement"
  },
  {
    "path": "$body.rbacRulesFileName",
    "oldVal": "<MISSING>",
    "newVal": "rbac-rules.json"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.accountKeyFilePath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\certificates\\acme_account_key.pem",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\certificates\\acme_account_key.pem"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.email",
    "oldVal": "test@citrineos.com",
    "newVal": "admin@jakhar.local"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientId",
    "oldVal": "YOUR_CLIENT_ID",
    "newVal": "HUBJECT_CLIENT_ID_NOT_SET"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientSecret",
    "oldVal": "YOUR_CLIENT_SECRET",
    "newVal": "HUBJECT_CLIENT_SECRET_NOT_SET"
  },
  {
    "path": "$body.util.messageBroker.amqp.exchange",
    "oldVal": "parity_old",
    "newVal": "parity_new"
  },
  {
    "path": "$body.util.messageBroker.amqp.url",
    "oldVal": "amqp://guest:guest@127.0.0.1:5672/parity_old",
    "newVal": "amqp://guest:guest@127.0.0.1:5672/parity_new"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].port",
    "oldVal": 18081,
    "newVal": 28081
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].port",
    "oldVal": 18082,
    "newVal": 28082
  },
  {
    "path": "$body.util.swagger.logoPath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\logo.png",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\logo.png"
  }
]
```

### GET /data/configuration/systemConfig (`GET /data/configuration/systemConfig` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.centralSystem.port",
    "oldVal": 18080,
    "newVal": 28080
  },
  {
    "path": "$body.database.database",
    "oldVal": "jakhar_parity_old",
    "newVal": "jakhar_parity_new"
  },
  {
    "path": "$body.database.pool",
    "oldVal": {},
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.fileAccess.local.defaultFilePath",
    "oldVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\old-cfg",
    "newVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\new-cfg"
  },
  {
    "path": "$body.modules.transactions.requests.length",
    "oldVal": 7,
    "newVal": 6
  },
  {
    "path": "$body.modules.transactions.requests[3]",
    "oldVal": "MeterValues",
    "newVal": "StartTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[4]",
    "oldVal": "StartTransaction",
    "newVal": "StopTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[5]",
    "oldVal": "StopTransaction",
    "newVal": "NotifySettlement"
  },
  {
    "path": "$body.rbacRulesFileName",
    "oldVal": "<MISSING>",
    "newVal": "rbac-rules.json"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.accountKeyFilePath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\certificates\\acme_account_key.pem",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\certificates\\acme_account_key.pem"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.email",
    "oldVal": "test@citrineos.com",
    "newVal": "admin@jakhar.local"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientId",
    "oldVal": "YOUR_CLIENT_ID",
    "newVal": "HUBJECT_CLIENT_ID_NOT_SET"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientSecret",
    "oldVal": "YOUR_CLIENT_SECRET",
    "newVal": "HUBJECT_CLIENT_SECRET_NOT_SET"
  },
  {
    "path": "$body.util.messageBroker.amqp.exchange",
    "oldVal": "parity_old",
    "newVal": "parity_new"
  },
  {
    "path": "$body.util.messageBroker.amqp.url",
    "oldVal": "amqp://guest:guest@127.0.0.1:5672/parity_old",
    "newVal": "amqp://guest:guest@127.0.0.1:5672/parity_new"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].port",
    "oldVal": 18081,
    "newVal": 28081
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].port",
    "oldVal": 18082,
    "newVal": 28082
  },
  {
    "path": "$body.util.swagger.logoPath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\logo.png",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\logo.png"
  }
]
```

### GET /data/evdriver/systemConfig (`GET /data/evdriver/systemConfig` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.centralSystem.port",
    "oldVal": 18080,
    "newVal": 28080
  },
  {
    "path": "$body.database.database",
    "oldVal": "jakhar_parity_old",
    "newVal": "jakhar_parity_new"
  },
  {
    "path": "$body.database.pool",
    "oldVal": {},
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.fileAccess.local.defaultFilePath",
    "oldVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\old-cfg",
    "newVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\new-cfg"
  },
  {
    "path": "$body.modules.transactions.requests.length",
    "oldVal": 7,
    "newVal": 6
  },
  {
    "path": "$body.modules.transactions.requests[3]",
    "oldVal": "MeterValues",
    "newVal": "StartTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[4]",
    "oldVal": "StartTransaction",
    "newVal": "StopTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[5]",
    "oldVal": "StopTransaction",
    "newVal": "NotifySettlement"
  },
  {
    "path": "$body.rbacRulesFileName",
    "oldVal": "<MISSING>",
    "newVal": "rbac-rules.json"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.accountKeyFilePath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\certificates\\acme_account_key.pem",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\certificates\\acme_account_key.pem"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.email",
    "oldVal": "test@citrineos.com",
    "newVal": "admin@jakhar.local"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientId",
    "oldVal": "YOUR_CLIENT_ID",
    "newVal": "HUBJECT_CLIENT_ID_NOT_SET"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientSecret",
    "oldVal": "YOUR_CLIENT_SECRET",
    "newVal": "HUBJECT_CLIENT_SECRET_NOT_SET"
  },
  {
    "path": "$body.util.messageBroker.amqp.exchange",
    "oldVal": "parity_old",
    "newVal": "parity_new"
  },
  {
    "path": "$body.util.messageBroker.amqp.url",
    "oldVal": "amqp://guest:guest@127.0.0.1:5672/parity_old",
    "newVal": "amqp://guest:guest@127.0.0.1:5672/parity_new"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].port",
    "oldVal": 18081,
    "newVal": 28081
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].port",
    "oldVal": 18082,
    "newVal": 28082
  },
  {
    "path": "$body.util.swagger.logoPath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\logo.png",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\logo.png"
  }
]
```

### GET /data/monitoring/systemConfig (`GET /data/monitoring/systemConfig` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.centralSystem.port",
    "oldVal": 18080,
    "newVal": 28080
  },
  {
    "path": "$body.database.database",
    "oldVal": "jakhar_parity_old",
    "newVal": "jakhar_parity_new"
  },
  {
    "path": "$body.database.pool",
    "oldVal": {},
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.fileAccess.local.defaultFilePath",
    "oldVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\old-cfg",
    "newVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\new-cfg"
  },
  {
    "path": "$body.modules.transactions.requests.length",
    "oldVal": 7,
    "newVal": 6
  },
  {
    "path": "$body.modules.transactions.requests[3]",
    "oldVal": "MeterValues",
    "newVal": "StartTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[4]",
    "oldVal": "StartTransaction",
    "newVal": "StopTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[5]",
    "oldVal": "StopTransaction",
    "newVal": "NotifySettlement"
  },
  {
    "path": "$body.rbacRulesFileName",
    "oldVal": "<MISSING>",
    "newVal": "rbac-rules.json"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.accountKeyFilePath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\certificates\\acme_account_key.pem",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\certificates\\acme_account_key.pem"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.email",
    "oldVal": "test@citrineos.com",
    "newVal": "admin@jakhar.local"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientId",
    "oldVal": "YOUR_CLIENT_ID",
    "newVal": "HUBJECT_CLIENT_ID_NOT_SET"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientSecret",
    "oldVal": "YOUR_CLIENT_SECRET",
    "newVal": "HUBJECT_CLIENT_SECRET_NOT_SET"
  },
  {
    "path": "$body.util.messageBroker.amqp.exchange",
    "oldVal": "parity_old",
    "newVal": "parity_new"
  },
  {
    "path": "$body.util.messageBroker.amqp.url",
    "oldVal": "amqp://guest:guest@127.0.0.1:5672/parity_old",
    "newVal": "amqp://guest:guest@127.0.0.1:5672/parity_new"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].port",
    "oldVal": 18081,
    "newVal": 28081
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].port",
    "oldVal": 18082,
    "newVal": 28082
  },
  {
    "path": "$body.util.swagger.logoPath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\logo.png",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\logo.png"
  }
]
```

### GET /data/transactions/systemConfig (`GET /data/transactions/systemConfig` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.centralSystem.port",
    "oldVal": 18080,
    "newVal": 28080
  },
  {
    "path": "$body.database.database",
    "oldVal": "jakhar_parity_old",
    "newVal": "jakhar_parity_new"
  },
  {
    "path": "$body.database.pool",
    "oldVal": {},
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.fileAccess.local.defaultFilePath",
    "oldVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\old-cfg",
    "newVal": "C:\\Users\\hp\\AppData\\Local\\Temp\\jakhar-parity-OvBD88\\new-cfg"
  },
  {
    "path": "$body.modules.transactions.requests.length",
    "oldVal": 7,
    "newVal": 6
  },
  {
    "path": "$body.modules.transactions.requests[3]",
    "oldVal": "MeterValues",
    "newVal": "StartTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[4]",
    "oldVal": "StartTransaction",
    "newVal": "StopTransaction"
  },
  {
    "path": "$body.modules.transactions.requests[5]",
    "oldVal": "StopTransaction",
    "newVal": "NotifySettlement"
  },
  {
    "path": "$body.rbacRulesFileName",
    "oldVal": "<MISSING>",
    "newVal": "rbac-rules.json"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.accountKeyFilePath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\certificates\\acme_account_key.pem",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\certificates\\acme_account_key.pem"
  },
  {
    "path": "$body.util.certificateAuthority.chargingStationCA.acme.email",
    "oldVal": "test@citrineos.com",
    "newVal": "admin@jakhar.local"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientId",
    "oldVal": "YOUR_CLIENT_ID",
    "newVal": "HUBJECT_CLIENT_ID_NOT_SET"
  },
  {
    "path": "$body.util.certificateAuthority.v2gCA.hubject.clientSecret",
    "oldVal": "YOUR_CLIENT_SECRET",
    "newVal": "HUBJECT_CLIENT_SECRET_NOT_SET"
  },
  {
    "path": "$body.util.messageBroker.amqp.exchange",
    "oldVal": "parity_old",
    "newVal": "parity_new"
  },
  {
    "path": "$body.util.messageBroker.amqp.url",
    "oldVal": "amqp://guest:guest@127.0.0.1:5672/parity_old",
    "newVal": "amqp://guest:guest@127.0.0.1:5672/parity_new"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[0].port",
    "oldVal": 18081,
    "newVal": 28081
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].ignoreAuthenticationHeaders",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.util.networkConnection.websocketServers[1].port",
    "oldVal": 18082,
    "newVal": 28082
  },
  {
    "path": "$body.util.swagger.logoPath",
    "oldVal": "D:\\Node\\JAKHAR_JS\\apps\\Server\\dist\\assets\\logo.png",
    "newVal": "D:\\Node\\JAKHAR_JS\\migrated\\src\\assets\\logo.png"
  }
]
```

### GET /v1/stations (`GET /v1/stations?page=1&limit=5` — Vitest)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.pagination.totalItems",
    "oldVal": 12,
    "newVal": 16
  },
  {
    "path": "$body.data.pagination.totalPages",
    "oldVal": 3,
    "newVal": 4
  },
  {
    "path": "$body.data.stations[2].availabilityLabel",
    "oldVal": "0/6 Available",
    "newVal": "0/20 Available"
  },
  {
    "path": "$body.data.stations[2].connectorTypes.length",
    "oldVal": 1,
    "newVal": 0
  },
  {
    "path": "$body.data.stations[2].distanceKm",
    "oldVal": "2.9 km",
    "newVal": "2.3 km"
  },
  {
    "path": "$body.data.stations[2].fullAddress",
    "oldVal": "Amrapali Circle, Vaishali Nagar, Jaipur, Rajasthan, Jaipur",
    "newVal": "Jaipur, 302021, Jaipur, 302021"
  },
  {
    "path": "$body.data.stations[2].getDirectionUrl",
    "oldVal": "https://www.google.com/maps/dir/?api=1&destination=26.908,75.748",
    "newVal": "https://www.google.com/maps/dir/?api=1&destination=26.9041667,75.7410395"
  },
  {
    "path": "$body.data.stations[2].id",
    "oldVal": "STN-VAISHALI-NGR",
    "newVal": "ST-NEW-108"
  },
  {
    "path": "$body.data.stations[2].isFastCharging",
    "oldVal": true,
    "newVal": false
  },
  {
    "path": "$body.data.stations[2].lat",
    "oldVal": 26.908,
    "newVal": 26.9041667
  },
  {
    "path": "$body.data.stations[2].lng",
    "oldVal": 75.748,
    "newVal": 75.7410395
  },
  {
    "path": "$body.data.stations[2].name",
    "oldVal": "Vaishali Eco Charge Hub",
    "newVal": "Cleo Jensen"
  },
  {
    "path": "$body.data.stations[2].powerLabel",
    "oldVal": "30 kW",
    "newVal": null
  },
  {
    "path": "$body.data.stations[2].priceLabel",
    "oldVal": "₹14.00/Unit",
    "newVal": "₹19.00/Unit"
  },
  {
    "path": "$body.data.stations[2].rating",
    "oldVal": 4.5,
    "newVal": 0
  },
  {
    "path": "$body.data.stations[2].reviewCount",
    "oldVal": 18,
    "newVal": 0
  },
  {
    "path": "$body.data.stations[3].distanceKm",
    "oldVal": "7.0 km",
    "newVal": "2.9 km"
  },
  {
    "path": "$body.data.stations[3].fullAddress",
    "oldVal": "Ashok Nagar, C-Scheme, Jaipur, Rajasthan, Jaipur",
    "newVal": "Amrapali Circle, Vaishali Nagar, Jaipur, Rajasthan, Jaipur"
  },
  {
    "path": "$body.data.stations[3].getDirectionUrl",
    "oldVal": "https://www.google.com/maps/dir/?api=1&destination=26.912,75.801",
    "newVal": "https://www.google.com/maps/dir/?api=1&destination=26.908,75.748"
  },
  {
    "path": "$body.data.stations[3].id",
    "oldVal": "STN-C-SCHEME",
    "newVal": "STN-VAISHALI-NGR"
  },
  {
    "path": "$body.data.stations[3].lat",
    "oldVal": 26.912,
    "newVal": 26.908
  },
  {
    "path": "$body.data.stations[3].lng",
    "oldVal": 75.801,
    "newVal": 75.748
  },
  {
    "path": "$body.data.stations[3].name",
    "oldVal": "C-Scheme Central EV Hub",
    "newVal": "Vaishali Eco Charge Hub"
  },
  {
    "path": "$body.data.stations[3].powerLabel",
    "oldVal": "150 kW",
    "newVal": "30 kW"
  },
  {
    "path": "$body.data.stations[3].priceLabel",
    "oldVal": "₹24.00/Unit",
    "newVal": "₹14.00/Unit"
  }
]
```

### GET /data/ev/stations (`GET /data/ev/stations` — Vitest)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.pagination.totalItems",
    "oldVal": 13,
    "newVal": 16
  },
  {
    "path": "$body.data.stations[0].availabilityLabel",
    "oldVal": "0/3 Available",
    "newVal": "0/6 Available"
  },
  {
    "path": "$body.data.stations[0].connectorAvailabilityLabel",
    "oldVal": "0/3 Guns Available",
    "newVal": "0/6 Guns Available"
  },
  {
    "path": "$body.data.stations[0].distanceKm",
    "oldVal": "0.32",
    "newVal": null
  },
  {
    "path": "$body.data.stations[0].fullAddress",
    "oldVal": "200 Feet Bypass, Ajmer Road Crossing, Jaipur, Rajasthan, Jaipur",
    "newVal": "Ashok Nagar, C-Scheme, Jaipur, Rajasthan, Jaipur"
  },
  {
    "path": "$body.data.stations[0].getDirectionUrl",
    "oldVal": "https://www.google.com/maps/dir/?api=1&destination=26.8833,75.741",
    "newVal": "https://www.google.com/maps/dir/?api=1&destination=26.912,75.801"
  },
  {
    "path": "$body.data.stations[0].id",
    "oldVal": "STN-200FT-BYPASS",
    "newVal": "STN-C-SCHEME"
  },
  {
    "path": "$body.data.stations[0].lat",
    "oldVal": 26.8833,
    "newVal": 26.912
  },
  {
    "path": "$body.data.stations[0].lng",
    "oldVal": 75.741,
    "newVal": 75.801
  },
  {
    "path": "$body.data.stations[0].name",
    "oldVal": "200 Feet Bypass EV Charging Hub",
    "newVal": "C-Scheme Central EV Hub"
  },
  {
    "path": "$body.data.stations[0].powerLabel",
    "oldVal": "60 kW",
    "newVal": "150 kW"
  },
  {
    "path": "$body.data.stations[0].priceLabel",
    "oldVal": "₹18.00/Unit",
    "newVal": "₹24.00/Unit"
  },
  {
    "path": "$body.data.stations[0].rating",
    "oldVal": 4.8,
    "newVal": 4.9
  },
  {
    "path": "$body.data.stations[0].reviewCount",
    "oldVal": 25,
    "newVal": 37
  },
  {
    "path": "$body.data.stations[0].totalConnectors",
    "oldVal": 3,
    "newVal": 6
  },
  {
    "path": "$body.data.stations[1].availabilityLabel",
    "oldVal": "0/20 Available",
    "newVal": "0/3 Available"
  },
  {
    "path": "$body.data.stations[1].connectorAvailabilityLabel",
    "oldVal": "0/20 Guns Available",
    "newVal": "0/3 Guns Available"
  },
  {
    "path": "$body.data.stations[1].connectorTypes.length",
    "oldVal": 0,
    "newVal": 1
  },
  {
    "path": "$body.data.stations[1].distanceKm",
    "oldVal": "2.27",
    "newVal": null
  },
  {
    "path": "$body.data.stations[1].fullAddress",
    "oldVal": "Jaipur, Rajasthan 302021, India, Jaipur, 302021",
    "newVal": "Tonk Road, Jaipur, Rajasthan, Jaipur, 302004"
  },
  {
    "path": "$body.data.stations[1].getDirectionUrl",
    "oldVal": "https://www.google.com/maps/dir/?api=1&destination=26.9041667,75.7410395",
    "newVal": "https://www.google.com/maps/dir/?api=1&destination=26.8,75.8"
  },
  {
    "path": "$body.data.stations[1].id",
    "oldVal": "ST-NEW-3038",
    "newVal": "STN-TEST-18"
  },
  {
    "path": "$body.data.stations[1].isFastCharging",
    "oldVal": false,
    "newVal": true
  },
  {
    "path": "$body.data.stations[1].lat",
    "oldVal": 26.9041667,
    "newVal": 26.8
  },
  {
    "path": "$body.data.stations[1].lng",
    "oldVal": 75.7410395,
    "newVal": 75.8
  }
]
```

### GET /data/ev/stations/filter (`GET /data/ev/stations/filter?minPower=10` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.pagination.pageSize",
    "oldVal": 10,
    "newVal": 20
  },
  {
    "path": "$body.data.pagination.totalItems",
    "oldVal": 13,
    "newVal": 16
  },
  {
    "path": "$body.data.pagination.totalPages",
    "oldVal": 2,
    "newVal": 1
  },
  {
    "path": "$body.data.stations.length",
    "oldVal": 10,
    "newVal": 16
  },
  {
    "path": "$body.data.stations[0].availableChargers",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[0].availableConnectors",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[0].connectorAvailabilityLabel",
    "oldVal": "0/3 Guns Available",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[0].contactNumber",
    "oldVal": "+919876543210",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[0].distanceKm",
    "oldVal": "0.32",
    "newVal": "0.3 km"
  },
  {
    "path": "$body.data.stations[0].isAvailable",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[0].isFavorite",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.stations[0].isFavourite",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[0].lat",
    "oldVal": "<MISSING>",
    "newVal": 26.8833
  },
  {
    "path": "$body.data.stations[0].lng",
    "oldVal": "<MISSING>",
    "newVal": 75.741
  },
  {
    "path": "$body.data.stations[0].totalChargers",
    "oldVal": 1,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[0].totalConnectors",
    "oldVal": 3,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[1].availableChargers",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[1].availableConnectors",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[1].connectorAvailabilityLabel",
    "oldVal": "0/20 Guns Available",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[1].contactNumber",
    "oldVal": "+919876543210",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[1].distanceKm",
    "oldVal": "2.27",
    "newVal": "2.3 km"
  },
  {
    "path": "$body.data.stations[1].isAvailable",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[1].isFavorite",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.stations[1].isFavourite",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[1].lat",
    "oldVal": "<MISSING>",
    "newVal": 26.9041667
  },
  {
    "path": "$body.data.stations[1].lng",
    "oldVal": "<MISSING>",
    "newVal": 75.7410395
  },
  {
    "path": "$body.data.stations[1].totalChargers",
    "oldVal": 0,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.stations[1].totalConnectors",
    "oldVal": 20,
    "newVal": "<MISSING>"
  }
]
```

### GET /data/ev/stations/:id (`GET /data/ev/stations/STN-C-SCHEME` — Vitest)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.chargers[0].availabilityLabel",
    "oldVal": "0/6 Available",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].chargerId",
    "oldVal": "CP004",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[0].available",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.chargers[0].connectors[0].availableSlots",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.data.chargers[0].connectors[0].connectorId",
    "oldVal": "1",
    "newVal": 1
  },
  {
    "path": "$body.data.chargers[0].connectors[0].gunNumber",
    "oldVal": 1,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[0].isAvailable",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[0].maxPower",
    "oldVal": "<MISSING>",
    "newVal": 150
  },
  {
    "path": "$body.data.chargers[0].connectors[0].pricePerUnit",
    "oldVal": 24,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[0].qrData",
    "oldVal": {
      "chargerId": "CP004",
      "connectorId": "1",
      "id": "STN-C-SCHEME",
      "type": "station"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[0].qrPayload",
    "oldVal": "{\"type\":\"station\",\"id\":\"STN-C-SCHEME\",\"chargerId\":\"CP004\",\"connectorId\":\"1\"}",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[0].totalSlots",
    "oldVal": "<MISSING>",
    "newVal": 1
  },
  {
    "path": "$body.data.chargers[0].connectors[1].available",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.chargers[0].connectors[1].availableSlots",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.data.chargers[0].connectors[1].connectorId",
    "oldVal": "2",
    "newVal": 2
  },
  {
    "path": "$body.data.chargers[0].connectors[1].gunNumber",
    "oldVal": 2,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[1].isAvailable",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[1].maxPower",
    "oldVal": "<MISSING>",
    "newVal": 150
  },
  {
    "path": "$body.data.chargers[0].connectors[1].pricePerUnit",
    "oldVal": 24,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[1].qrData",
    "oldVal": {
      "chargerId": "CP004",
      "connectorId": "2",
      "id": "STN-C-SCHEME",
      "type": "station"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[1].qrPayload",
    "oldVal": "{\"type\":\"station\",\"id\":\"STN-C-SCHEME\",\"chargerId\":\"CP004\",\"connectorId\":\"2\"}",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[1].totalSlots",
    "oldVal": "<MISSING>",
    "newVal": 1
  },
  {
    "path": "$body.data.chargers[0].connectors[2].available",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.chargers[0].connectors[2].availableSlots",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.data.chargers[0].connectors[2].connectorId",
    "oldVal": "3",
    "newVal": 3
  },
  {
    "path": "$body.data.chargers[0].connectors[2].gunNumber",
    "oldVal": 3,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[2].isAvailable",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[2].maxPower",
    "oldVal": "<MISSING>",
    "newVal": 150
  },
  {
    "path": "$body.data.chargers[0].connectors[2].pricePerUnit",
    "oldVal": 24,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[2].qrData",
    "oldVal": {
      "chargerId": "CP004",
      "connectorId": "3",
      "id": "STN-C-SCHEME",
      "type": "station"
    },
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[2].qrPayload",
    "oldVal": "{\"type\":\"station\",\"id\":\"STN-C-SCHEME\",\"chargerId\":\"CP004\",\"connectorId\":\"3\"}",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].connectors[2].totalSlots",
    "oldVal": "<MISSING>",
    "newVal": 1
  },
  {
    "path": "$body.data.chargers[0].isAvailable",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].isOnline",
    "oldVal": false,
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].online",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.data.chargers[0].powerLabel",
    "oldVal": "150 kW",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.chargers[0].status",
    "oldVal": "Offline",
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.pricingDetails",
    "oldVal": [
      {
        "key": "dc",
        "rate": 24,
        "rateLabel": "₹24.00/kWh",
        "subtitle": "Up to 150 kW",
        "title": "Fast Charging (DC)",
        "unit": "kWh"
      },
      {
        "key": "session",
        "rate": 20,
        "rateLabel": "₹20.00/session",
        "subtitle": "Per session",
        "title": "Session Charges",
        "unit": "session"
      },
      {
        "key": "convenience",
        "rate": 15,
        "rateLabel": "₹15.00/session",
        "subtitle": "Platform fee",
        "title": "Convenience Fee",
        "unit": "session"
      }
    ],
    "newVal": "<MISSING>"
  },
  {
    "path": "$body.data.reviews",
    "oldVal": [
      {
        "comment": "",
        "createdAt": "<VOLATILE:string>",
        "id": "d5ef3868-df7b-44f9-aa9e-53ab2aca7b78",
        "rating": 5,
        "userAvatar": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c",
        "userName": "Harshit Saini"
      },
      {
        "comment": "",
        "createdAt": "<VOLATILE:string>",
        "id": "29810d74-dc27-4eb0-a3a2-5f86033cb680",
        "rating": 5,
        "userAvatar": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c",
        "userName": "Harshit Saini"
      },
      {
        "comment": "",
        "createdAt": "<VOLATILE:string>",
        "id": "1cf41b6b-09cf-4737-9620-c76727e0ceae",
        "rating": 5,
        "userAvatar": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c",
        "userName": "Harshit Saini"
      },
      {
        "comment": "",
        "createdAt": "<VOLATILE:string>",
        "id": "acc86bc7-3479-4fe3-99a5-1d1093a10095",
        "rating": 5,
        "userAvatar": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c",
        "userName": "Harshit Saini"
      },
      {
        "comment": "",
        "createdAt": "<VOLATILE:string>",
        "id": "77ce33dc-9a08-4c87-b6da-025d211bd9d0",
        "rating": 5,
        "userAvatar": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c",
        "userName": "Harshit Saini"
      }
    ],
    "newVal": "<MISSING>"
  }
]
```

### GET /data/ev/stations/:id/chargers (`GET /data/ev/stations/STN-C-SCHEME/chargers` — Vitest)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data[0].chargerType",
    "oldVal": "<MISSING>",
    "newVal": null
  }
]
```

### GET /data/ev/stations/:id/slots (`GET /data/ev/stations/STN-C-SCHEME/slots` — Vitest)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.dates[1].slots[0].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[1].slots[1].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[1].slots[2].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[1].slots[3].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[1].slots[4].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[1].slots[5].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[1].slots[6].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[1].slots[7].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[1].slots[8].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[1].slots[9].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[2].slots[0].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[2].slots[1].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[2].slots[2].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[2].slots[3].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[2].slots[4].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[2].slots[5].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[2].slots[6].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[2].slots[7].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[2].slots[8].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[2].slots[9].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[3].slots[0].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[3].slots[1].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[3].slots[2].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[3].slots[3].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  },
  {
    "path": "$body.data.dates[3].slots[4].status",
    "oldVal": "AVAILABLE",
    "newVal": "available"
  }
]
```

### GET /data/ev/home (`GET /data/ev/home` — Vitest)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.nearbyStations[0].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data.nearbyStations[1].availabilityLabel",
    "oldVal": "0/0 Available",
    "newVal": "0/20 Available"
  },
  {
    "path": "$body.data.nearbyStations[2].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data.nearbyStations[3].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data.nearbyStations[4].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data.nearbyStations[4].connectorTypes[0]",
    "oldVal": "Connector",
    "newVal": "DC"
  },
  {
    "path": "$body.data.nearbyStations[5].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data.nearbyStations[6].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data.nearbyStations[7].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.data.nearbyStations[8].availabilityLabel",
    "oldVal": "0/2 Available",
    "newVal": "0/20 Available"
  },
  {
    "path": "$body.data.nearbyStations[9].availabilityLabel",
    "oldVal": "0/1 Available",
    "newVal": "0/2 Available"
  },
  {
    "path": "$body.message",
    "oldVal": "Home data fetched successfully",
    "newVal": "Success"
  }
]
```

### GET /data/ev/bookings/:id (`GET /data/ev/bookings/cd6705f8-2dc9-4c74-bf66-f852358820df` — Vitest)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.chargerDetails.chargerType",
    "oldVal": "<MISSING>",
    "newVal": "DC"
  },
  {
    "path": "$body.data.stationDetails.aadhaarCard",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.addressProof",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.agreement",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.basicDetails",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.businessName",
    "oldVal": "<MISSING>",
    "newVal": "Public"
  },
  {
    "path": "$body.data.stationDetails.cancelledCheque",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.commissionSet",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.gstCertificate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.identityProof",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.incorporationCertificate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.landRentTransitionDate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.landmark",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.location",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.panCard",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.photo",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.photos",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.stationDetails.timezone",
    "oldVal": "<MISSING>",
    "newVal": "(GMT+05:30) Asia/Kolkata"
  },
  {
    "path": "$body.data.stationDetails.tradeLicense",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.userDetails.adminId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.userDetails.contactPersons",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.userDetails.designation",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.userDetails.language",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.userDetails.parentAdminId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.userDetails.stationId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.userDetails.timeZone",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.data.userDetails.userId",
    "oldVal": "<MISSING>",
    "newVal": null
  }
]
```

### GET /data/ev/bookings/:id/detail (`GET /data/ev/bookings/cd6705f8-2dc9-4c74-bf66-f852358820df/detail` — Vitest)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.data.actions.invoiceDownloadUrl",
    "oldVal": "http://127.0.0.1:18080/data/ev/invoices/booking/cd6705f8-2dc9-4c74-bf66-f852358820df/download",
    "newVal": "http://127.0.0.1:28080/data/ev/invoices/booking/cd6705f8-2dc9-4c74-bf66-f852358820df/download"
  },
  {
    "path": "$body.data.actions.invoiceUrl",
    "oldVal": "http://127.0.0.1:18080/data/ev/invoices/booking/cd6705f8-2dc9-4c74-bf66-f852358820df",
    "newVal": "http://127.0.0.1:28080/data/ev/invoices/booking/cd6705f8-2dc9-4c74-bf66-f852358820df"
  },
  {
    "path": "$body.data.actions.supportUrl",
    "oldVal": "http://127.0.0.1:18080/support/ticket?bookingId=cd6705f8-2dc9-4c74-bf66-f852358820df",
    "newVal": "http://127.0.0.1:28080/support/ticket?bookingId=cd6705f8-2dc9-4c74-bf66-f852358820df"
  }
]
```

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

### GET /data/admin/finance/revenue (`GET /data/admin/finance/revenue` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.city[0].revenue",
    "oldVal": 70422.91583999999,
    "newVal": 70422.91584000005
  },
  {
    "path": "$body.kpis.daily",
    "oldVal": 2941.45,
    "newVal": 2941.4500000000003
  },
  {
    "path": "$body.kpis.monthly",
    "oldVal": 4200.099999999999,
    "newVal": 4200.1
  },
  {
    "path": "$body.kpis.weekly",
    "oldVal": 2941.45,
    "newVal": 2941.4500000000003
  },
  {
    "path": "$body.kpis.yearly",
    "oldVal": 93400.22583999994,
    "newVal": 93400.22584000001
  },
  {
    "path": "$body.station[2].revenue",
    "oldVal": 12416.500000000002,
    "newVal": 12416.5
  },
  {
    "path": "$body.station[3].revenue",
    "oldVal": 11274.73,
    "newVal": 11274.729999999998
  },
  {
    "path": "$body.station[4].revenue",
    "oldVal": 6741.715839999998,
    "newVal": 6741.715839999999
  },
  {
    "path": "$body.trend[6].revenue",
    "oldVal": 2941.45,
    "newVal": 2941.4500000000003
  }
]
```

### GET /data/admin/finance/settlements (`GET /data/admin/finance/settlements` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].amount",
    "oldVal": 987.17,
    "newVal": 800
  },
  {
    "path": "$body[0].approvedAt",
    "oldVal": null,
    "newVal": "2026-12-05T08:23:15.659Z"
  },
  {
    "path": "$body[0].approvedBy",
    "oldVal": null,
    "newVal": "SA_001"
  },
  {
    "path": "$body[0].commissionRate",
    "oldVal": "STATION_OWNER Auto 7-Day",
    "newVal": "STATION_OWNER Manual Request"
  },
  {
    "path": "$body[0].grossRevenue",
    "oldVal": "993.07",
    "newVal": "800.00"
  },
  {
    "path": "$body[0].id",
    "oldVal": "AUTO-SO-2026W2971-OWN613-574",
    "newVal": "SET-489148-678"
  },
  {
    "path": "$body[0].netPayable",
    "oldVal": "987.17",
    "newVal": "800.00"
  },
  {
    "path": "$body[0].notes",
    "oldVal": "[AUTO-CRON:2026-W2971] Automated 7-day PayU bank payout (23 Nov 2026 - 30 Nov 2026) | PayU Fee: ₹5.90",
    "newVal": "Bank transfer request submitted to Super Admin"
  },
  {
    "path": "$body[0].paidAt",
    "oldVal": "2026-12-07T08:57:11.175Z",
    "newVal": "2026-12-05T08:23:24.896Z"
  },
  {
    "path": "$body[0].payoutGatewayFee",
    "oldVal": 5,
    "newVal": 0
  },
  {
    "path": "$body[0].payoutGatewayFeeGst",
    "oldVal": 0.9,
    "newVal": 0
  },
  {
    "path": "$body[0].payoutGatewayFeeTotal",
    "oldVal": 5.9,
    "newVal": 0
  },
  {
    "path": "$body[0].payoutReference",
    "oldVal": "po_ee3f304077a94854abf5",
    "newVal": "po_c8bd596c50274fb19c7d"
  },
  {
    "path": "$body[0].period",
    "oldVal": "23 Nov 2026 - 30 Nov 2026",
    "newVal": "2026-11-29 to 2026-12-05"
  },
  {
    "path": "$body[0].periodEnd",
    "oldVal": "2026-11-30T08:57:10.907Z",
    "newVal": "2026-11-28T06:18:09.066Z"
  },
  {
    "path": "$body[0].periodStart",
    "oldVal": "2026-11-23T08:57:10.907Z",
    "newVal": null
  },
  {
    "path": "$body[0].utrNumber",
    "oldVal": "UTR-MOCK-532397227626",
    "newVal": "UTR-MOCK-295337458929"
  },
  {
    "path": "$body[1].adminId",
    "oldVal": "AD_001",
    "newVal": null
  },
  {
    "path": "$body[1].amount",
    "oldVal": 124.92,
    "newVal": 1636.76
  },
  {
    "path": "$body[1].commissionRate",
    "oldVal": "ADMIN Auto 7-Day",
    "newVal": "10%"
  },
  {
    "path": "$body[1].grossRevenue",
    "oldVal": "130.82",
    "newVal": "1636.76"
  },
  {
    "path": "$body[1].id",
    "oldVal": "AUTO-ADM-2026W2971-AD001-600",
    "newVal": "SET-SO-202610-5765"
  },
  {
    "path": "$body[1].netPayable",
    "oldVal": "124.92",
    "newVal": "1636.76"
  },
  {
    "path": "$body[1].notes",
    "oldVal": "[AUTO-CRON:2026-W2971] Automated 7-day PayU bank payout (23 Nov 2026 - 30 Nov 2026) | PayU Fee: ₹5.90",
    "newVal": "Auto-rejected by [AUTO-CRON:2026-W2970]"
  },
  {
    "path": "$body[1].ownerId",
    "oldVal": "AD_001",
    "newVal": "OWN-613"
  }
]
```

### GET /data/admin/finance/wallets (`GET /data/admin/finance/wallets` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].amount",
    "oldVal": 13.94,
    "newVal": 1315.7
  },
  {
    "path": "$body[0].avatar",
    "oldVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c",
    "newVal": null
  },
  {
    "path": "$body[0].category",
    "oldVal": "charge",
    "newVal": "topup"
  },
  {
    "path": "$body[0].description",
    "oldVal": "Final meter adjustment (3.889 kWh delivered)",
    "newVal": "Charging booking payment"
  },
  {
    "path": "$body[0].email",
    "oldVal": "nitin.soni@jigrotech.com",
    "newVal": "--"
  },
  {
    "path": "$body[0].id",
    "oldVal": "c4160206-14dd-44fa-b52f-af87fee6bd15",
    "newVal": "ae5782ec-7da6-4360-8d2b-e073c1fec2ef"
  },
  {
    "path": "$body[0].paymentMode",
    "oldVal": "Wallet",
    "newVal": null
  },
  {
    "path": "$body[0].phone",
    "oldVal": "7878026183",
    "newVal": "--"
  },
  {
    "path": "$body[0].reference",
    "oldVal": "cd6705f8-2dc9-4c74-bf66-f852358820df",
    "newVal": "ee6dffbb-9ac6-4ae6-838e-fda3516f5e14"
  },
  {
    "path": "$body[0].station",
    "oldVal": "Jigro 240kW EV Station",
    "newVal": "200 Feet Bypass EV Charging Hub"
  },
  {
    "path": "$body[0].stationId",
    "oldVal": "STN-JIGRO-240",
    "newVal": "STN-200FT-BYPASS"
  },
  {
    "path": "$body[0].stationName",
    "oldVal": "Jigro 240kW EV Station",
    "newVal": "200 Feet Bypass EV Charging Hub"
  },
  {
    "path": "$body[0].title",
    "oldVal": "Final Meter Adjustment",
    "newVal": null
  },
  {
    "path": "$body[0].userAvatar",
    "oldVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c",
    "newVal": null
  },
  {
    "path": "$body[0].userId",
    "oldVal": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17",
    "newVal": "4ce3b644-4ac7-4334-9e3a-037fe0eb4503"
  },
  {
    "path": "$body[0].userName",
    "oldVal": "Nitin Soni",
    "newVal": "4ce3b644-4ac7-4334-9e3a-037fe0eb4503"
  },
  {
    "path": "$body[1].amount",
    "oldVal": 13.94,
    "newVal": 1315.7
  },
  {
    "path": "$body[1].avatar",
    "oldVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c",
    "newVal": null
  },
  {
    "path": "$body[1].category",
    "oldVal": "charge",
    "newVal": "topup"
  },
  {
    "path": "$body[1].description",
    "oldVal": "Charging session overshoot recovery (3.888999999999996 kWh delivered)",
    "newVal": "Charging session refund"
  },
  {
    "path": "$body[1].email",
    "oldVal": "nitin.soni@jigrotech.com",
    "newVal": "--"
  },
  {
    "path": "$body[1].id",
    "oldVal": "87208a22-ba4a-4e40-a016-06bc69427b11",
    "newVal": "ea8514ae-4ed3-4bc9-bfca-ba049ee26f79"
  },
  {
    "path": "$body[1].paymentMode",
    "oldVal": "Wallet",
    "newVal": null
  },
  {
    "path": "$body[1].phone",
    "oldVal": "7878026183",
    "newVal": "--"
  },
  {
    "path": "$body[1].reference",
    "oldVal": "cd6705f8-2dc9-4c74-bf66-f852358820df",
    "newVal": "ee6dffbb-9ac6-4ae6-838e-fda3516f5e14"
  }
]
```

### GET /data/admin/finance/refunds (`GET /data/admin/finance/refunds` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].amount",
    "oldVal": 8.23,
    "newVal": 1315.7
  },
  {
    "path": "$body[0].avatar",
    "oldVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c",
    "newVal": null
  },
  {
    "path": "$body[0].bookingId",
    "oldVal": "bd0ef2a9-8431-4b55-8f9a-b08c608ebb8f",
    "newVal": "ee6dffbb-9ac6-4ae6-838e-fda3516f5e14"
  },
  {
    "path": "$body[0].email",
    "oldVal": "nitin.soni@jigrotech.com",
    "newVal": "--"
  },
  {
    "path": "$body[0].id",
    "oldVal": "d71b7906-3457-4469-b670-602403481e90",
    "newVal": "078cfc34-ac7a-4a04-b095-747cdac70dd8"
  },
  {
    "path": "$body[0].phone",
    "oldVal": "7878026183",
    "newVal": "--"
  },
  {
    "path": "$body[0].stationCode",
    "oldVal": "STN-JIGRO-240",
    "newVal": "STN-200FT-BYPASS"
  },
  {
    "path": "$body[0].stationName",
    "oldVal": "Jigro 240kW EV Station",
    "newVal": "200 Feet Bypass EV Charging Hub"
  },
  {
    "path": "$body[0].userAvatar",
    "oldVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c",
    "newVal": null
  },
  {
    "path": "$body[0].userId",
    "oldVal": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17",
    "newVal": "4ce3b644-4ac7-4334-9e3a-037fe0eb4503"
  },
  {
    "path": "$body[0].userName",
    "oldVal": "Nitin Soni",
    "newVal": "Unknown User"
  },
  {
    "path": "$body[1].amount",
    "oldVal": 8.23,
    "newVal": 1315.7
  },
  {
    "path": "$body[1].avatar",
    "oldVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c",
    "newVal": null
  },
  {
    "path": "$body[1].bookingId",
    "oldVal": "5e9a6434-757c-4d0b-b877-8ccbac9f201b",
    "newVal": "cca309c0-8de1-421b-96e8-f07ac4d41b75"
  },
  {
    "path": "$body[1].email",
    "oldVal": "nitin.soni@jigrotech.com",
    "newVal": "--"
  },
  {
    "path": "$body[1].id",
    "oldVal": "dadeec60-a5e9-4c17-b1a5-48a8fea2ffd5",
    "newVal": "ab15acc7-b6f3-47a7-bc08-1dc4d4150572"
  },
  {
    "path": "$body[1].phone",
    "oldVal": "7878026183",
    "newVal": "--"
  },
  {
    "path": "$body[1].stationCode",
    "oldVal": "STN-JIGRO-240",
    "newVal": "STN-200FT-BYPASS"
  },
  {
    "path": "$body[1].stationName",
    "oldVal": "Jigro 240kW EV Station",
    "newVal": "200 Feet Bypass EV Charging Hub"
  },
  {
    "path": "$body[1].userAvatar",
    "oldVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c",
    "newVal": null
  },
  {
    "path": "$body[1].userId",
    "oldVal": "40b8e6bf-fa2f-46a1-b87a-02a6d3250c17",
    "newVal": "4ce3b644-4ac7-4334-9e3a-037fe0eb4503"
  },
  {
    "path": "$body[1].userName",
    "oldVal": "Nitin Soni",
    "newVal": "Unknown User"
  },
  {
    "path": "$body[2].amount",
    "oldVal": 8.21,
    "newVal": 1315.7
  },
  {
    "path": "$body[2].avatar",
    "oldVal": "https://lh3.googleusercontent.com/a/ACg8ocJ4xGqVVKDB1UGsL3QerrEWsyvyu2pIr9HhbMRmAntqp8MmYA=s96-c",
    "newVal": null
  },
  {
    "path": "$body[2].bookingId",
    "oldVal": "40e79d7d-4c82-4d37-b456-16c298948415",
    "newVal": "5488ffcf-12b2-4291-a3c6-f45c62a05948"
  }
]
```

### GET /data/admin/operations/bookings (`GET /data/admin/operations/bookings` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].actualAmount",
    "oldVal": 113.94,
    "newVal": 91.77
  },
  {
    "path": "$body[0].adminCommissionAmount",
    "oldVal": 5.9198357999999995,
    "newVal": 2.5235000000000003
  },
  {
    "path": "$body[0].bookingCode",
    "oldVal": "BK-2026-901307",
    "newVal": "BK-2026-404763"
  },
  {
    "path": "$body[0].confirmedAt",
    "oldVal": "2026-12-07T11:29:05.108Z",
    "newVal": "2026-12-07T08:49:43.745Z"
  },
  {
    "path": "$body[0].convenienceFee",
    "oldVal": 7,
    "newVal": 15
  },
  {
    "path": "$body[0].cost",
    "oldVal": "₹96.56",
    "newVal": "₹77.77"
  },
  {
    "path": "$body[0].currentCost",
    "oldVal": 113.93843999999989,
    "newVal": 91.76624000000007
  },
  {
    "path": "$body[0].endTime",
    "oldVal": "2026-12-07T11:29:28.011Z",
    "newVal": "2026-12-07T08:50:15.814Z"
  },
  {
    "path": "$body[0].energy",
    "oldVal": 3.889,
    "newVal": 1.9440000000000026
  },
  {
    "path": "$body[0].energyCharge",
    "oldVal": 85.56,
    "newVal": 42.77
  },
  {
    "path": "$body[0].energyKwh",
    "oldVal": 3.889,
    "newVal": 1.9440000000000026
  },
  {
    "path": "$body[0].financialSnapshot",
    "oldVal": "{\"units\":3.889,\"rate\":22,\"energySubtotal\":85.55932203389831,\"sessionFee\":4,\"convenienceFee\":7,\"grandTotal\":113.94,\"ownershipModel\":\"MODEL_C\",\"superAdminCommission\":24.314879400000002,\"adminCommission\":5.9198357999999995,\"landOwnerCommission\":0,\"gatewayFee\":2.0167379999999997,\"ownerCommission\":81.6885468,\"landRentCut\":0,\"superAdminRate\":11,\"superAdminCommissionType\":\"PER_KWH\",\"superAdminPerKwhRate\":2.47,\"adminShareRate\":5,\"adminCommissionType\":\"PER_KWH\",\"adminPerKwhRate\":1.29,\"gatewayRate\":1.5,\"timestamp\":\"2026-12-07T11:29:05.109Z\",\"financialStatus\":\"SETTLED\"}",
    "newVal": "{\"units\":1.9440000000000026,\"rate\":22,\"energySubtotal\":42.771186440677965,\"sessionFee\":20,\"convenienceFee\":15,\"grandTotal\":91.77,\"ownershipModel\":\"MODEL_C\",\"superAdminCommission\":46.346999999999994,\"adminCommission\":2.5235000000000003,\"landOwnerCommission\":4.587840000000006,\"gatewayFee\":2.165772,\"ownerCommission\":36.145888,\"landRentCut\":4.587840000000006,\"superAdminRate\":10,\"superAdminCommissionType\":\"PERCENTAGE\",\"superAdminPerKwhRate\":0,\"adminShareRate\":5,\"adminCommissionType\":\"PERCENTAGE\",\"adminPerKwhRate\":0,\"gatewayRate\":2,\"timestamp\":\"2026-12-07T08:49:43.745Z\",\"financialStatus\":\"SETTLED\"}"
  },
  {
    "path": "$body[0].gatewayFeeAmount",
    "oldVal": 2.0167379999999997,
    "newVal": 2.165772
  },
  {
    "path": "$body[0].gatewayRate",
    "oldVal": 1.5,
    "newVal": 2
  },
  {
    "path": "$body[0].gstAmount",
    "oldVal": 17.38,
    "newVal": 14
  },
  {
    "path": "$body[0].id",
    "oldVal": "cd6705f8-2dc9-4c74-bf66-f852358820df",
    "newVal": "13b0f0b8-6c91-48ab-bfef-7329f57cd1fc"
  },
  {
    "path": "$body[0].landOwnerCommissionAmount",
    "oldVal": 0,
    "newVal": 4.587840000000006
  },
  {
    "path": "$body[0].limitKwh",
    "oldVal": 3.35,
    "newVal": 2.26
  },
  {
    "path": "$body[0].linkedTxDbId",
    "oldVal": 419,
    "newVal": 410
  },
  {
    "path": "$body[0].ownerCommissionAmount",
    "oldVal": 81.6885468,
    "newVal": 36.145888
  },
  {
    "path": "$body[0].ownerCommissionRate",
    "oldVal": 79.35,
    "newVal": 79.94
  },
  {
    "path": "$body[0].paymentStatus",
    "oldVal": "completed",
    "newVal": "refunded"
  },
  {
    "path": "$body[0].paymentStatusLabel",
    "oldVal": "completed",
    "newVal": "refunded"
  },
  {
    "path": "$body[0].refundedAmount",
    "oldVal": 0,
    "newVal": 8.23
  },
  {
    "path": "$body[0].reservedUntil",
    "oldVal": "2026-12-07T11:39:05.109Z",
    "newVal": "2026-12-07T08:59:43.745Z"
  }
]
```

### GET /data/admin/operations/tickets (`GET /data/admin/operations/tickets` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].assignedTo",
    "oldVal": "TEC_001",
    "newVal": null
  },
  {
    "path": "$body[0].avatar",
    "oldVal": "/uploads/profile/AD",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[0].category",
    "oldVal": "Station & Charger Hardware",
    "newVal": "Other / General"
  },
  {
    "path": "$body[0].contactEmail",
    "oldVal": "admin@jakhar.com",
    "newVal": "harshit.saini@jigrotech.com"
  },
  {
    "path": "$body[0].contactPhone",
    "oldVal": null,
    "newVal": "6350481444"
  },
  {
    "path": "$body[0].context",
    "oldVal": "ADMIN",
    "newVal": "EV_USER"
  },
  {
    "path": "$body[0].description",
    "oldVal": "charger broken",
    "newVal": "aaasfvhuikkk"
  },
  {
    "path": "$body[0].id",
    "oldVal": "TKT-333217",
    "newVal": "d3b4ea1f-eed0-40d9-851e-ad84b8e20bca"
  },
  {
    "path": "$body[0].messages[0].sender",
    "oldVal": "Admin",
    "newVal": "user"
  },
  {
    "path": "$body[0].messages[0].text",
    "oldVal": "charger broken",
    "newVal": "aaasfvhuikkk"
  },
  {
    "path": "$body[0].photo",
    "oldVal": "/uploads/profile/AD",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[0].status",
    "oldVal": "Resolved",
    "newVal": "Open"
  },
  {
    "path": "$body[0].subCategory",
    "oldVal": null,
    "newVal": "Feedback & Feature suggestion"
  },
  {
    "path": "$body[0].subject",
    "oldVal": "charger broken",
    "newVal": "Other / General - Feedback & Feature suggestion"
  },
  {
    "path": "$body[0].userAvatar",
    "oldVal": "/uploads/profile/AD",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[0].userEmail",
    "oldVal": "admin@jakhar.com",
    "newVal": "harshit.saini@jigrotech.com"
  },
  {
    "path": "$body[0].userId",
    "oldVal": "AD_001",
    "newVal": "4ce3b644-4ac7-4334-9e3a-037fe0eb4503"
  },
  {
    "path": "$body[0].userName",
    "oldVal": "Admin",
    "newVal": "Harshit Saini"
  },
  {
    "path": "$body[0].userPhone",
    "oldVal": "7822075099",
    "newVal": "6350481444"
  },
  {
    "path": "$body[0].userRole",
    "oldVal": "ADMIN",
    "newVal": "EV_USER"
  },
  {
    "path": "$body[1].avatar",
    "oldVal": "https://lh3.googleusercontent.com/a/ACg8ocLXP3A5mWfhVVR4Fy9h0PfCqW-CA0pHt55obORS_Kq24UtWBg=s96-c",
    "newVal": "https://lh3.googleusercontent.com/a/ACg8ocI4t5EeIlMTG5AguolWrKDAG-kTHAG8um0wPUHsXqgnIAM_Ow=s96-c"
  },
  {
    "path": "$body[1].contactEmail",
    "oldVal": "harshitssass@gmail.com",
    "newVal": "harshit.saini@jigrotech.com"
  },
  {
    "path": "$body[1].description",
    "oldVal": "fuzzfzjkgxkgx",
    "newVal": "hxdjdkdkdkdkdkdkdk"
  },
  {
    "path": "$body[1].id",
    "oldVal": "50d3178f-dde0-4571-b056-60db52bf10eb",
    "newVal": "ae11b1a7-3e79-4aa1-b621-73c7357eaec6"
  },
  {
    "path": "$body[1].messages[0].text",
    "oldVal": "fuzzfzjkgxkgx",
    "newVal": "hxdjdkdkdkdkdkdkdk"
  }
]
```

### GET /data/admin/settings/profile (`GET /data/admin/settings/profile` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.profile.avatar",
    "oldVal": "http://127.0.0.1:18080/SA",
    "newVal": "http://127.0.0.1:28080/SA"
  },
  {
    "path": "$body.profile.lastLogin",
    "oldVal": "2026-12-07T16:21:45.121Z",
    "newVal": "2026-12-07T16:21:45.116Z"
  }
]
```

### GET /data/admin/requests (`GET /data/admin/requests` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].aadhaarCard",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].addressProof",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].agreement",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].basicDetails",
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
    "path": "$body[0].commissionSet",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].gstCertificate",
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
    "path": "$body[0].landRentTransitionDate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].landmark",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].location",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].panCard",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].photo",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].photos",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].timezone",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].tradeLicense",
    "oldVal": "<MISSING>",
    "newVal": null
  }
]
```

### GET /data/admin/website/queries (`GET /data/admin/website/queries` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.length",
    "oldVal": 0,
    "newVal": 1
  }
]
```

### GET /data/superadmin/finance/settlements (`GET /data/superadmin/finance/settlements` — Swagger)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].amount",
    "oldVal": 987.17,
    "newVal": 800
  },
  {
    "path": "$body[0].approvedAt",
    "oldVal": null,
    "newVal": "2026-12-05T08:23:15.659Z"
  },
  {
    "path": "$body[0].approvedBy",
    "oldVal": null,
    "newVal": "SA_001"
  },
  {
    "path": "$body[0].commissionRate",
    "oldVal": "STATION_OWNER Auto 7-Day",
    "newVal": "STATION_OWNER Manual Request"
  },
  {
    "path": "$body[0].grossRevenue",
    "oldVal": 993.07,
    "newVal": 800
  },
  {
    "path": "$body[0].id",
    "oldVal": "AUTO-SO-2026W2971-OWN613-574",
    "newVal": "SET-489148-678"
  },
  {
    "path": "$body[0].netPayable",
    "oldVal": 987.17,
    "newVal": 800
  },
  {
    "path": "$body[0].notes",
    "oldVal": "[AUTO-CRON:2026-W2971] Automated 7-day PayU bank payout (23 Nov 2026 - 30 Nov 2026) | PayU Fee: ₹5.90",
    "newVal": "Bank transfer request submitted to Super Admin"
  },
  {
    "path": "$body[0].paidAt",
    "oldVal": "2026-12-07T08:57:11.175Z",
    "newVal": "2026-12-05T08:23:24.896Z"
  },
  {
    "path": "$body[0].payoutGatewayFee",
    "oldVal": 5,
    "newVal": 0
  },
  {
    "path": "$body[0].payoutGatewayFeeGst",
    "oldVal": 0.9,
    "newVal": 0
  },
  {
    "path": "$body[0].payoutGatewayFeeTotal",
    "oldVal": 5.9,
    "newVal": 0
  },
  {
    "path": "$body[0].payoutReference",
    "oldVal": "po_ee3f304077a94854abf5",
    "newVal": "po_c8bd596c50274fb19c7d"
  },
  {
    "path": "$body[0].payuPreview.afterTds",
    "oldVal": 993.07,
    "newVal": 800
  },
  {
    "path": "$body[0].payuPreview.grossAmount",
    "oldVal": 993.07,
    "newVal": 800
  },
  {
    "path": "$body[0].payuPreview.netPayable",
    "oldVal": 987.17,
    "newVal": 794.1
  },
  {
    "path": "$body[0].period",
    "oldVal": "23 Nov 2026 - 30 Nov 2026",
    "newVal": "2026-11-29 to 2026-12-05"
  },
  {
    "path": "$body[0].periodEnd",
    "oldVal": "2026-11-30T08:57:10.907Z",
    "newVal": "2026-11-28T06:18:09.066Z"
  },
  {
    "path": "$body[0].periodStart",
    "oldVal": "2026-11-23T08:57:10.907Z",
    "newVal": null
  },
  {
    "path": "$body[0].utrNumber",
    "oldVal": "UTR-MOCK-532397227626",
    "newVal": "UTR-MOCK-295337458929"
  },
  {
    "path": "$body[1].adminId",
    "oldVal": "AD_001",
    "newVal": null
  },
  {
    "path": "$body[1].amount",
    "oldVal": 124.92,
    "newVal": 1636.76
  },
  {
    "path": "$body[1].bankDetails.accountHolder",
    "oldVal": "Admin",
    "newVal": "Phillip Whitney"
  },
  {
    "path": "$body[1].bankDetails.accountNumber",
    "oldVal": "922819929299919292",
    "newVal": "434434343434"
  },
  {
    "path": "$body[1].bankDetails.bankName",
    "oldVal": "HDFC Bank",
    "newVal": "Axis Bank"
  }
]
```

### GET /api/station-owner/stations (`GET /api/station-owner/stations` — Portal/Owner)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].aadhaarCard",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].addressProof",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].agreement",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].basicDetails",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].businessName",
    "oldVal": "<MISSING>",
    "newVal": "Public"
  },
  {
    "path": "$body[0].cancelledCheque",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].commissionSet",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].gstCertificate",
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
    "path": "$body[0].landRentTransitionDate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].landmark",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].location",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].panCard",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].photo",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].photos",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[0].timezone",
    "oldVal": "<MISSING>",
    "newVal": "(GMT+05:30) Asia/Kolkata"
  },
  {
    "path": "$body[0].tradeLicense",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].aadhaarCard",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].addressProof",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].agreement",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].basicDetails",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].businessName",
    "oldVal": "<MISSING>",
    "newVal": "Public"
  },
  {
    "path": "$body[1].cancelledCheque",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].commissionSet",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].gstCertificate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].identityProof",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].incorporationCertificate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].landRentTransitionDate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].landmark",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].location",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].panCard",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].photo",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].photos",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body[1].timezone",
    "oldVal": "<MISSING>",
    "newVal": "(GMT+05:30) Asia/Kolkata"
  },
  {
    "path": "$body[1].tradeLicense",
    "oldVal": "<MISSING>",
    "newVal": null
  }
]
```

### GET /api/station-owner/chargers (`GET /api/station-owner/chargers` — Portal/Owner)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body[0].chargerType",
    "oldVal": "<MISSING>",
    "newVal": "DC"
  }
]
```

### GET /api/station-screen/:station_id/full-details (`GET /api/station-screen/STN-C-SCHEME/full-details` — Portal/Screen)
- Old status: `200` | New status: `200`
```json
[
  {
    "path": "$body.bookings[0].adminCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].adminCommissionRate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].adminId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].amountReserved",
    "oldVal": "<MISSING>",
    "newVal": 200
  },
  {
    "path": "$body.bookings[0].avgPower",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].bookingCode",
    "oldVal": "<MISSING>",
    "newVal": "BK-2026-420747"
  },
  {
    "path": "$body.bookings[0].chargePercent",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.bookings[0].commissionGstRate",
    "oldVal": "<MISSING>",
    "newVal": 18
  },
  {
    "path": "$body.bookings[0].confirmedAt",
    "oldVal": "<MISSING>",
    "newVal": "2026-07-27T02:32:09.791Z"
  },
  {
    "path": "$body.bookings[0].connectorName",
    "oldVal": "<MISSING>",
    "newVal": "Dual Gun 150kW DC Fast Charger"
  },
  {
    "path": "$body.bookings[0].currentPower",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].efficiency",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].endTime",
    "oldVal": "<MISSING>",
    "newVal": "2026-07-27T03:32:08.983Z"
  },
  {
    "path": "$body.bookings[0].estimatedStayMinutes",
    "oldVal": "<MISSING>",
    "newVal": 60
  },
  {
    "path": "$body.bookings[0].finalBattery",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.bookings[0].finalMeterReceived",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.bookings[0].financialSnapshot",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].financialStatus",
    "oldVal": "<MISSING>",
    "newVal": "SETTLED"
  },
  {
    "path": "$body.bookings[0].gatewayFeeAmount",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].gatewayRate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].gstPercent",
    "oldVal": "<MISSING>",
    "newVal": 18
  },
  {
    "path": "$body.bookings[0].initialBattery",
    "oldVal": "<MISSING>",
    "newVal": 0
  },
  {
    "path": "$body.bookings[0].isLive",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.bookings[0].isPaused",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.bookings[0].landOwnerCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].limitAmount",
    "oldVal": "<MISSING>",
    "newVal": 134.49
  },
  {
    "path": "$body.bookings[0].limitKwh",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].linkedTxDbId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].maxPower",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].ownerCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].ownerCommissionRate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].paidFrom",
    "oldVal": "<MISSING>",
    "newVal": "wallet"
  },
  {
    "path": "$body.bookings[0].paymentMethod",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].power",
    "oldVal": "<MISSING>",
    "newVal": 150
  },
  {
    "path": "$body.bookings[0].ratePerKwh",
    "oldVal": "<MISSING>",
    "newVal": 24
  },
  {
    "path": "$body.bookings[0].rating",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].reservedUntil",
    "oldVal": "<MISSING>",
    "newVal": "2026-07-27T02:42:09.791Z"
  },
  {
    "path": "$body.bookings[0].reversed",
    "oldVal": "<MISSING>",
    "newVal": false
  },
  {
    "path": "$body.bookings[0].startTime",
    "oldVal": "<MISSING>",
    "newVal": "2026-07-27T02:32:08.983Z"
  },
  {
    "path": "$body.bookings[0].superAdminCommissionAmount",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].superAdminCommissionRate",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].tenantId",
    "oldVal": "<MISSING>",
    "newVal": null
  },
  {
    "path": "$body.bookings[0].vehicleId",
    "oldVal": "<MISSING>",
    "newVal": "6a0adda0-863b-4691-913f-cd76aa9ca606"
  }
]
```

### WS OCPP 2.0.1 BootNotification + Heartbeat (CHG-A2) (`WS /CHG-A2 (8081)` — WebSocket/OCPP)
- Old status: `OK` | New status: `OK`
```json
[
  {
    "path": "$ws_ocpp.frames[0][2].currentTime",
    "oldVal": "2026-12-07T16:21:50.800Z",
    "newVal": "2026-12-07T16:21:50.699Z"
  },
  {
    "path": "$ws_ocpp.frames[1][2].currentTime",
    "oldVal": "2026-12-07T16:21:50.933Z",
    "newVal": "2026-12-07T16:21:50.784Z"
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

### WS EV Live Charging /data/ev/charging/:bookingId/socket (`WS /data/ev/charging/cd6705f8-2dc9-4c74-bf66-f852358820df/socket` — WebSocket/EVLive)
- Old status: `OK` | New status: `OK`
```json
[
  {
    "path": "$ws_ev_live.frames[0].elapsedFormatted",
    "oldVal": "00:22",
    "newVal": "00:00"
  },
  {
    "path": "$ws_ev_live.frames[0].elapsedSecs",
    "oldVal": 22,
    "newVal": 0
  }
]
```

## Untested Swagger Operations

- `POST /evdriver/webpayment/initiate`
- `POST /data/ocpprouter/tlsReload`
- `POST /data/ocpprouter/subscription`
- `DELETE /data/ocpprouter/subscription`
- `POST /data/ocpprouter/websocket`
- `DELETE /data/ocpprouter/websocket`
- `PUT /data/ocpprouter/websocketMapping`
- `DELETE /data/ocpprouter/websocketMapping`
- `DELETE /data/ocpprouter/connection`
- `PUT /data/ocpprouter/systemConfig`
- `POST /ocpp/2.0.1/certificates/certificateSigned`
- `POST /ocpp/2.0.1/certificates/installCertificate`
- `POST /ocpp/2.0.1/certificates/getInstalledCertificateIds`
- `POST /ocpp/2.0.1/certificates/deleteCertificate`
- `POST /ocpp/2.1/certificates/certificateSigned`
- `POST /ocpp/2.1/certificates/installCertificate`
- `POST /ocpp/2.1/certificates/getInstalledCertificateIds`
- `POST /ocpp/2.1/certificates/deleteCertificate`
- `POST /data/certificates/certificateChain`
- `PUT /data/certificates/rootCertificate`
- `POST /data/certificates/uploadExistingCertificate`
- `POST /data/certificates/regenerateExistingCertificate`
- `PUT /data/certificates/systemConfig`
- `POST /ocpp/2.0.1/configuration/setNetworkProfile`
- `POST /ocpp/2.0.1/configuration/clearDisplayMessage`
- `POST /ocpp/2.0.1/configuration/getDisplayMessages`
- `POST /ocpp/2.0.1/configuration/publishFirmware`
- `POST /ocpp/2.0.1/configuration/setDisplayMessage`
- `POST /ocpp/2.0.1/configuration/unpublishFirmware`
- `POST /ocpp/2.0.1/configuration/updateFirmware`
- `POST /ocpp/2.0.1/configuration/reset`
- `POST /ocpp/2.0.1/configuration/changeAvailability`
- `POST /ocpp/2.0.1/configuration/dataTransfer`
- `POST /ocpp/2.1/configuration/setNetworkProfile`
- `POST /ocpp/2.1/configuration/clearDisplayMessage`
- `POST /ocpp/2.1/configuration/getDisplayMessages`
- `POST /ocpp/2.1/configuration/publishFirmware`
- `POST /ocpp/2.1/configuration/setDisplayMessage`
- `POST /ocpp/2.1/configuration/unpublishFirmware`
- `POST /ocpp/2.1/configuration/updateFirmware`
- `POST /ocpp/2.1/configuration/reset`
- `POST /ocpp/2.1/configuration/changeAvailability`
- `POST /ocpp/2.1/configuration/dataTransfer`
- `POST /ocpp/1.6/configuration/changeConfiguration`
- `POST /ocpp/1.6/configuration/getConfiguration`
- `POST /ocpp/1.6/configuration/reset`
- `POST /ocpp/1.6/configuration/changeAvailability`
- `POST /ocpp/1.6/configuration/updateFirmware`
- `POST /ocpp/1.6/configuration/signedUpdateFirmware`
- `POST /ocpp/1.6/configuration/dataTransfer`
- `PUT /data/configuration/boot`
- `DELETE /data/configuration/boot`
- `POST /data/configuration/password`
- `DELETE /data/configuration/serverNetworkProfile`
- `PUT /data/configuration/systemConfig`
- `POST /ocpp/2.0.1/evdriver/requestStartTransaction`
- `POST /ocpp/2.0.1/evdriver/requestStopTransaction`
- `POST /ocpp/2.0.1/evdriver/cancelReservation`
- `POST /ocpp/2.0.1/evdriver/reserveNow`
- `POST /ocpp/2.0.1/evdriver/unlockConnector`
- `POST /ocpp/2.0.1/evdriver/clearCache`
- `POST /ocpp/2.0.1/evdriver/sendLocalList`
- `POST /ocpp/2.1/evdriver/requestStartTransaction`
- `POST /ocpp/2.1/evdriver/requestStopTransaction`
- `POST /ocpp/2.1/evdriver/cancelReservation`
- `POST /ocpp/2.1/evdriver/reserveNow`
- `POST /ocpp/2.1/evdriver/unlockConnector`
- `POST /ocpp/2.1/evdriver/clearCache`
- `POST /ocpp/2.1/evdriver/sendLocalList`
- `POST /ocpp/2.1/evdriver/getLocalListVersion`
- `POST /ocpp/1.6/evdriver/remoteStartTransaction`
- `POST /ocpp/1.6/evdriver/remoteStopTransaction`
- `POST /ocpp/1.6/evdriver/unlockConnector`
- `POST /ocpp/1.6/evdriver/clearCache`
- `POST /ocpp/1.6/evdriver/cancelReservation`
- `POST /ocpp/1.6/evdriver/reserveNow`
- `POST /ocpp/1.6/evdriver/sendLocalList`
- `POST /ocpp/1.6/evdriver/getLocalListVersion`
- `PUT /data/evdriver/systemConfig`
- `POST /ocpp/2.0.1/monitoring/setVariableMonitoring`
- `POST /ocpp/2.0.1/monitoring/clearVariableMonitoring`
- `POST /ocpp/2.0.1/monitoring/setMonitoringLevel`
- `POST /ocpp/2.0.1/monitoring/setMonitoringBase`
- `POST /ocpp/2.0.1/monitoring/setVariables`
- `POST /ocpp/2.0.1/monitoring/getVariables`
- `POST /ocpp/2.1/monitoring/setVariableMonitoring`
- `POST /ocpp/2.1/monitoring/clearVariableMonitoring`
- `POST /ocpp/2.1/monitoring/setMonitoringLevel`
- `POST /ocpp/2.1/monitoring/setMonitoringBase`
- `POST /ocpp/2.1/monitoring/setVariables`
- `POST /ocpp/2.1/monitoring/getVariables`
- `PUT /data/monitoring/variableAttribute`
- `DELETE /data/monitoring/variableAttribute`
- `PUT /data/monitoring/systemConfig`
- `POST /ocpp/2.0.1/reporting/getReport`
- `POST /ocpp/2.0.1/reporting/getMonitoringReport`
- `POST /ocpp/2.0.1/reporting/getLog`
- `POST /ocpp/2.0.1/reporting/customerInformation`
- `POST /ocpp/2.1/reporting/getBaseReport`
- `POST /ocpp/2.1/reporting/getReport`
- `POST /ocpp/2.1/reporting/getMonitoringReport`
- `POST /ocpp/2.1/reporting/getLog`
- `POST /ocpp/2.1/reporting/customerInformation`
- `POST /ocpp/1.6/reporting/getDiagnostics`
- `POST /ocpp/2.0.1/smartcharging/clearChargingProfile`
- `POST /ocpp/2.0.1/smartcharging/getChargingProfiles`
- `POST /ocpp/2.0.1/smartcharging/setChargingProfile`
- `POST /ocpp/2.0.1/smartcharging/clearedChargingLimit`
- `POST /ocpp/2.0.1/smartcharging/getCompositeSchedule`
- `POST /ocpp/2.1/smartcharging/clearChargingProfile`
- `POST /ocpp/2.1/smartcharging/getChargingProfiles`
- `POST /ocpp/2.1/smartcharging/setChargingProfile`
- `POST /ocpp/2.1/smartcharging/clearedChargingLimit`
- `POST /ocpp/2.1/smartcharging/getCompositeSchedule`
- `POST /ocpp/1.6/smartcharging/setChargingProfile`
- `POST /ocpp/1.6/smartcharging/clearChargingProfile`
- `POST /ocpp/1.6/smartcharging/getCompositeSchedule`
- `POST /ocpp/2.0.1/transactions/costUpdated`
- `POST /ocpp/2.0.1/transactions/getTransactionStatus`
- `POST /ocpp/2.1/transactions/costUpdated`
- `POST /ocpp/2.1/transactions/getTransactionStatus`
- `POST /ocpp/2.1/transactions/setDefaultTariff`
- `PUT /data/transactions/tariff`
- `DELETE /data/transactions/tariff`
- `PUT /data/transactions/systemConfig`
- `POST /data/admin/marketing/offers`
- `PUT /data/admin/settings/profile`
- `PUT /data/admin/website/queries/:id/resolve`
- `PUT /data/admin/website/contact-info`
