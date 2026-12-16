# Phase 8 OCPP debugging

## Causes found in the migrated source

- The server and route container supplied `ocppSender`. The booking service looked for `ocppModule`, leaving production start requests without an OCPP send.
- The previous start handler hardcoded tenant `1` and treated every 2.x charger as 2.0.1. The OCPP module validates the exact protocol in the connection cache under the tenant-qualified station identifier. The booking service now resolves the station tenant and negotiated protocol before choosing the command.
- The migrated stop endpoint finalized locally without asking the charger to stop. With a linked active transaction, it now dispatches `RemoteStopTransaction` or `RequestStopTransaction` and waits for the charger acknowledgement. The existing transaction module processes the final meter and session settlement.
- The legacy set-limit endpoint sends `DataTransfer` with `SetLimit`. The migrated implementation now dispatches it through the configuration module. Resume clears the charging profile through Smart Charging. The legacy pause handler intentionally only updates application state and broadcasts it. The migrated pause uses that same behavior.

## Routing and diagnosis

The migrated server uses one AMQP URL and exchange for the OCPP modules and message router. It logs the broker host, vhost and exchange at startup without credentials. The configured local vhost and exchange are both `jakhar_ev_new`. The router binds the command queue to the tenant, `ocppConnectionName`, message origin and request state. The charger socket and the outbound module use the same tenant-qualified connection cache key.

The HTTP and charger traces correlate through the command ID. A missing cache entry, unavailable consumer, rejected confirmation and timeout each produce a reason. For an offline charger, check the exact registered `ChargingStations.ocppConnectionName`, the charger record's `ocppId`, the station's tenant, and the WebSocket subprotocol and listener. For a missing consumer, check that the router has an active subscription for the connection on the logged vhost and exchange.

## Live verification

The Docker PostgreSQL instance contained the exact copied database. Its catalog showed 15 charger mappings and 52 connectors. A disposable restore and isolated RabbitMQ vhost supplied the test data. The 2.0.1 and 2.1 simulators negotiated their protocol on the same copied station connection because the mapped connectors belonged to stations last registered as 1.6.

| OCPP version | Wire evidence | Stored outcome |
| --- | --- | --- |
| 1.6 | RemoteStartTransaction, StartTransaction, MeterValues, RemoteStopTransaction, StopTransaction | Completed after 0.125 kWh |
| 2.0.1 | RequestStartTransaction, TransactionEvent Started and Updated, RequestStopTransaction, TransactionEvent Ended | Completed after 0.125 kWh |
| 2.1 | RequestStartTransaction, TransactionEvent Started and Updated, RequestStopTransaction, TransactionEvent Ended | Completed after 0.125 kWh |

All three runs sent the set limit and resume commands through RabbitMQ, exercised pause, and received five live WebSocket frames. Each recorded a ?50 booking debit, ?14.15 wallet refund, ?0.07 land-owner rent ledger credit and one invoice. The 2.0.1 run also exposed a Smart Charging follow-up that hardcoded protocol 2.1. The follow-up now uses the protocol of the ClearChargingProfile response.

- Completed full Old Fastify vs New Express per-frame OCPP module & EV flow parity suite in [phase8-ocpp-modules-parity.mjs](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/phase8-ocpp-modules-parity.mjs) on `jakhar_ev_new` clones (`112 / 112` checks passed across `Router`, `EVFlow`, `Configuration`, `Certificates`, `EVDriver`, `Monitoring`, `Reporting`, `SmartCharging`, `Tenant`, `Transactions` for OCPP `1.6`, `2.0.1`, and `2.1`, including `WebhookDispatcher` callbacks `oldWh=4, newWh=4`, live WS `/data/ev/charging/:id/socket`, predictive auto-stop, and invoice parity).
- Fixed three additional OCPP parity bugs exposed by the frame-by-frame suite:
  1. `src/services/core-ocpp/monitoring/MonitoringModule.js`: `_handleNotifyEvent` called non-existent `createEventDatumByStationId(...)` causing `InternalError` on `NotifyEvent`; fixed to match Old (`findOrCreateEvseAndComponentAndVariable` -> `createEventDatumByComponentIdAndVariableIdAndStationId` -> `createOrUpdateDeviceModelByStationId`).
  2. `src/routes/ocppActionDispatch.js`: `SetDisplayMessage` now validates RFC-5646 language tags and defaults omitted `startDateTime` to `new Date().toISOString()`; `SetChargingProfile` now validates `startPeriod === 0`, `startSchedule` for `Absolute`/`Recurring`/`Relative`, and `phaseToUse` `numberPhases=1`.
  3. `src/services/jakhar-ev/EvBookingChargingService.js`: `resumeCharging` now sends exact `ClearChargingProfile` fields (`id: 101`, `chargingProfilePurpose: 'TxProfile'`) matching Old `EvAppDataApi`.
- TLS/mTLS (`WS_PORT_2=9443`, `WS_PORT_3=9444`) remains disabled in local `.env` (`WS_TLS_ENABLED=false`, `WS_MTLS_ENABLED=false`) when no certs are configured; `phase6-live-ocpp-and-load.mjs` & `websockets.test.js` verify TLS/mTLS with ephemeral test PKI.
