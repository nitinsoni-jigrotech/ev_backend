# EV Charging & Payment Flow — Flutter Integration Guide

This guide documents the consumer-app **charging session journey** exposed by the
CitrineOS Jakhar module (`EvChargingApi`), plus the supporting endpoints you need
to drive each screen. It is written for a Flutter client using
[`dio`](https://pub.dev/packages/dio).

> Journey covered:
> **Station Details → Select Connector → Start Charging (vehicle + duration) →
> Booking Summary (pricing) → Select Payment Method → Payment Processing →
> Payment Successful → Connect to Start Charging → You're All Set (Live).**

---

## 1. Conventions

### 1.1 Base URL

All endpoints in this guide are mounted under the `/data/ev` prefix.

```
<scheme>://<host>:<port>/data/ev/...
```

| Environment | Example base URL |
|---|---|
| Local dev   | `http://localhost:8080/data/ev` |
| Staging     | `https://staging-api.yourdomain.com/data/ev` |
| Production  | `https://api.yourdomain.com/data/ev` |

Keep the base in one place:

```dart
class ApiConfig {
  // No trailing slash.
  static const String baseUrl = String.fromEnvironment(
    'EV_API_BASE_URL',
    defaultValue: 'http://localhost:8080/data/ev',
  );
}
```

### 1.2 Success responses

Handlers return the **raw JSON object** with HTTP `200`. There is **no global
`{ success, data }` envelope** — read fields straight off the body. Each endpoint
below documents its exact shape.

### 1.3 Error responses

Errors come back with the relevant HTTP status code and a Fastify-style body:

```json
{
  "statusCode": 404,
  "error": "Not Found",
  "message": "Booking not found"
}
```

| Status | Meaning in this flow |
|---|---|
| `400` | Validation failed / business rule violated (e.g. connector unavailable, insufficient wallet balance, card id missing) |
| `402` | Payment required (calling `start` before paying) |
| `404` | Entity not found (station / booking / charger / card / payment) |
| `500` | Unhandled server error |

Validation failures raised by the schema layer also use `400` and put the
offending field in `message` (e.g. `body must have required property 'stationId'`,
`body/durationMinutes must be >= 1`).

### 1.4 Authentication

> ⚠️ **Security note:** these EV endpoints are currently served **without an
> auth/token preHandler** — they do not require an `Authorization` header today.
> Most accept a `userId` in the path/body and trust it. Before shipping to
> production you should put them behind your gateway/JWT and derive `userId`
> from the token rather than the client. The Dio client below already includes
> an auth interceptor slot so you can add it without touching call sites.

---

## 2. Dio client setup

```dart
import 'package:dio/dio.dart';

/// Thrown for any non-2xx API response, carrying the server message + status.
class ApiException implements Exception {
  final int statusCode;
  final String message;
  final dynamic raw;

  ApiException(this.statusCode, this.message, [this.raw]);

  bool get isNotFound => statusCode == 404;
  bool get isValidation => statusCode == 400;
  bool get isPaymentRequired => statusCode == 402;

  @override
  String toString() => 'ApiException($statusCode): $message';
}

class ApiClient {
  ApiClient({String? baseUrl, this.tokenProvider})
      : dio = Dio(BaseOptions(
          baseUrl: baseUrl ?? ApiConfig.baseUrl,
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 20),
          contentType: Headers.jsonContentType,
          // Let us handle non-2xx ourselves for clean error mapping.
          validateStatus: (code) => code != null && code < 500,
        )) {
    dio.interceptors.add(InterceptorsWrapper(
      onRequest: (options, handler) {
        final token = tokenProvider?.call();
        if (token != null) options.headers['Authorization'] = 'Bearer $token';
        handler.next(options);
      },
    ));
  }

  final Dio dio;

  /// Optional: supply the current auth token (added when you enable auth).
  final String? Function()? tokenProvider;

  /// Normalises a Dio response/exception into either a decoded body or [ApiException].
  Future<Map<String, dynamic>> _unwrap(Future<Response> future) async {
    try {
      final res = await future;
      final body = res.data;
      if (res.statusCode != null && res.statusCode! >= 200 && res.statusCode! < 300) {
        if (body is Map<String, dynamic>) return body;
        return {'data': body};
      }
      throw ApiException(
        res.statusCode ?? 0,
        (body is Map && body['message'] != null) ? body['message'].toString() : 'Request failed',
        body,
      );
    } on DioException catch (e) {
      final body = e.response?.data;
      throw ApiException(
        e.response?.statusCode ?? 0,
        (body is Map && body['message'] != null)
            ? body['message'].toString()
            : (e.message ?? 'Network error'),
        body,
      );
    }
  }

  Future<Map<String, dynamic>> getJson(String path, {Map<String, dynamic>? query}) =>
      _unwrap(dio.get(path, queryParameters: query));

  Future<List<dynamic>> getList(String path, {Map<String, dynamic>? query}) async {
    final res = await dio.get(path, queryParameters: query);
    if (res.statusCode != null && res.statusCode! < 300) {
      return res.data is List ? res.data as List : <dynamic>[];
    }
    final body = res.data;
    throw ApiException(res.statusCode ?? 0,
        (body is Map && body['message'] != null) ? body['message'].toString() : 'Request failed', body);
  }

  Future<Map<String, dynamic>> postJson(String path, {Object? body}) =>
      _unwrap(dio.post(path, data: body));

  Future<Map<String, dynamic>> putJson(String path, {Object? body}) =>
      _unwrap(dio.put(path, data: body));

  Future<Map<String, dynamic>> deleteJson(String path) => _unwrap(dio.delete(path));
}
```

---

## 3. Screen → endpoint map

| # | Screen | Method & path |
|---|---|---|
| 1 | Station Details (connectors + pricing) | `GET /stations/:id/connectors` |
| – | (QR) Scan Charger | `GET /chargers/scan?code=...` |
| 2 | Start Charging — duration dropdown | `GET /charging/durations` |
| 2 | Start Charging — live price preview | `POST /charging/estimate` |
| 3 | Booking Summary (Proceed to Pay) | `POST /charging/book` |
| 3 | Re-open Booking Summary | `GET /charging/:bookingId/summary` |
| 4 | Select Payment Method | `GET /charging/:bookingId/payment-context` |
| 5 | Pay → Processing → Successful | `POST /charging/:bookingId/pay` |
| 6 | Connect to Start Charging / You're All Set | `POST /charging/:bookingId/start` |
| – | Payment receipt | `GET /payments/item/:id` |
| – | Payment history | `GET /payments/user/:userId` |

Supporting (from `EvAppDataApi`, same `/data/ev` prefix):
`GET /stations`, `GET /stations/:id`, `GET /stations/nearby`,
`GET /vehicles/:userId`, `GET /wallet/:userId`, `GET /offers`.

---

## 4. Dart models

These map 1:1 to the JSON the endpoints return. All `fromJson` are
null-tolerant because optional fields may be absent.

```dart
// ---- helpers ----------------------------------------------------------------
double _toD(dynamic v) => v == null ? 0 : (v is num ? v.toDouble() : double.tryParse('$v') ?? 0);
int _toI(dynamic v) => v == null ? 0 : (v is num ? v.toInt() : int.tryParse('$v') ?? 0);

// ---- Connector --------------------------------------------------------------
class Connector {
  final String id;
  final String? name;
  final String? connectorType; // e.g. "CCS2", "Type 2"
  final String? kind;          // "AC" | "DC"
  final String displayName;    // e.g. "DC Fast Charging"
  final num? power;            // kW
  final String? powerLabel;    // "60 kW"
  final double pricePerUnit;   // ₹/kWh
  final String priceLabel;     // "₹18.00/Unit"
  final String? status;        // online | active | inactive | faulty
  final bool available;
  final String availabilityLabel; // "Available" | "In Use"

  Connector.fromJson(Map<String, dynamic> j)
      : id = j['id']?.toString() ?? '',
        name = j['name']?.toString(),
        connectorType = j['connectorType']?.toString(),
        kind = j['kind']?.toString(),
        displayName = j['displayName']?.toString() ?? 'Connector',
        power = j['power'] as num?,
        powerLabel = j['powerLabel']?.toString(),
        pricePerUnit = _toD(j['pricePerUnit']),
        priceLabel = j['priceLabel']?.toString() ?? '',
        status = j['status']?.toString(),
        available = j['available'] == true,
        availabilityLabel = j['availabilityLabel']?.toString() ?? '';
}

// ---- Connector rollup (grouped cards) ---------------------------------------
class ConnectorGroup {
  final String connectorType;
  final String displayName;
  final int total;
  final int available;
  final double minPrice;
  final num maxPower;
  final String priceLabel;        // "₹18.00/Unit"
  final String? powerLabel;       // "60 kW"
  final String availabilityLabel; // "4/6 Available"

  ConnectorGroup.fromJson(Map<String, dynamic> j)
      : connectorType = j['connectorType']?.toString() ?? 'Other',
        displayName = j['displayName']?.toString() ?? '',
        total = _toI(j['total']),
        available = _toI(j['available']),
        minPrice = _toD(j['minPrice']),
        maxPower = (j['maxPower'] as num?) ?? 0,
        priceLabel = j['priceLabel']?.toString() ?? '',
        powerLabel = j['powerLabel']?.toString(),
        availabilityLabel = j['availabilityLabel']?.toString() ?? '';
}

class StationConnectors {
  final String stationId;
  final String stationName;
  final int total;
  final int available;
  final List<Connector> connectors;
  final List<ConnectorGroup> byType;

  StationConnectors.fromJson(Map<String, dynamic> j)
      : stationId = j['stationId']?.toString() ?? '',
        stationName = j['stationName']?.toString() ?? '',
        total = _toI(j['total']),
        available = _toI(j['available']),
        connectors = (j['connectors'] as List? ?? [])
            .map((e) => Connector.fromJson(e as Map<String, dynamic>))
            .toList(),
        byType = (j['byType'] as List? ?? [])
            .map((e) => ConnectorGroup.fromJson(e as Map<String, dynamic>))
            .toList();
}

// ---- Station block (compact) ------------------------------------------------
class StationBlock {
  final String id;
  final String? name;
  final String? address;     // "addr, city, state"
  final String? fullAddress; // "addr, city, pincode"
  final String? image;
  final double? lat;
  final double? lng;
  final double rating;

  StationBlock.fromJson(Map<String, dynamic> j)
      : id = j['id']?.toString() ?? '',
        name = j['name']?.toString(),
        address = j['address']?.toString(),
        fullAddress = j['fullAddress']?.toString(),
        image = j['image']?.toString(),
        lat = (j['lat'] as num?)?.toDouble(),
        lng = (j['lng'] as num?)?.toDouble(),
        rating = _toD(j['rating']);
}

// ---- Pricing summary --------------------------------------------------------
class PricingItem {
  final String key;        // energy | session | convenience | discount | gst
  final String label;      // "Energy Charge"
  final double amount;     // may be negative for discount
  final String amountLabel;// "₹450.00"

  PricingItem.fromJson(Map<String, dynamic> j)
      : key = j['key']?.toString() ?? '',
        label = j['label']?.toString() ?? '',
        amount = _toD(j['amount']),
        amountLabel = j['amountLabel']?.toString() ?? '';
}

class PricingSummary {
  final List<PricingItem> items;
  final double total;
  final String totalLabel;       // "₹525.00"
  final String currency;         // "INR"
  final double estimatedUnits;   // kWh
  final String estimatedUnitsLabel; // "18 kWh"

  PricingSummary.fromJson(Map<String, dynamic> j)
      : items = (j['items'] as List? ?? [])
            .map((e) => PricingItem.fromJson(e as Map<String, dynamic>))
            .toList(),
        total = _toD(j['total']),
        totalLabel = j['totalLabel']?.toString() ?? '',
        currency = j['currency']?.toString() ?? 'INR',
        estimatedUnits = _toD(j['estimatedUnits']),
        estimatedUnitsLabel = j['estimatedUnitsLabel']?.toString() ?? '';
}

// ---- Charging details -------------------------------------------------------
class ChargingDetails {
  final String? dateTime;            // "26 May 2025, Tuesday 02:30 PM"
  final String? startTime;           // ISO 8601
  final String? chargingId;          // present on Booking Summary
  final String? chargerId;           // present on estimate
  final String? connectorType;
  final String? connectorName;
  final String? chargingType;        // "DC Fast Charging"
  final num? power;
  final String? powerLabel;          // "60 kW"
  final String? estimatedDuration;   // "01 Hour - 1.5 Hour"
  final int estimatedDurationMinutes;

  ChargingDetails.fromJson(Map<String, dynamic> j)
      : dateTime = j['dateTime']?.toString(),
        startTime = j['startTime']?.toString(),
        chargingId = j['chargingId']?.toString(),
        chargerId = j['chargerId']?.toString(),
        connectorType = j['connectorType']?.toString(),
        connectorName = j['connectorName']?.toString(),
        chargingType = j['chargingType']?.toString(),
        power = j['power'] as num?,
        powerLabel = j['powerLabel']?.toString(),
        estimatedDuration = j['estimatedDuration']?.toString(),
        estimatedDurationMinutes = _toI(j['estimatedDurationMinutes']);
}

class VehicleBrief {
  final String? id;
  final String? name;
  final String? displayName; // "Tesla Model 3 - Logistics Alpha"
  final String? vehicleNumber;

  VehicleBrief.fromJson(Map<String, dynamic> j)
      : id = j['id']?.toString(),
        name = j['name']?.toString(),
        displayName = j['displayName']?.toString(),
        vehicleNumber = j['vehicleNumber']?.toString();
}

// ---- Booking summary (estimate + book + summary) ----------------------------
class BookingSummary {
  final String? bookingId;
  final String? chargingId;
  final String? status;        // upcoming | confirmed | active | ...
  final String? paymentStatus; // pending | completed
  final StationBlock? station;
  final ChargingDetails? chargingDetails;
  final VehicleBrief? vehicle;
  final PricingSummary? pricingSummary;
  final double totalAmount;
  final String totalAmountLabel;

  BookingSummary.fromJson(Map<String, dynamic> j)
      : bookingId = j['bookingId']?.toString(),
        chargingId = j['chargingId']?.toString(),
        status = j['status']?.toString(),
        paymentStatus = j['paymentStatus']?.toString(),
        station = j['station'] == null ? null : StationBlock.fromJson(j['station']),
        chargingDetails =
            j['chargingDetails'] == null ? null : ChargingDetails.fromJson(j['chargingDetails']),
        vehicle = j['vehicle'] == null ? null : VehicleBrief.fromJson(j['vehicle']),
        pricingSummary =
            j['pricingSummary'] == null ? null : PricingSummary.fromJson(j['pricingSummary']),
        totalAmount = _toD(j['totalAmount']),
        totalAmountLabel = j['totalAmountLabel']?.toString() ?? '';
}

// ---- Payment context (Select Payment Method screen) -------------------------
class SavedCard {
  final String id;
  final String? brand;     // Visa | Mastercard | ...
  final String? last4;
  final String? bankName;
  final String? cardType;  // credit | debit
  final bool isDefault;
  final String label;      // "Visa •••• 4242"

  SavedCard.fromJson(Map<String, dynamic> j)
      : id = j['id']?.toString() ?? '',
        brand = j['brand']?.toString(),
        last4 = j['last4']?.toString(),
        bankName = j['bankName']?.toString(),
        cardType = j['cardType']?.toString(),
        isDefault = j['isDefault'] == true,
        label = j['label']?.toString() ?? '';
}

class PaymentOption {
  final String method;   // upi | card | netbanking | other_upi | wallet
  final String title;    // "UPI"
  final String subtitle; // "Pay using your UPI app"
  final String group;    // upi | cards | more

  PaymentOption.fromJson(Map<String, dynamic> j)
      : method = j['method']?.toString() ?? '',
        title = j['title']?.toString() ?? '',
        subtitle = j['subtitle']?.toString() ?? '',
        group = j['group']?.toString() ?? '';
}

class WalletInfo {
  final double balance;
  final String balanceLabel; // "₹12,540.00"
  final bool sufficient;

  WalletInfo.fromJson(Map<String, dynamic> j)
      : balance = _toD(j['balance']),
        balanceLabel = j['balanceLabel']?.toString() ?? '',
        sufficient = j['sufficient'] == true;
}

class PaymentContext {
  final String bookingId;
  final double amount;
  final String amountLabel;
  final String currency;
  final bool alreadyPaid;
  final List<SavedCard> savedCards;
  final List<PaymentOption> paymentOptions;
  final WalletInfo wallet;

  PaymentContext.fromJson(Map<String, dynamic> j)
      : bookingId = j['bookingId']?.toString() ?? '',
        amount = _toD(j['amount']),
        amountLabel = j['amountLabel']?.toString() ?? '',
        currency = j['currency']?.toString() ?? 'INR',
        alreadyPaid = j['alreadyPaid'] == true,
        savedCards = (j['savedCards'] as List? ?? [])
            .map((e) => SavedCard.fromJson(e as Map<String, dynamic>))
            .toList(),
        paymentOptions = (j['paymentOptions'] as List? ?? [])
            .map((e) => PaymentOption.fromJson(e as Map<String, dynamic>))
            .toList(),
        wallet = WalletInfo.fromJson((j['wallet'] as Map<String, dynamic>?) ?? const {});
}

// ---- Pay result -------------------------------------------------------------
class PayResult {
  final String message;
  final bool success;
  final String status;       // success | pending | failed | processing
  final Map<String, dynamic>? payment;
  final String bookingPaymentStatus;
  final String bookingStatus;
  final double amount;
  final bool canStartCharging;

  PayResult.fromJson(Map<String, dynamic> j)
      : message = j['message']?.toString() ?? '',
        success = j['success'] == true,
        status = j['status']?.toString() ?? '',
        payment = j['payment'] as Map<String, dynamic>?,
        bookingPaymentStatus = (j['booking']?['paymentStatus'])?.toString() ?? 'pending',
        bookingStatus = (j['booking']?['status'])?.toString() ?? '',
        amount = _toD(j['booking']?['amount']),
        canStartCharging = j['canStartCharging'] == true;
}

// ---- Live session (after Start) ---------------------------------------------
class LiveSession {
  final bool isLive;
  final bool isPaused;
  final num? chargePercent;
  final num? power;
  final String? powerLabel;
  final String? connectorType;
  final String? startedAt;

  LiveSession.fromJson(Map<String, dynamic> j)
      : isLive = j['isLive'] == true,
        isPaused = j['isPaused'] == true,
        chargePercent = j['chargePercent'] as num?,
        power = j['power'] as num?,
        powerLabel = j['powerLabel']?.toString(),
        connectorType = j['connectorType']?.toString(),
        startedAt = j['startedAt']?.toString();
}

class StartResult {
  final String message;
  final String bookingId;
  final String status;       // active
  final bool isLive;
  final StationBlock? station;
  final LiveSession? live;
  final String? liveStatusUrl;

  StartResult.fromJson(Map<String, dynamic> j)
      : message = j['message']?.toString() ?? '',
        bookingId = j['bookingId']?.toString() ?? '',
        status = j['status']?.toString() ?? '',
        isLive = j['isLive'] == true,
        station = j['station'] == null ? null : StationBlock.fromJson(j['station']),
        live = j['live'] == null ? null : LiveSession.fromJson(j['live']),
        liveStatusUrl = j['liveStatusUrl']?.toString();
}

// ---- Duration option --------------------------------------------------------
class DurationOption {
  final String value; // "60-90"
  final String label; // "01 Hour - 1.5 Hour"
  final int minutes;  // 90

  DurationOption.fromJson(Map<String, dynamic> j)
      : value = j['value']?.toString() ?? '',
        label = j['label']?.toString() ?? '',
        minutes = _toI(j['minutes']);
}
```

---

## 5. Service layer

A single service that exposes the whole journey. Inject `ApiClient`.

```dart
class EvChargingService {
  EvChargingService(this._api);
  final ApiClient _api;

  // --- Station Details: connectors + grouped availability + pricing ---------
  Future<StationConnectors> getStationConnectors(String stationId) async {
    final j = await _api.getJson('/stations/$stationId/connectors');
    return StationConnectors.fromJson(j);
  }

  // --- (Optional) Resolve a scanned QR/charger code -------------------------
  Future<Map<String, dynamic>> scanCharger(String code, {String? stationId}) {
    return _api.getJson('/chargers/scan', query: {
      'code': code,
      if (stationId != null) 'stationId': stationId,
    });
  }

  // --- Start Charging: duration dropdown options ----------------------------
  Future<List<DurationOption>> getDurations() async {
    final j = await _api.getJson('/charging/durations');
    return (j['durations'] as List? ?? [])
        .map((e) => DurationOption.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  // --- Booking Summary: live price preview (no persistence) -----------------
  Future<BookingSummary> estimate({
    required String stationId,
    String? chargerId,
    String? connectorType,
    int? durationMinutes,
    String? durationValue,
    String? vehicleId,
    String? offerCode,
    String? startTimeIso,
  }) async {
    final j = await _api.postJson('/charging/estimate', body: {
      'stationId': stationId,
      if (chargerId != null) 'chargerId': chargerId,
      if (connectorType != null) 'connectorType': connectorType,
      if (durationMinutes != null) 'durationMinutes': durationMinutes,
      if (durationValue != null) 'durationValue': durationValue,
      if (vehicleId != null) 'vehicleId': vehicleId,
      if (offerCode != null) 'offerCode': offerCode,
      if (startTimeIso != null) 'startTime': startTimeIso,
    });
    return BookingSummary.fromJson(j);
  }

  // --- Proceed to Pay: persist the (unpaid) booking -------------------------
  Future<BookingSummary> createBooking({
    required String userId,
    required String stationId,
    String? chargerId,
    String? connectorType,
    String? vehicleId,
    int? durationMinutes,
    String? durationValue,
    String? offerCode,
    String? startTimeIso,
  }) async {
    final j = await _api.postJson('/charging/book', body: {
      'userId': userId,
      'stationId': stationId,
      if (chargerId != null) 'chargerId': chargerId,
      if (connectorType != null) 'connectorType': connectorType,
      if (vehicleId != null) 'vehicleId': vehicleId,
      if (durationMinutes != null) 'durationMinutes': durationMinutes,
      if (durationValue != null) 'durationValue': durationValue,
      if (offerCode != null) 'offerCode': offerCode,
      if (startTimeIso != null) 'startTime': startTimeIso,
    });
    return BookingSummary.fromJson(j['summary'] as Map<String, dynamic>);
  }

  Future<BookingSummary> getBookingSummary(String bookingId) async {
    final j = await _api.getJson('/charging/$bookingId/summary');
    return BookingSummary.fromJson(j['summary'] as Map<String, dynamic>);
  }

  // --- Select Payment Method screen -----------------------------------------
  Future<PaymentContext> getPaymentContext(String bookingId) async {
    final j = await _api.getJson('/charging/$bookingId/payment-context');
    return PaymentContext.fromJson(j);
  }

  // --- Pay (Processing → Successful) ----------------------------------------
  Future<PayResult> pay({
    required String bookingId,
    required String method,    // upi | card | netbanking | other_upi | wallet
    String? paymentMethodId,   // required when method == 'card'
    String? upiId,
    String? outcome,           // test hook: success | pending | failed
  }) async {
    final j = await _api.postJson('/charging/$bookingId/pay', body: {
      'method': method,
      if (paymentMethodId != null) 'paymentMethodId': paymentMethodId,
      if (upiId != null) 'upiId': upiId,
      if (outcome != null) 'outcome': outcome,
    });
    return PayResult.fromJson(j);
  }

  // --- Connect to Start Charging --------------------------------------------
  Future<StartResult> startCharging(String bookingId, {int? initialBattery}) async {
    final j = await _api.postJson('/charging/$bookingId/start', body: {
      if (initialBattery != null) 'initialBattery': initialBattery,
    });
    return StartResult.fromJson(j);
  }

  // --- Receipts / history ---------------------------------------------------
  Future<Map<String, dynamic>> getPayment(String paymentId) =>
      _api.getJson('/payments/item/$paymentId');

  Future<List<dynamic>> getUserPayments(String userId) =>
      _api.getList('/payments/user/$userId');
}
```

---

## 6. Endpoint reference (request / response)

### 6.1 Station Details — connectors & pricing

`GET /stations/:id/connectors`

**Response 200**

```json
{
  "stationId": "station-1",
  "stationName": "Jakhar's Power Point - Sector 62",
  "total": 6,
  "available": 4,
  "connectors": [
    {
      "id": "chg-ccs2-1",
      "name": "CCS2-01",
      "connectorType": "CCS2",
      "kind": "DC",
      "displayName": "CCS2 Connector",
      "power": 60,
      "powerLabel": "60 kW",
      "pricePerUnit": 18.61,
      "priceLabel": "₹18.61/Unit",
      "status": "online",
      "available": true,
      "availabilityLabel": "Available"
    }
  ],
  "byType": [
    {
      "connectorType": "CCS2",
      "displayName": "CCS2 Connector",
      "total": 6,
      "available": 4,
      "minPrice": 18.61,
      "maxPower": 60,
      "priceLabel": "₹18.61/Unit",
      "powerLabel": "60 kW",
      "availabilityLabel": "4/6 Available"
    }
  ]
}
```

**Errors:** `404` station not found.

> Use `byType` to render the grouped "Available Connectors" cards (the `4/6
> Available` badge). Use the flat `connectors` list for the per-connector
> selection rows on the "Select Connectors" screen.

---

### 6.2 Start Charging — duration options

`GET /charging/durations`

**Response 200**

```json
{
  "durations": [
    { "value": "30-60",  "label": "30 Min - 1 Hour",     "minutes": 60 },
    { "value": "60-90",  "label": "01 Hour - 1.5 Hour",  "minutes": 90 },
    { "value": "90-120", "label": "1.5 Hour - 2 Hour",   "minutes": 120 },
    { "value": "120-180","label": "2 Hour - 3 Hour",     "minutes": 180 }
  ]
}
```

---

### 6.3 Booking Summary — live estimate

`POST /charging/estimate`

**Request body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `stationId` | string | ✅ | |
| `chargerId` | string | – | A specific connector. If omitted, the cheapest available of `connectorType` is used. |
| `connectorType` | string | – | e.g. `"CCS2"` |
| `durationMinutes` | int ≥ 1 | – | Explicit minutes. |
| `durationValue` | string | – | A `value` from `/charging/durations` (e.g. `"60-90"`). |
| `vehicleId` | string | – | |
| `offerCode` | string | – | Promo code; applies a discount line. |
| `startTime` | ISO string | – | Defaults to now. |

```json
{ "stationId": "station-1", "connectorType": "CCS2", "durationValue": "60-90", "vehicleId": "veh-1" }
```

**Response 200**

```json
{
  "station": { "id": "station-1", "name": "Jakhar's Power Point - Sector 62", "address": "Plot 15, Jaipur, Rajasthan", "rating": 4.8 },
  "chargingDetails": {
    "dateTime": "26 May 2025, Tuesday 02:30 PM",
    "startTime": "2025-05-26T09:00:00.000Z",
    "connectorType": "CCS2",
    "connectorName": "CCS2-01",
    "chargerId": "chg-ccs2-1",
    "chargingType": "CCS2 Charging",
    "power": 60,
    "powerLabel": "60 kW",
    "estimatedDuration": "01 Hour - 1.5 Hour",
    "estimatedDurationMinutes": 90
  },
  "vehicle": { "id": "veh-1", "name": "Tesla Model 3", "vehicleNumber": "RJ14CJ4356" },
  "pricingSummary": {
    "items": [
      { "key": "energy",      "label": "Energy Charge",     "amount": 1674.9, "amountLabel": "₹1674.90" },
      { "key": "session",     "label": "Session Charges",   "amount": 20,     "amountLabel": "₹20.00" },
      { "key": "convenience", "label": "Convenience Cost",  "amount": 10,     "amountLabel": "₹10.00" },
      { "key": "gst",         "label": "GST (18%)",         "amount": 306.88, "amountLabel": "₹306.88" }
    ],
    "total": 2011.78,
    "totalLabel": "₹2011.78",
    "currency": "INR",
    "estimatedUnits": 90,
    "estimatedUnitsLabel": "90 kWh"
  },
  "totalAmount": 2011.78,
  "totalAmountLabel": "₹2011.78"
}
```

> Pricing is computed server-side: `energy = estimatedUnits(kWh) × pricePerUnit`,
> `estimatedUnits ≈ power(kW) × hours`, plus a flat session + convenience fee,
> then GST on the (discounted) subtotal. **Always render server values** — do not
> recompute on the client. If an `offerCode` applies, a `discount` line (negative
> `amount`) is added.

**Errors:** `404` station not found, `400` validation (e.g. `durationMinutes` < 1).

---

### 6.4 Proceed to Pay — create booking

`POST /charging/book` — same body as estimate but `userId` is **required**.

```json
{ "userId": "user-1", "stationId": "station-1", "connectorType": "CCS2", "vehicleId": "veh-1", "durationValue": "60-90" }
```

**Response 200**

```json
{
  "message": "Booking created",
  "summary": {
    "bookingId": "b3b1...e9",
    "chargingId": "b3b1...e9",
    "status": "confirmed",
    "paymentStatus": "pending",
    "station": { "id": "station-1", "name": "Jakhar's Power Point - Sector 62", "rating": 4.8 },
    "chargingDetails": { "chargingId": "b3b1...e9", "connectorType": "CCS2", "chargingType": "CCS2 Charging", "estimatedDuration": "01 Hour - 1.5 Hour", "estimatedDurationMinutes": 90 },
    "vehicle": { "id": "veh-1", "displayName": "Tesla Model 3 - RJ14CJ4356" },
    "pricingSummary": { "items": [/* ... */], "total": 2011.78, "totalLabel": "₹2011.78" },
    "totalAmount": 2011.78,
    "totalAmountLabel": "₹2011.78"
  }
}
```

**Errors:** `404` user/station not found, `400` no connector available / selected connector not available / validation.

> Persist `summary.bookingId` — it is the key for every subsequent step
> (payment-context, pay, start). The booking now also appears in the user's
> Bookings list with `paymentStatus: "pending"`.

---

### 6.5 Select Payment Method — payment context

`GET /charging/:bookingId/payment-context`

**Response 200**

```json
{
  "bookingId": "b3b1...e9",
  "amount": 2011.78,
  "amountLabel": "₹2011.78",
  "currency": "INR",
  "alreadyPaid": false,
  "savedCards": [
    { "id": "card-1", "brand": "Visa", "last4": "4242", "bankName": "HDFC", "cardType": "credit", "isDefault": true, "label": "Visa •••• 4242" }
  ],
  "paymentOptions": [
    { "method": "upi",       "title": "UPI",            "subtitle": "Pay using your UPI app",        "group": "upi" },
    { "method": "card",      "title": "Saved Cards",    "subtitle": "Visa, Mastercard & more",       "group": "cards" },
    { "method": "netbanking","title": "Net Banking",    "subtitle": "Pay using your bank account",   "group": "more" },
    { "method": "other_upi", "title": "Other UPI Apps", "subtitle": "PhonePe, Paytm & more",         "group": "more" },
    { "method": "wallet",    "title": "Wallet",         "subtitle": "Pay using your wallet balance", "group": "more" }
  ],
  "wallet": { "balance": 12540.00, "balanceLabel": "₹12540.00", "sufficient": true }
}
```

**Errors:** `404` booking not found.

> Render `wallet` as the "Recommended" option when `wallet.sufficient == true`.
> Group the rest using `paymentOptions[].group` (`upi`, `cards`, `more`).
> If `alreadyPaid == true`, skip straight to the Connect screen.

---

### 6.6 Pay — Processing → Successful

`POST /charging/:bookingId/pay`

**Request body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `method` | enum | ✅ | `upi` \| `card` \| `netbanking` \| `other_upi` \| `wallet` |
| `paymentMethodId` | string | when `method == card` | A `savedCards[].id` |
| `upiId` | string | – | For `upi` / `other_upi` |
| `outcome` | enum | – | **Test hook** to simulate the gateway: `success` (default) \| `pending` \| `failed` |

```json
{ "method": "wallet" }
```

**Response 200 (success)**

```json
{
  "message": "Payment Successful",
  "success": true,
  "status": "success",
  "payment": { "id": "pay-1", "bookingId": "b3b1...e9", "amount": 2011.78, "status": "success", "method": "wallet", "methodLabel": "Wallet", "gatewayRef": "PAY-1718...-4821" },
  "booking": { "id": "b3b1...e9", "paymentStatus": "completed", "status": "confirmed", "amount": 2011.78, "amountLabel": "₹2011.78" },
  "canStartCharging": true
}
```

**Behaviours & errors**

- **Idempotent:** calling again after success returns `success: true` with the
  existing payment (no double charge).
- `400` **Insufficient wallet balance** when `method == wallet` and balance <
  amount (a `failed` Payment row is still recorded).
- `400` `paymentMethodId is required when paying by card`.
- `404` booking / saved card not found.
- Wallet payments debit the balance and write a `WalletTransaction`.
- Advance to the Connect screen only when `canStartCharging == true`.

---

### 6.7 Connect to Start Charging

`POST /charging/:bookingId/start`

**Request body** (optional)

```json
{ "initialBattery": 35 }
```

**Response 200**

```json
{
  "message": "Charging started",
  "bookingId": "b3b1...e9",
  "status": "active",
  "isLive": true,
  "station": { "id": "station-1", "name": "Jakhar's Power Point - Sector 62" },
  "live": { "isLive": true, "isPaused": false, "chargePercent": 35, "power": 60, "powerLabel": "60 kW", "connectorType": "CCS2", "startedAt": "2025-05-26T09:05:00.000Z" },
  "liveStatusUrl": "/data/ev/charging/b3b1...e9/live"
}
```

**Errors**

- `402` **Payment is required before starting charging** (booking not paid).
- `404` booking not found.
- Calling again while already live returns `status: "active"`, `isLive: true`
  (safe to retry — "You're All Set").

---

### 6.8 Receipts

- `GET /payments/item/:id` → a single `Payment` object.
- `GET /payments/user/:userId` → `Payment[]` (most recent first).

---

## 7. Orchestrating the full flow

A controller that walks the journey end-to-end. Adapt to your state solution
(Riverpod / Bloc / Provider); the sequencing is what matters.

```dart
class ChargingFlowController extends ChangeNotifier {
  ChargingFlowController(this._service, {required this.userId});
  final EvChargingService _service;
  final String userId;

  // Selections
  String? stationId;
  String? connectorId;
  String? connectorType;
  String? vehicleId;
  String durationValue = '60-90';

  // Server state
  BookingSummary? summary;
  PaymentContext? paymentContext;
  PayResult? payResult;
  StartResult? startResult;

  bool loading = false;
  String? error;

  Future<void> _guard(Future<void> Function() body) async {
    loading = true; error = null; notifyListeners();
    try {
      await body();
    } on ApiException catch (e) {
      error = e.message;
    } catch (e) {
      error = 'Something went wrong. Please try again.';
    } finally {
      loading = false; notifyListeners();
    }
  }

  // Screen 2 → live price preview as the user tweaks connector/duration.
  Future<void> refreshEstimate() => _guard(() async {
        summary = await _service.estimate(
          stationId: stationId!,
          chargerId: connectorId,
          connectorType: connectorType,
          durationValue: durationValue,
          vehicleId: vehicleId,
        );
      });

  // Screen 3 → "Proceed to Pay": persist the booking.
  Future<void> createBooking() => _guard(() async {
        summary = await _service.createBooking(
          userId: userId,
          stationId: stationId!,
          chargerId: connectorId,
          connectorType: connectorType,
          vehicleId: vehicleId,
          durationValue: durationValue,
        );
      });

  // Screen 4 → load payment options for the booking.
  Future<void> loadPaymentContext() => _guard(() async {
        paymentContext = await _service.getPaymentContext(summary!.bookingId!);
      });

  // Screen 5 → pay. Returns true when the app may advance to Connect.
  Future<bool> pay({required String method, String? cardId, String? upiId}) async {
    bool ok = false;
    await _guard(() async {
      payResult = await _service.pay(
        bookingId: summary!.bookingId!,
        method: method,
        paymentMethodId: cardId,
        upiId: upiId,
      );
      ok = payResult!.canStartCharging;
    });
    return ok;
  }

  // Screen 6 → "I'm plugged in" / Start.
  Future<bool> start({int? initialBattery}) async {
    bool live = false;
    await _guard(() async {
      startResult = await _service.startCharging(summary!.bookingId!, initialBattery: initialBattery);
      live = startResult!.isLive;
    });
    return live;
  }
}
```

### 7.1 Handling the "Processing Payment" screen

`pay` resolves synchronously in this implementation, but treat `pending`/
`processing` as a real possibility (gateways are async). Show the spinner while
the request is in flight, and if `status == 'pending'`, poll the receipt until it
settles:

```dart
Future<PayResult> payAndAwait({
  required String bookingId,
  required String method,
  String? cardId,
}) async {
  final res = await _service.pay(bookingId: bookingId, method: method, paymentMethodId: cardId);
  if (res.status != 'pending') return res;

  // Poll the booking summary until paymentStatus flips to "completed".
  for (var i = 0; i < 10; i++) {
    await Future.delayed(const Duration(seconds: 2));
    final s = await _service.getBookingSummary(bookingId);
    if (s.paymentStatus == 'completed') {
      return PayResult.fromJson({
        'message': 'Payment Successful', 'success': true, 'status': 'success',
        'booking': {'paymentStatus': 'completed', 'status': s.status},
        'canStartCharging': true,
      });
    }
  }
  return res; // still pending — let the user retry / check later
}
```

---

## 8. Edge cases, validation & race conditions

| Scenario | What the API does | What the app should do |
|---|---|---|
| Missing `stationId` / `userId` | `400` with field in `message` | Validate the form before calling; surface inline. |
| `durationMinutes < 1` or absurdly large | `400` (schema bounds) | Constrain the picker to the values from `/charging/durations`. |
| Connector goes offline between select & book | `400` "Selected connector is not available" | Re-fetch `/stations/:id/connectors`, ask user to reselect. |
| **Double tap "Pay"** | Idempotent: second call returns the same successful payment | Disable the button while in flight; trust `success`/`canStartCharging`. |
| Wallet balance too low | `400` "Insufficient wallet balance" (records a `failed` payment) | Offer top-up or another method; show `wallet.balanceLabel`. |
| Card method without `paymentMethodId` | `400` | Require a selected card before enabling Pay. |
| **Start before paying** | `402` "Payment is required before starting charging" | Route the user back to payment. |
| **Double tap "Start"** | Returns `status:"active"`, `isLive:true` | Safe; just navigate to the live screen. |
| Network timeout | `ApiException(statusCode: 0)` | Retry with backoff; the create/pay/start steps are safe to retry. |
| Stale booking re-opened | `GET /charging/:bookingId/summary` rebuilds it | Use it to re-hydrate the summary screen. |

### General error handling

```dart
try {
  await controller.pay(method: 'wallet');
} on ApiException catch (e) {
  if (e.isPaymentRequired) {
    showSnack('Please complete payment first.');
  } else if (e.statusCode == 400 && e.message.contains('balance')) {
    showTopUpSheet();
  } else if (e.isNotFound) {
    showSnack('This booking is no longer available.');
  } else {
    showSnack(e.message);
  }
}
```

---

## 9. Quick reference

| Action | Method | Path | Key request fields | Returns |
|---|---|---|---|---|
| Connectors + pricing | GET | `/stations/:id/connectors` | – | `connectors[]`, `byType[]` |
| Scan charger | GET | `/chargers/scan` | `code`, `stationId?` | `charger`, `station`, `connectors[]`, `canStart` |
| Duration options | GET | `/charging/durations` | – | `durations[]` |
| Price estimate | POST | `/charging/estimate` | `stationId`, `connectorType?`/`chargerId?`, `durationValue?`, `vehicleId?` | `BookingSummary` (no id) |
| Create booking | POST | `/charging/book` | `userId`, `stationId`, … | `{ summary }` with `bookingId` |
| Re-open summary | GET | `/charging/:bookingId/summary` | – | `{ summary }` |
| Payment context | GET | `/charging/:bookingId/payment-context` | – | amount, `savedCards`, `paymentOptions`, `wallet` |
| Pay | POST | `/charging/:bookingId/pay` | `method`, `paymentMethodId?`, `upiId?` | `PayResult` |
| Start charging | POST | `/charging/:bookingId/start` | `initialBattery?` | `StartResult` |
| Payment receipt | GET | `/payments/item/:id` | – | `Payment` |
| Payment history | GET | `/payments/user/:userId` | – | `Payment[]` |

### Supporting endpoints (from `EvAppDataApi`, same `/data/ev` prefix)

| Action | Method | Path |
|---|---|---|
| Login | POST | `/auth/login` |
| Send / verify OTP | POST | `/auth/send-otp`, `/auth/verify-otp` |
| Profile | GET / PUT | `/profile/:id` |
| Stations list | GET | `/stations` |
| Nearby stations | GET | `/stations/nearby?lat=&lng=&radius=&limit=` |
| Station detail | GET | `/stations/:id` |
| User vehicles | GET | `/vehicles/:userId` |
| Wallet | GET | `/wallet/:userId` |
| Offers | GET | `/offers` |

---

## 10. Notes & assumptions

- Money is in **INR**; amounts are numbers (₹) and every amount also ships with a
  preformatted `*Label` string — prefer the label for display.
- IDs are opaque strings (UUIDs / codes). Never assume a format.
- `outcome` on `pay` is a **testing hook** to simulate gateway results; do not send
  it from production builds.
- Pricing constants currently applied server-side: GST 18%, session fee ₹20,
  convenience fee ₹10, fallback tariff ₹18/kWh, fallback power 30 kW. These can
  change — always use the values returned by `estimate` / `payment-context`.
- These endpoints are **unauthenticated today**; gate them behind your auth layer
  before production and derive `userId` from the verified token.

> This guide reflects the `EvChargingApi` contract as implemented in
> `packages/core/src/modules/Jakhar/src/module/EvChargingApi.ts`. If route paths
> or field names change there, update this document to match.
```
