# OCPP Golden Frame & DB Delta Diff Report

Generated: 2026-12-17T07:52:38.214Z
Steps Compared: 57 | Exact Matches: 57 | Real Diffs: 0

## Frame & Behavior Comparison

| Category | Version | Step | Result |
|---|---|---|---|
| Router/WS | all | subprotocol-mismatch | MATCH |
| Router/WS | all | unknown-station-ws1 | MATCH |
| Router/Offline | 2.0.1 | offline-triggerMessage | MATCH |
| RPC/Errors | 2.0.1 | schema-violation-BootNotification | MATCH |
| RPC/Errors | 2.0.1 | unknown-action | MATCH |
| Reporting/Errors | 2.0.1 | LogStatusNotification-missing-requestId | MATCH |
| Reporting/Errors | 2.0.1 | NotifyCustomerInformation-invalid-requestId | MATCH |
| RPC/Errors | 2.0.1 | charger-CallError-reply | MATCH |
| RPC/Errors | 2.0.1 | duplicate-msgId-BootNotification | MATCH |
| Configuration | 1.6 | BootNotification | MATCH |
| Router/WS | 1.6 | ping-pong | MATCH |
| Configuration | 1.6 | Heartbeat | MATCH |
| Transactions | 1.6 | StatusNotification(Preparing) | MATCH |
| EVDriver | 1.6 | Authorize | MATCH |
| Configuration | 1.6 | TriggerMessage(connectorId=-1) | MATCH |
| Transactions | 1.6 | StartTransaction | MATCH |
| MeterValues | 1.6 | MV-Begin-Wh | MATCH |
| MeterValues | 1.6 | MV-Periodic-kWh-Power-SoC | MATCH |
| MeterValues | 1.6 | MV-Phased-L1L2L3 | MATCH |
| MeterValues | 1.6 | MV-MissingMeasurand | MATCH |
| MeterValues | 1.6 | MV-OutOfOrderEarlier | MATCH |
| MeterValues | 1.6 | MV-DuplicateTs | MATCH |
| MeterValues | 1.6 | MV-ResetNegativeDelta | MATCH |
| Transactions | 1.6 | StopTransaction | MATCH |
| Transactions/DB | 1.6 | StopTransaction-DB | MATCH |
| MeterValues/DB | 1.6 | Interval-Sum-DB | MATCH |
| Outbound | 1.6 | configuration/getConfiguration | MATCH |
| Outbound | 1.6 | configuration/changeConfiguration | MATCH |
| Outbound | 1.6 | reporting/getDiagnostics | MATCH |
| Outbound | 1.6 | smartcharging/setChargingProfile | MATCH |
| Outbound | 1.6 | smartcharging/getCompositeSchedule | MATCH |
| Outbound | 1.6 | smartcharging/clearChargingProfile | MATCH |
| EVDriver | 2.0.1 | Authorize | MATCH |
| Transactions | 2.0.1 | TransactionEvent(Started) | MATCH |
| Transactions | 2.0.1 | TransactionEvent(Updated-kWh) | MATCH |
| MeterValues | 2.0.1 | SignedMeterValue | MATCH |
| Transactions | 2.0.1 | TransactionEvent(Ended) | MATCH |
| Transactions/DB | 2.0.1 | TransactionEvent-DB | MATCH |
| Transactions | 2.0.1 | StatusNotification | MATCH |
| MeterValues/DB | 2.0.1 | Net-DB | MATCH |
| SmartCharging | 2.0.1 | NotifyEVChargingNeeds | MATCH |
| SmartCharging/DB | 2.0.1 | ChargingNeeds-DB | MATCH |
| Outbound | 2.0.1 | monitoring/setVariables | MATCH |
| Outbound | 2.0.1 | monitoring/getVariables | MATCH |
| Outbound | 2.0.1 | monitoring/setVariableMonitoring | MATCH |
| Outbound | 2.0.1 | monitoring/clearVariableMonitoring | MATCH |
| Outbound | 2.0.1 | monitoring/setMonitoringBase | MATCH |
| Outbound | 2.0.1 | reporting/getBaseReport | MATCH |
| Outbound | 2.0.1 | reporting/getReport | MATCH |
| Outbound | 2.0.1 | smartcharging/getCompositeSchedule | MATCH |
| Configuration | 2.1 | BootNotification | MATCH |
| EVDriver | 2.1 | Authorize | MATCH |
| EVDriver | 2.1 | VatNumberValidation | MATCH |
| Transactions | 2.1 | SetDefaultTariff(invalid-time) | MATCH |
| EVDriver | 2.1 | RequestStartTransaction(transactionLimit) | MATCH |
| Transactions | 2.1 | TransactionEvent(Started-with-limit) | MATCH |
| EVDriver | 2.1 | WebPayment-Initiate(Hex-TOTP) | MATCH |

## DB Table Deltas

| Table | Old Delta | New Delta | Match |
|---|---|---|---|
| Transactions | 6 | 6 | MATCH |
| TransactionEvents | 9 | 9 | MATCH |
| StartTransactions | 2 | 2 | MATCH |
| StopTransactions | 2 | 2 | MATCH |
| MeterValues | 14 | 14 | MATCH |
| VariableAttributes | 9 | 9 | MATCH |
| VariableStatuses | 1 | 2 | DIFF |
| ChargingProfiles | 1 | 2 | DIFF |
| ChargingSchedules | 1 | 2 | DIFF |
| ChargingNeeds | 1 | 1 | MATCH |
| VariableMonitorings | 0 | 0 | MATCH |
| VariableMonitoringStatuses | 0 | 0 | MATCH |
| Reservations | 0 | 0 | MATCH |
| SecurityEvents | 0 | 0 | MATCH |

## RabbitMQ Queues After Disconnect
- Old vhost queues remaining: [{"name":"rabbit_queue_certificates_requests","consumers":1,"messages":0},{"name":"rabbit_queue_certificates_responses","consumers":1,"messages":0},{"name":"rabbit_queue_configuration_requests","consumers":1,"messages":0},{"name":"rabbit_queue_configuration_responses","consumers":1,"messages":0},{"name":"rabbit_queue_evdriver_requests","consumers":1,"messages":1},{"name":"rabbit_queue_evdriver_responses","consumers":1,"messages":0},{"name":"rabbit_queue_monitoring_requests","consumers":1,"messages":0},{"name":"rabbit_queue_monitoring_responses","consumers":1,"messages":0},{"name":"rabbit_queue_reporting_requests","consumers":1,"messages":0},{"name":"rabbit_queue_reporting_responses","consumers":1,"messages":0},{"name":"rabbit_queue_smartcharging_requests","consumers":1,"messages":0},{"name":"rabbit_queue_smartcharging_responses","consumers":1,"messages":0},{"name":"rabbit_queue_transactions_requests","consumers":1,"messages":0},{"name":"rabbit_queue_transactions_responses","consumers":1,"messages":0}]
- New vhost queues remaining: [{"name":"rabbit_queue_certificates_requests","consumers":1,"messages":0},{"name":"rabbit_queue_certificates_responses","consumers":1,"messages":0},{"name":"rabbit_queue_configuration_requests","consumers":1,"messages":0},{"name":"rabbit_queue_configuration_responses","consumers":1,"messages":0},{"name":"rabbit_queue_evdriver_requests","consumers":1,"messages":0},{"name":"rabbit_queue_evdriver_responses","consumers":1,"messages":0},{"name":"rabbit_queue_monitoring_requests","consumers":1,"messages":0},{"name":"rabbit_queue_monitoring_responses","consumers":1,"messages":0},{"name":"rabbit_queue_reporting_requests","consumers":1,"messages":0},{"name":"rabbit_queue_reporting_responses","consumers":1,"messages":0},{"name":"rabbit_queue_smartcharging_requests","consumers":1,"messages":0},{"name":"rabbit_queue_smartcharging_responses","consumers":1,"messages":0},{"name":"rabbit_queue_transactions_requests","consumers":1,"messages":0},{"name":"rabbit_queue_transactions_responses","consumers":1,"messages":0}]

## Detailed Diffs

Zero diffs! All 57 golden steps matched Old behavior 1:1.
