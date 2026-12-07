# Phase 4 Dual-Server Parity Report

Generated: 2026-12-07T16:59:58.103Z
Old Server: Fastify (`apps/Server`, port `18080`, DB `jakhar_parity_old`)
New Server: Express (`migrated`, port `28080`, DB `jakhar_parity_new`)

## Summary
- **Total Endpoints & WS Flows Tested:** 139
- **Matches:** 137
- **Mismatches:** 2
- **Swagger Untested Operations:** 129 / 176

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
