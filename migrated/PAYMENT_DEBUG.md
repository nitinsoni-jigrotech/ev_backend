# Phase 8 payment debugging

## Causes confirmed by source and configuration

- The migrated PayU verify route returned a simulated response in `SAFE_TEST_MODE=true`. The five-minute top-up job skipped the same rows. The legacy verify handler sends the signed `verify_payment` request and reads `transaction_details[txnid]`.
- The local API used port 9080 while `PUBLIC_API_URL`, `BACKEND_URL`, and all three PayU callbacks used port 8080. The local configuration and checked-in local template now use 9080. PayU hosted checkout expects public HTTPS return URLs. [PayU test integration](https://docs.payu.in/docs/payu-hosted-checkout-test-integration)
- The migrated success and failure handlers logged an invalid reverse hash and still updated the row. This echoed unsafe behavior in the legacy redirect handler. Redirects and webhooks now require the signed transaction ID, status and amount. The success amount must also match the stored amount. This is an intentional deviation from legacy callback handling. [PayU hash formats](https://docs.payu.in/docs/hashing-request-and-response)
- The legacy booking payment endpoint treats card and UPI as externally settled and updates the booking directly. The local legacy schema has `WalletTopUps` and `PaymentGatewayConfigs`; a query of `information_schema.tables` found no `Payments` table. The explicit `method: payu` booking flow adds a pending payment, retries with a fresh ID after confirmed failure, and records the final status in `Payments`. Paid bookings use the existing invoice service.

## Current behavior

| Entry point | Behavior |
| --- | --- |
| PayU checkout | An explicit `PAYU_MODE=test` selects the test host. The provider checks mode-specific credentials in `PaymentGatewayConfigs` first, then corresponding environment variables. Startup logs report missing credentials and URL or loopback port mismatches. |
| Verify route and SDK fallback | A signed form POST uses `key\|verify_payment\|txnid\|salt`. HTTP failure or malformed JSON returns a gateway error. Pending and the documented `Not Found` response leave funds untouched. [Verify Payment API](https://docs.payu.in/reference/verify_payment_api) |
| Redirect and webhook | Both use reverse SHA-512 with the original PayU field order. Verified success or failure uses the shared transaction processor. The top-up row lock and guarded update protect wallet balance and ledger writes from replay. |
| Reconciliation | The top-up and booking jobs run every five minutes and select pending work at least ten minutes old. A run logs the number found and actually updated. Both can be triggered through `POST /data/ev/payment/cron/reconcile-pending`. Transient provider errors and unresolved transactions stay eligible for another run. |
| Safe mode | Real SMS, email, FCM and payout calls are blocked. Test PayU and JigroPay requests remain enabled. The production payment gate is controlled separately by `ALLOW_PROD_PAYMENTS`. |

## Evidence

- A signed request made by the migrated service reached `test.payu.in` with `SAFE_TEST_MODE=true`. The sandbox returned service status `0` and transaction status `Not Found` for a fresh ID.
- Real hosted checkout succeeded for one wallet top-up and one booking payment on the Docker-backed clone. The sandbox browser posted both success callbacks to PayU?s public test-response URL. The smoke harness captured those POSTs and forwarded them to the clone?s callback route. Subsequent signed verification reported success for both stored rows. The attempted live failures stayed pending at the sandbox 3-D Secure step and produced no failure callback. The clone suite verified failure handling with PayU-format responses.
- The HTTP and PostgreSQL clone test covered valid success, failure, pending, not found, malformed-response handling, unsigned callback, tampering, replay and parallel updates. Booking failure and top-up failure both reconciled through the manual route. The suite recorded one wallet credit of ₹25, one booking debit of ₹7, and one cancellation credit of ₹7. The PayU booking made no wallet debit.
- The PostgreSQL instance had `citrine` and lacked `jakhar_ev_new`. The clone test used a read-only dump of local `citrine`, with test rows confined to the disposable restore. Old-server checkout and a full comparison of wallet and settlement operations are pending.
