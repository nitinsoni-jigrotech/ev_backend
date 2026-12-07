# Add Money to Wallet — Flutter Integration Guide

This guide documents the **EV App Wallet "Add Money" APIs** and shows how to wire them into a
Flutter app, screen by screen. The backend lives in
`packages/core/src/modules/Jakhar/src/module/EvAppDataApi.ts`.

The flow matches the seven design screens:

| # | Screen                         | API involved                                  |
|---|--------------------------------|-----------------------------------------------|
| 1 | Enter Amount (₹0)              | _local only_                                  |
| 2 | Enter Amount (₹1,000 + keypad) | _local only_                                  |
| 3 | Top up / Select Payment Method | `GET /wallet/{userId}/payment-methods`        |
| 4 | Processing Payment             | `POST /wallet/topup/initiate` → then poll     |
| 5 | Top-Up Successful!             | status `success`                              |
| 6 | Payment Pending                | status `pending`                              |
| 7 | Payment Failed!                | status `failed`                               |

---

## 1. Base configuration

| Item              | Value                                                            |
|-------------------|------------------------------------------------------------------|
| Base URL (dev)    | `http://localhost:8080`                                          |
| Path prefix       | `/data/ev`                                                       |
| Content-Type      | `application/json`                                               |
| Auth              | None in the current build — the caller passes `userId` directly. |
| Tenant            | Some deployments expect `?tenantId=1`. Add it if your server does. |
| Money             | Amounts are plain numbers in rupees (e.g. `1000` = ₹1,000.00).   |

> On a device/emulator, `localhost` will not reach your machine. Use your LAN IP
> (e.g. `http://192.168.1.10:8080`) or `http://10.0.2.2:8080` for the Android emulator.

### Error envelope

Every error (validation or business rule) comes back in Fastify's standard shape:

```json
{ "statusCode": 404, "error": "Not Found", "message": "User not found" }
```

Schema validation failures return `400` with a descriptive `message`, e.g.
`"body/amount must be >= 1"`.

---

## 2. API reference

All paths below are relative to `http://localhost:8080/data/ev`.

### 2.1 Get wallet (balance + ledger)

`GET /wallet/{userId}`

Used by the wallet home / "Enter Amount" screen to show the current balance.

**200**
```json
{
  "walletBalance": 10000,
  "transactions": [
    {
      "id": "1f2c…",
      "userId": "user-1",
      "type": "credit",
      "amount": 1000,
      "description": "Wallet top-up",
      "reference": "topup-id",
      "createdAt": "2026-06-18T10:00:00.000Z",
      "updatedAt": "2026-06-18T10:00:00.000Z"
    }
  ]
}
```
**404** — `User not found`.

---

### 2.2 Get payment methods (Select Payment Method screen)

`GET /wallet/{userId}/payment-methods`

Returns everything the screen renders, already grouped by section.

**200**
```json
{
  "recommended": {
    "type": "wallet",
    "label": "EV Wallet",
    "balance": 10000,
    "balanceLabel": "₹10000.00",
    "description": "Available ₹10000.00"
  },
  "wallet": { "type": "wallet", "label": "EV Wallet", "balance": 10000, "balanceLabel": "₹10000.00" },
  "upi": { "type": "upi", "label": "UPI", "description": "Pay using any UPI app" },
  "savedCards": [
    {
      "id": "card-1",
      "type": "card",
      "brand": "Visa",
      "last4": "4242",
      "bankName": "HDFC Bank",
      "cardType": "Credit",
      "upiId": null,
      "isDefault": true,
      "maskedNumber": "Visa •••• 4242",
      "label": "HDFC Bank Credit Card"
    }
  ],
  "moreOptions": [
    { "type": "netbanking", "label": "Net Banking", "description": "Pay using your bank account" },
    { "type": "other_upi", "label": "Other UPI Apps", "description": "PhonePe, Paytm & more" }
  ]
}
```
**404** — `User not found`.

---

### 2.3 List saved cards

`GET /wallet/{userId}/cards` → `{ "cards": [ SavedCardView, … ] }`

`SavedCardView` is the same shape as `savedCards[]` above (includes the pre-built
`maskedNumber` and `label` display strings).

---

### 2.4 Add a saved card / UPI handle

`POST /wallet/cards`

**Body (card)**
```json
{
  "userId": "user-1",
  "type": "card",
  "brand": "Visa",
  "last4": "4242",
  "bankName": "HDFC Bank",
  "cardType": "Credit",
  "holderName": "A. Driver",
  "expiryMonth": 12,
  "expiryYear": 2028,
  "token": "tok_from_gateway",
  "isDefault": true
}
```
**Body (UPI)**
```json
{ "userId": "user-1", "type": "upi", "upiId": "driver@okhdfcbank" }
```

| Field        | Rule                                                |
|--------------|-----------------------------------------------------|
| `userId`     | required                                            |
| `type`       | required, `card` or `upi`                            |
| `last4`      | exactly 4 chars; **required when `type=card`**       |
| `cardType`   | `Credit` or `Debit`                                  |
| `expiryMonth`| 1–12                                                 |
| `expiryYear` | ≥ 2024                                               |
| `upiId`      | **required when `type=upi`**                         |

> Never send a full card number (PAN). Tokenise with your payment gateway and send
> only `brand`, `last4`, and the gateway `token`.

**200** — `{ "message": "Payment method saved", "card": SavedCardView }`
**400** — `last4 is required for a card` / `upiId is required for a UPI handle`
**404** — `User not found`

---

### 2.5 Delete a saved card

`DELETE /wallet/cards/{id}` → **200** `{ "message": "Payment method removed" }`
**404** — `Saved card not found`.

---

### 2.6 Initiate a top-up (the "Pay ₹X" button)

`POST /wallet/topup/initiate`

Creates a top-up in **`processing`** state. The wallet is **not** credited yet.

**Body**
```json
{
  "userId": "user-1",
  "amount": 1000,
  "paymentMethod": "card",
  "paymentMethodId": "card-1",
  "upiId": null
}
```

| Field             | Rule                                                            |
|-------------------|-----------------------------------------------------------------|
| `userId`          | required                                                        |
| `amount`          | required, number ≥ 1                                             |
| `paymentMethod`   | required, one of `upi` / `card` / `netbanking` / `other_upi`     |
| `paymentMethodId` | **required when `paymentMethod=card`**; must be the user's card  |
| `upiId`           | optional, used for `upi` / `other_upi`                           |

**200**
```json
{
  "message": "Processing Payment",
  "status": "processing",
  "topUp": {
    "id": "topup-1",
    "userId": "user-1",
    "amount": 1000,
    "status": "processing",
    "paymentMethod": "card",
    "paymentMethodId": "card-1",
    "paymentMethodLabel": "Visa •••• 4242",
    "gatewayRef": "pay_9f8e7d6c5b4a3f2e1d",
    "createdAt": "2026-06-18T10:00:00.000Z",
    "updatedAt": "2026-06-18T10:00:00.000Z"
  }
}
```
**400** — `paymentMethodId is required when paying with a saved card`
**404** — `User not found` / `Saved card not found`

---

### 2.7 Get top-up status (poll while "Processing")

`GET /wallet/topup/{id}`

**200**
```json
{
  "topUp": { "id": "topup-1", "status": "success", "amount": 1000, "...": "..." },
  "title": "Top-Up Successful!",
  "message": "Your Top-up is successful."
}
```
`title` / `message` already match the UI copy for each state (see §3).
**404** — `Top-up not found`.

---

### 2.8 Confirm a top-up (gateway result)

`POST /wallet/topup/{id}/confirm`

Drives the final outcome. On `success` the wallet is credited **exactly once**
(idempotent + race-safe via an atomic compare-and-set, so retries and double-taps
never double-credit).

**Body**
```json
{ "result": "success", "gatewayRef": "pay_abc", "failureReason": null }
```

| `result`  | Effect                                                          |
|-----------|-----------------------------------------------------------------|
| `success` | Credits the wallet, writes a ledger entry, status → `success`.  |
| `pending` | No credit; status → `pending`.                                  |
| `failed`  | No credit; status → `failed` with `failureReason`.              |

**200**
```json
{
  "title": "Top-Up Successful!",
  "message": "Your Top-up is successful.",
  "topUp": { "id": "topup-1", "status": "success", "...": "..." },
  "walletBalance": 11000
}
```
**404** — `Top-up not found` / `User not found`
**409** — `This top-up has already failed. Please start a new top-up.`

> **Production note.** In a live integration the gateway (Razorpay/Stripe/UPI PSP)
> decides the outcome, so `confirm` should be called by your **server-side webhook**,
> not the app. The app should just **poll §2.7** until the status becomes terminal.
> In this dev build the app may call `confirm` itself to simulate the result.

---

### 2.9 Top-up history

`GET /wallet/{userId}/topups` → `WalletTopUp[]` (most recent first).

---

## 3. Status → screen mapping

| `status`     | Screen              | `title`              | `message`                                          |
|--------------|---------------------|----------------------|----------------------------------------------------|
| `processing` | Processing Payment  | Processing Payment   | Securing your transaction...                       |
| `success`    | Top-Up Successful!  | Top-Up Successful!   | Your Top-up is successful.                          |
| `pending`    | Payment Pending     | Payment Pending      | Your Top-up is on pending.                          |
| `failed`     | Payment Failed!     | Payment Failed!      | Your Top up is failed. Please retry again after some time. |

---

## 4. Flutter implementation

### 4.1 Dependencies

```yaml
# pubspec.yaml
dependencies:
  dio: ^5.7.0
```

### 4.2 API client

```dart
// lib/api/api_client.dart
import 'package:dio/dio.dart';

class ApiException implements Exception {
  final int statusCode;
  final String message;
  ApiException(this.statusCode, this.message);
  @override
  String toString() => 'ApiException($statusCode): $message';
}

class ApiClient {
  ApiClient({required String baseUrl})
      : _dio = Dio(BaseOptions(
          baseUrl: '$baseUrl/data/ev',
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 20),
          headers: {'Content-Type': 'application/json'},
        ));

  final Dio _dio;

  Future<dynamic> get(String path, {Map<String, dynamic>? query}) =>
      _wrap(() => _dio.get(path, queryParameters: query));

  Future<dynamic> post(String path, {Object? body}) =>
      _wrap(() => _dio.post(path, data: body));

  Future<dynamic> delete(String path) => _wrap(() => _dio.delete(path));

  Future<dynamic> _wrap(Future<Response> Function() run) async {
    try {
      final res = await run();
      return res.data;
    } on DioException catch (e) {
      final data = e.response?.data;
      final code = e.response?.statusCode ?? 0;
      final msg = (data is Map && data['message'] != null)
          ? data['message'].toString()
          : (e.message ?? 'Network error');
      throw ApiException(code, msg);
    }
  }
}
```

### 4.3 Models

```dart
// lib/api/wallet_models.dart

enum TopUpStatus { processing, success, pending, failed }

TopUpStatus topUpStatusFrom(String? s) => switch (s) {
      'success' => TopUpStatus.success,
      'pending' => TopUpStatus.pending,
      'failed'  => TopUpStatus.failed,
      _         => TopUpStatus.processing,
    };

/// Matches the InitiateTopUp `paymentMethod` enum.
enum PaymentMethod { upi, card, netbanking, otherUpi, wallet }

String paymentMethodWire(PaymentMethod m) => switch (m) {
      PaymentMethod.upi       => 'upi',
      PaymentMethod.card      => 'card',
      PaymentMethod.netbanking=> 'netbanking',
      PaymentMethod.otherUpi  => 'other_upi',
      PaymentMethod.wallet    => 'wallet',
    };

double _toDouble(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;

class SavedCardView {
  final String id;
  final String type; // 'card' | 'upi'
  final String? brand, last4, bankName, cardType, upiId;
  final bool isDefault;
  final String maskedNumber; // "Visa •••• 4242"
  final String label;        // "HDFC Bank Credit Card"

  SavedCardView.fromJson(Map<String, dynamic> j)
      : id = j['id'],
        type = j['type'] ?? 'card',
        brand = j['brand'],
        last4 = j['last4'],
        bankName = j['bankName'],
        cardType = j['cardType'],
        upiId = j['upiId'],
        isDefault = j['isDefault'] == true,
        maskedNumber = j['maskedNumber'] ?? '',
        label = j['label'] ?? '';
}

class PaymentOption {
  final String type, label;
  final String? description;
  PaymentOption.fromJson(Map<String, dynamic> j)
      : type = j['type'],
        label = j['label'] ?? '',
        description = j['description'];
}

class PaymentMethodsResponse {
  final double walletBalance;
  final String walletBalanceLabel;
  final PaymentOption upi;
  final List<SavedCardView> savedCards;
  final List<PaymentOption> moreOptions;

  PaymentMethodsResponse.fromJson(Map<String, dynamic> j)
      : walletBalance = _toDouble(j['wallet']?['balance'] ?? 0),
        walletBalanceLabel = j['wallet']?['balanceLabel'] ?? '',
        upi = PaymentOption.fromJson(j['upi']),
        savedCards = ((j['savedCards'] ?? []) as List)
            .map((e) => SavedCardView.fromJson(e))
            .toList(),
        moreOptions = ((j['moreOptions'] ?? []) as List)
            .map((e) => PaymentOption.fromJson(e))
            .toList();
}

class WalletTopUp {
  final String id, userId;
  final double amount;
  final TopUpStatus status;
  final String paymentMethod;
  final String? paymentMethodLabel, failureReason, gatewayRef;

  WalletTopUp.fromJson(Map<String, dynamic> j)
      : id = j['id'],
        userId = j['userId'],
        amount = _toDouble(j['amount']),
        status = topUpStatusFrom(j['status']),
        paymentMethod = j['paymentMethod'] ?? '',
        paymentMethodLabel = j['paymentMethodLabel'],
        failureReason = j['failureReason'],
        gatewayRef = j['gatewayRef'];
}

/// Response of getTopUpStatus / confirmTopUp.
class TopUpResult {
  final String title, message;
  final WalletTopUp topUp;
  final double? walletBalance;

  TopUpResult.fromJson(Map<String, dynamic> j)
      : title = j['title'] ?? '',
        message = j['message'] ?? '',
        topUp = WalletTopUp.fromJson(j['topUp']),
        walletBalance = j['walletBalance'] == null ? null : _toDouble(j['walletBalance']);
}
```

### 4.4 Wallet API service

```dart
// lib/api/wallet_api.dart
import 'api_client.dart';
import 'wallet_models.dart';

class WalletApi {
  WalletApi(this._c);
  final ApiClient _c;

  Future<PaymentMethodsResponse> getPaymentMethods(String userId) async {
    final data = await _c.get('/wallet/$userId/payment-methods');
    return PaymentMethodsResponse.fromJson(data);
  }

  Future<List<SavedCardView>> getSavedCards(String userId) async {
    final data = await _c.get('/wallet/$userId/cards');
    return ((data['cards'] ?? []) as List).map((e) => SavedCardView.fromJson(e)).toList();
  }

  Future<SavedCardView> addCard(Map<String, dynamic> body) async {
    final data = await _c.post('/wallet/cards', body: body);
    return SavedCardView.fromJson(data['card']);
  }

  Future<void> deleteCard(String cardId) => _c.delete('/wallet/cards/$cardId');

  /// Returns the created top-up (status = processing).
  Future<WalletTopUp> initiateTopUp({
    required String userId,
    required num amount,
    required PaymentMethod method,
    String? paymentMethodId,
    String? upiId,
  }) async {
    final data = await _c.post('/wallet/topup/initiate', body: {
      'userId': userId,
      'amount': amount,
      'paymentMethod': paymentMethodWire(method),
      if (paymentMethodId != null) 'paymentMethodId': paymentMethodId,
      if (upiId != null) 'upiId': upiId,
    });
    return WalletTopUp.fromJson(data['topUp']);
  }

  Future<TopUpResult> getTopUpStatus(String topUpId) async {
    final data = await _c.get('/wallet/topup/$topUpId');
    return TopUpResult.fromJson(data);
  }

  /// Dev/simulation only — in production the gateway webhook confirms server-side.
  Future<TopUpResult> confirmTopUp(String topUpId, String result,
      {String? failureReason}) async {
    final data = await _c.post('/wallet/topup/$topUpId/confirm', body: {
      'result': result,
      if (failureReason != null) 'failureReason': failureReason,
    });
    return TopUpResult.fromJson(data);
  }
}
```

### 4.5 Add-Money flow controller

A single `ChangeNotifier` drives all seven screens. Navigate based on `status`.

```dart
// lib/features/wallet/add_money_controller.dart
import 'package:flutter/foundation.dart';
import '../../api/api_client.dart';
import '../../api/wallet_api.dart';
import '../../api/wallet_models.dart';

class AddMoneyController extends ChangeNotifier {
  AddMoneyController(this._api, this.userId);
  final WalletApi _api;
  final String userId;

  // Screen 1–2: amount entry
  double amount = 0;
  void setAmount(double v) { amount = v; notifyListeners(); }
  bool get canContinue => amount >= 1;

  // Screen 3: payment methods
  PaymentMethodsResponse? methods;
  PaymentMethod? selectedMethod;
  String? selectedCardId;
  String? error;
  bool loading = false;

  // Screen 4–7: result
  WalletTopUp? topUp;
  TopUpResult? result;

  Future<void> loadPaymentMethods() async {
    _set(loading: true, error: null);
    try {
      methods = await _api.getPaymentMethods(userId);
    } on ApiException catch (e) {
      error = e.message;
    }
    _set(loading: false);
  }

  void selectCard(String cardId) {
    selectedMethod = PaymentMethod.card;
    selectedCardId = cardId;
    notifyListeners();
  }

  void selectMethod(PaymentMethod m) {
    selectedMethod = m;
    selectedCardId = null;
    notifyListeners();
  }

  /// "Pay ₹X" → initiate, then poll until terminal. Returns the final status.
  Future<TopUpStatus> pay() async {
    if (selectedMethod == null) {
      error = 'Select a payment method';
      notifyListeners();
      return TopUpStatus.failed;
    }
    _set(loading: true, error: null);
    try {
      topUp = await _api.initiateTopUp(
        userId: userId,
        amount: amount,
        method: selectedMethod!,
        paymentMethodId: selectedMethod == PaymentMethod.card ? selectedCardId : null,
      );

      // ---- DEV ONLY: simulate the gateway result. Remove in production. ----
      // await _api.confirmTopUp(topUp!.id, 'success');

      result = await _pollUntilDone(topUp!.id);
      _set(loading: false);
      return result!.topUp.status;
    } on ApiException catch (e) {
      _set(loading: false, error: e.message);
      return TopUpStatus.failed;
    }
  }

  /// Poll getTopUpStatus until it leaves `processing` (or times out).
  Future<TopUpResult> _pollUntilDone(String id,
      {Duration interval = const Duration(seconds: 2), int maxTries = 15}) async {
    TopUpResult last = await _api.getTopUpStatus(id);
    var tries = 0;
    while (last.topUp.status == TopUpStatus.processing && tries < maxTries) {
      await Future.delayed(interval);
      last = await _api.getTopUpStatus(id);
      tries++;
    }
    return last; // processing (timeout) → keep showing pending/processing UI
  }

  void _set({bool? loading, String? error}) {
    if (loading != null) this.loading = loading;
    this.error = error;
    notifyListeners();
  }
}
```

### 4.6 Routing the result (screens 4–7)

```dart
Widget buildResultScreen(TopUpResult r) {
  switch (r.topUp.status) {
    case TopUpStatus.success:
      return ResultView(icon: Icons.check_circle, color: Colors.green,
          title: r.title, message: r.message); // "Top-Up Successful!"
    case TopUpStatus.pending:
      return ResultView(icon: Icons.access_time, color: Colors.orange,
          title: r.title, message: r.message); // "Payment Pending"
    case TopUpStatus.failed:
      return ResultView(icon: Icons.cancel, color: Colors.red,
          title: r.title, message: r.message,
          showRetry: true); // "Payment Failed!" → start a NEW top-up on retry
    case TopUpStatus.processing:
      return const ProcessingView(); // spinner + "Securing your transaction..."
  }
}
```

> **Retry rule:** a `failed` top-up is terminal — calling `confirm` again returns
> `409`. On "retry", start a fresh `initiate` (do not reuse the old top-up id).

---

## 5. Client-side validation (mirror the server)

Validate before calling the API so users get instant feedback:

- **Amount:** number ≥ 1. Block the "Continue"/"Pay" button otherwise.
- **Card payment:** a `paymentMethodId` (saved card) must be selected.
- **Add card:** `last4` is 4 digits; `cardType` ∈ {Credit, Debit}; `expiryMonth` 1–12.
- **Add UPI:** `upiId` is required and should look like `name@bank`.
- **Double-tap:** disable the Pay button while `loading` is true. The backend is
  idempotent, but disabling avoids duplicate top-up rows.

---

## 6. Quick backend test (cURL)

```bash
BASE=http://localhost:8080/data/ev
UID=user-1

# 1. payment methods
curl "$BASE/wallet/$UID/payment-methods"

# 2. initiate a ₹1000 UPI top-up
TOPUP=$(curl -s -X POST "$BASE/wallet/topup/initiate" \
  -H "Content-Type: application/json" \
  -d '{"userId":"'$UID'","amount":1000,"paymentMethod":"upi"}')
echo "$TOPUP"
ID=$(echo "$TOPUP" | sed -E 's/.*"id":"([^"]+)".*/\1/')

# 3. poll status
curl "$BASE/wallet/topup/$ID"

# 4. (dev) confirm success → wallet credited once
curl -X POST "$BASE/wallet/topup/$ID/confirm" \
  -H "Content-Type: application/json" -d '{"result":"success"}'

# 5. confirm again → returns same success, NO double credit (idempotent)
curl -X POST "$BASE/wallet/topup/$ID/confirm" \
  -H "Content-Type: application/json" -d '{"result":"success"}'
```

---

## 7. Endpoint cheat-sheet

| Method | Path                              | Purpose                          |
|--------|-----------------------------------|----------------------------------|
| GET    | `/wallet/{userId}`                | Balance + transaction ledger     |
| GET    | `/wallet/{userId}/payment-methods`| Select-payment-method screen data|
| GET    | `/wallet/{userId}/cards`          | List saved cards / UPI           |
| POST   | `/wallet/cards`                   | Save a card / UPI handle         |
| DELETE | `/wallet/cards/{id}`              | Remove a saved instrument        |
| POST   | `/wallet/topup/initiate`          | Start a top-up (→ processing)    |
| GET    | `/wallet/topup/{id}`              | Poll top-up status               |
| POST   | `/wallet/topup/{id}/confirm`      | Finalize (gateway/webhook/dev)   |
| GET    | `/wallet/{userId}/topups`         | Top-up history                   |
