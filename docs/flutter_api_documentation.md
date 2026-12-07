# CitrineOS EV App — Flutter API Documentation

> **Base URL:** `http://<server>:8080/data/ev`  
> **Content-Type:** `application/json`  
> **All monetary values:** INR (Indian Rupees), `double`  
> **All timestamps:** ISO 8601 strings, e.g. `"2025-05-20T10:00:00.000Z"`

---

## Table of Contents

1. [Setup — http client & error handling](#1-setup)
2. [Dart model classes](#2-dart-models)
3. [Auth APIs](#3-auth)
4. [Profile APIs](#4-profile)
5. [Station APIs](#5-stations)
6. [Slot Booking flow](#6-slot-booking)
7. [Booking Summary & Payment](#7-booking-summary--payment)
8. [Live Charging APIs](#8-live-charging)
9. [Charging Session Ended / Refund](#9-session-ended--refund)
10. [Reviews APIs](#10-reviews)
11. [Wallet & Top-Up APIs](#11-wallet--top-up)
12. [Payment Methods (Saved Cards)](#12-payment-methods)
13. [Vehicles APIs](#13-vehicles)
14. [Favourites APIs](#14-favourites)
15. [Offers APIs](#15-offers)
16. [Support / Tickets APIs](#16-support--tickets)
17. [Invoices APIs](#17-invoices)
18. [Route Planner API](#18-route-planner)
19. [Home / Dashboard API](#19-home--dashboard)
20. [Reference / Dropdown APIs](#20-reference--dropdowns)
21. [Screen-by-screen flow guide](#21-screen-by-screen-flow-guide)

---

## 1. Setup

### pubspec.yaml dependencies

```yaml
dependencies:
  http: ^1.2.1
  shared_preferences: ^2.2.3
  flutter_secure_storage: ^9.0.0
```

### lib/core/api_client.dart

```dart
import 'dart:convert';
import 'package:http/http.dart' as http;

class ApiException implements Exception {
  final int statusCode;
  final String message;
  final Map<String, dynamic>? data;

  const ApiException({
    required this.statusCode,
    required this.message,
    this.data,
  });

  @override
  String toString() => 'ApiException($statusCode): $message';

  bool get isNotFound     => statusCode == 404;
  bool get isUnauthorized => statusCode == 401;
  bool get isForbidden    => statusCode == 403;
  bool get isConflict     => statusCode == 409;
  bool get isValidation   => statusCode == 400;
  bool get isServer       => statusCode >= 500;
}
```


```dart
class ApiClient {
  static const String baseUrl = 'http://YOUR_SERVER:8080/data/ev';
  static String? _userId;          // set after login

  static void setUserId(String id) => _userId = id;
  static String get userId {
    assert(_userId != null, 'userId not set — call ApiClient.setUserId() after login');
    return _userId!;
  }

  static Future<Map<String, dynamic>> get(String path,
      {Map<String, String>? query}) async {
    final uri = Uri.parse('$baseUrl/$path')
        .replace(queryParameters: query);
    final res = await http.get(uri, headers: _headers());
    return _handle(res);
  }

  static Future<Map<String, dynamic>> post(String path,
      {Map<String, dynamic>? body}) async {
    final uri = Uri.parse('$baseUrl/$path');
    final res = await http.post(uri,
        headers: _headers(), body: jsonEncode(body ?? {}));
    return _handle(res);
  }

  static Future<Map<String, dynamic>> put(String path,
      {Map<String, dynamic>? body}) async {
    final uri = Uri.parse('$baseUrl/$path');
    final res = await http.put(uri,
        headers: _headers(), body: jsonEncode(body ?? {}));
    return _handle(res);
  }

  static Future<Map<String, dynamic>> delete(String path) async {
    final uri = Uri.parse('$baseUrl/$path');
    final res = await http.delete(uri, headers: _headers());
    return _handle(res);
  }

  static Map<String, String> _headers() => {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      };

  static Map<String, dynamic> _handle(http.Response res) {
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 200 && res.statusCode < 300) return body;
    throw ApiException(
      statusCode: res.statusCode,
      message: body['message'] as String? ?? 'Unknown error',
      data: body,
    );
  }
}
```

### Error handling pattern (use everywhere)

```dart
Future<void> exampleCall() async {
  try {
    final data = await ApiClient.post('auth/login',
        body: {'email': email, 'password': password});
    // success
  } on ApiException catch (e) {
    if (e.isUnauthorized)  showSnack('Invalid email or password');
    else if (e.isConflict) showSnack('Email already registered');
    else if (e.isValidation) showSnack(e.message);
    else showSnack('Something went wrong (${e.statusCode})');
  } catch (e) {
    showSnack('No internet connection');
  }
}
```

---


## 2. Dart Models

### lib/models/user_model.dart

```dart
class UserModel {
  final String id;
  final String? name;
  final String? email;
  final String? mobile;
  final String? avatar;
  final String? city;
  final String? state;
  final double walletBalance;
  final int vehicles;
  final String status;      // Active | Suspended
  final String role;        // EV_USER

  const UserModel({
    required this.id,
    this.name,
    this.email,
    this.mobile,
    this.avatar,
    this.city,
    this.state,
    this.walletBalance = 0,
    this.vehicles = 0,
    this.status = 'Active',
    this.role = 'EV_USER',
  });

  factory UserModel.fromJson(Map<String, dynamic> j) => UserModel(
    id:            j['id'] as String,
    name:          j['name'] as String?,
    email:         j['email'] as String?,
    mobile:        j['mobile'] as String?,
    avatar:        j['avatar'] as String?,
    city:          j['city'] as String?,
    state:         j['state'] as String?,
    walletBalance: (j['walletBalance'] as num?)?.toDouble() ?? 0,
    vehicles:      (j['vehicles'] as num?)?.toInt() ?? 0,
    status:        j['status'] as String? ?? 'Active',
    role:          j['role'] as String? ?? 'EV_USER',
  );
}
```


### lib/models/station_model.dart

```dart
class ConnectorInfo {
  final String type;
  final String label;
  final String? powerLabel;
  final double maxPower;
  final double pricePerKwh;
  final String priceLabel;
  final int totalSlots;
  final int availableSlots;
  final bool available;
  final String availabilityLabel;

  factory ConnectorInfo.fromJson(Map<String, dynamic> j) => ConnectorInfo(
    type:              j['type'] as String,
    label:             j['label'] as String,
    powerLabel:        j['powerLabel'] as String?,
    maxPower:          (j['maxPower'] as num?)?.toDouble() ?? 0,
    pricePerKwh:       (j['pricePerKwh'] as num?)?.toDouble() ?? 0,
    priceLabel:        j['priceLabel'] as String? ?? '',
    totalSlots:        (j['totalSlots'] as num?)?.toInt() ?? 0,
    availableSlots:    (j['availableSlots'] as num?)?.toInt() ?? 0,
    available:         j['available'] as bool? ?? false,
    availabilityLabel: j['availabilityLabel'] as String? ?? '',
  );

  const ConnectorInfo({
    required this.type, required this.label, this.powerLabel,
    required this.maxPower, required this.pricePerKwh,
    required this.priceLabel, required this.totalSlots,
    required this.availableSlots, required this.available,
    required this.availabilityLabel,
  });
}

class PricingDetail {
  final String key;         // dc | ac | parking
  final String title;
  final String subtitle;
  final double rate;
  final String unit;        // kWh | hour
  final String rateLabel;

  factory PricingDetail.fromJson(Map<String, dynamic> j) => PricingDetail(
    key: j['key'] as String, title: j['title'] as String,
    subtitle: j['subtitle'] as String,
    rate: (j['rate'] as num).toDouble(),
    unit: j['unit'] as String, rateLabel: j['rateLabel'] as String,
  );

  const PricingDetail({
    required this.key, required this.title, required this.subtitle,
    required this.rate, required this.unit, required this.rateLabel,
  });
}

class RatingDistribution {
  final int star;
  final int count;
  final int percent;

  factory RatingDistribution.fromJson(Map<String, dynamic> j) =>
      RatingDistribution(
        star:    (j['star'] as num).toInt(),
        count:   (j['count'] as num).toInt(),
        percent: (j['percent'] as num).toInt(),
      );

  const RatingDistribution({
    required this.star, required this.count, required this.percent,
  });
}

class RatingSummary {
  final double average;
  final int count;
  final List<RatingDistribution> distribution;

  factory RatingSummary.fromJson(Map<String, dynamic> j) => RatingSummary(
    average:      (j['average'] as num?)?.toDouble() ?? 0,
    count:        (j['count'] as num?)?.toInt() ?? 0,
    distribution: (j['distribution'] as List<dynamic>? ?? [])
        .map((e) => RatingDistribution.fromJson(e as Map<String, dynamic>))
        .toList(),
  );

  const RatingSummary({
    required this.average, required this.count, required this.distribution,
  });
}
```


```dart
class StationDetail {
  final String id;
  final String name;
  final String? address;
  final String? city;
  final String? state;
  final String? pincode;
  final String? sector;
  final String? contactNumber;
  final double? lat;
  final double? lng;
  final String? image;
  final double rating;
  final int reviewCount;
  final double pricePerUnit;
  final bool isFastCharging;
  final double maxPower;
  final List<String> connectorTypes;
  final int availableChargers;
  final int totalChargers;
  final String availabilityLabel;
  // Station Details screen extras
  final List<ConnectorInfo> connectors;
  final List<PricingDetail> pricingDetails;
  final RatingSummary ratingSummary;
  final Map<String, dynamic>? hours;   // isOpen, openTime, closeTime, statusLabel
  final Map<String, dynamic>? slots;   // total, available, label

  factory StationDetail.fromJson(Map<String, dynamic> j) => StationDetail(
    id:                 j['id'] as String,
    name:               j['name'] as String,
    address:            j['address'] as String?,
    city:               j['city'] as String?,
    state:              j['state'] as String?,
    pincode:            j['pincode'] as String?,
    sector:             j['sector'] as String?,
    contactNumber:      j['contactNumber'] as String?,
    lat:                (j['lat'] as num?)?.toDouble(),
    lng:                (j['lng'] as num?)?.toDouble(),
    image:              j['image'] as String?,
    rating:             (j['rating'] as num?)?.toDouble() ?? 0,
    reviewCount:        (j['reviewCount'] as num?)?.toInt() ?? 0,
    pricePerUnit:       (j['pricePerUnit'] as num?)?.toDouble() ?? 0,
    isFastCharging:     j['isFastCharging'] as bool? ?? false,
    maxPower:           (j['maxPower'] as num?)?.toDouble() ?? 0,
    connectorTypes:     List<String>.from(j['connectorTypes'] as List? ?? []),
    availableChargers:  (j['availableChargers'] as num?)?.toInt() ?? 0,
    totalChargers:      (j['totalChargers'] as num?)?.toInt() ?? 0,
    availabilityLabel:  j['availabilityLabel'] as String? ?? '',
    connectors:  (j['connectors'] as List<dynamic>? ?? [])
        .map((e) => ConnectorInfo.fromJson(e as Map<String, dynamic>)).toList(),
    pricingDetails: (j['pricingDetails'] as List<dynamic>? ?? [])
        .map((e) => PricingDetail.fromJson(e as Map<String, dynamic>)).toList(),
    ratingSummary: j['ratingSummary'] != null
        ? RatingSummary.fromJson(j['ratingSummary'] as Map<String, dynamic>)
        : RatingSummary(average: 0, count: 0, distribution: []),
    hours: j['hours'] as Map<String, dynamic>?,
    slots: j['slots'] as Map<String, dynamic>?,
  );

  const StationDetail({
    required this.id, required this.name, this.address, this.city,
    this.state, this.pincode, this.sector, this.contactNumber,
    this.lat, this.lng, this.image,
    required this.rating, required this.reviewCount,
    required this.pricePerUnit, required this.isFastCharging,
    required this.maxPower, required this.connectorTypes,
    required this.availableChargers, required this.totalChargers,
    required this.availabilityLabel, required this.connectors,
    required this.pricingDetails, required this.ratingSummary,
    this.hours, this.slots,
  });
}
```


### lib/models/booking_model.dart

```dart
class PricingLine {
  final String label;
  final double amount;
  final String amountLabel;

  factory PricingLine.fromJson(Map<String, dynamic> j) => PricingLine(
    label:       j['label'] as String,
    amount:      (j['amount'] as num).toDouble(),
    amountLabel: j['amountLabel'] as String,
  );

  const PricingLine({
    required this.label, required this.amount, required this.amountLabel,
  });
}

class BookingPricing {
  final double ratePerKwh;
  final double units;
  final double energyCharge;
  final double sessionCharge;
  final double convenienceFee;
  final double gstPercent;
  final double gstAmount;
  final double total;
  final String totalLabel;
  final String rateLabel;
  final List<PricingLine> lines;

  factory BookingPricing.fromJson(Map<String, dynamic> j) => BookingPricing(
    ratePerKwh:     (j['ratePerKwh'] as num?)?.toDouble() ?? 0,
    units:          (j['units'] as num?)?.toDouble() ?? 0,
    energyCharge:   (j['energyCharge'] as num?)?.toDouble() ?? 0,
    sessionCharge:  (j['sessionCharge'] as num?)?.toDouble() ?? 0,
    convenienceFee: (j['convenienceFee'] as num?)?.toDouble() ?? 0,
    gstPercent:     (j['gstPercent'] as num?)?.toDouble() ?? 18,
    gstAmount:      (j['gstAmount'] as num?)?.toDouble() ?? 0,
    total:          (j['total'] as num?)?.toDouble()
                    ?? (j['payable'] as num?)?.toDouble() ?? 0,
    totalLabel:     j['totalLabel'] as String?
                    ?? j['payableLabel'] as String? ?? '₹0.00',
    rateLabel:      j['rateLabel'] as String? ?? '',
    lines: (j['lines'] as List<dynamic>? ?? [])
        .map((e) => PricingLine.fromJson(e as Map<String, dynamic>)).toList(),
  );

  const BookingPricing({
    required this.ratePerKwh, required this.units,
    required this.energyCharge, required this.sessionCharge,
    required this.convenienceFee, required this.gstPercent,
    required this.gstAmount, required this.total,
    required this.totalLabel, required this.rateLabel,
    required this.lines,
  });
}

class BookingModel {
  final String id;
  final String? bookingCode;
  final String? userId;
  final String? stationId;
  final String? chargerId;
  final String? vehicleId;
  final String? stationName;
  final String? stationAddress;
  final String? stationImage;
  final String status;          // confirmed|active|completed|cancelled
  final String statusLabel;
  final String? startTime;
  final String? endTime;
  final String? connectorType;
  final String? connectorName;
  final double? power;
  final String? connectorSummary;
  final double energy;
  final double amount;
  final bool isLive;
  final bool isPaused;
  final int chargePercent;
  final Map<String, dynamic>? vehicle;
  final Map<String, dynamic>? actions;
  // Full summary screen extras
  final Map<String, dynamic>? bookingDetails;
  final BookingPricing? pricingSummary;
  final Map<String, dynamic>? hold;

  factory BookingModel.fromJson(Map<String, dynamic> j) => BookingModel(
    id:               j['id'] as String,
    bookingCode:      j['bookingCode'] as String?,
    userId:           j['userId'] as String?,
    stationId:        j['stationId'] as String?,
    chargerId:        j['chargerId'] as String?,
    vehicleId:        j['vehicleId'] as String?,
    stationName:      j['stationName'] as String?,
    stationAddress:   j['stationAddress'] as String?,
    stationImage:     j['stationImage'] as String?,
    status:           j['status'] as String? ?? 'confirmed',
    statusLabel:      j['statusLabel'] as String? ?? '',
    startTime:        j['startTime'] as String?,
    endTime:          j['endTime'] as String?,
    connectorType:    j['connectorType'] as String?,
    connectorName:    j['connectorName'] as String?,
    power:            (j['power'] as num?)?.toDouble(),
    connectorSummary: j['connectorSummary'] as String?,
    energy:           (j['energy'] as num?)?.toDouble() ?? 0,
    amount:           (j['amount'] as num?)?.toDouble() ?? 0,
    isLive:           j['isLive'] as bool? ?? false,
    isPaused:         j['isPaused'] as bool? ?? false,
    chargePercent:    (j['chargePercent'] as num?)?.toInt() ?? 0,
    vehicle:          j['vehicle'] as Map<String, dynamic>?,
    actions:          j['actions'] as Map<String, dynamic>?,
    bookingDetails:   j['bookingDetails'] as Map<String, dynamic>?,
    pricingSummary:   j['pricingSummary'] != null
        ? BookingPricing.fromJson(j['pricingSummary'] as Map<String, dynamic>)
        : null,
    hold: j['hold'] as Map<String, dynamic>?,
  );

  const BookingModel({
    required this.id, this.bookingCode, this.userId,
    this.stationId, this.chargerId, this.vehicleId,
    this.stationName, this.stationAddress, this.stationImage,
    required this.status, required this.statusLabel,
    this.startTime, this.endTime, this.connectorType, this.connectorName,
    this.power, this.connectorSummary,
    required this.energy, required this.amount,
    required this.isLive, required this.isPaused,
    required this.chargePercent, this.vehicle, this.actions,
    this.bookingDetails, this.pricingSummary, this.hold,
  });
}
```


### lib/models/review_model.dart

```dart
class ReviewModel {
  final String id;
  final String? userId;
  final String userName;
  final String? userAvatar;
  final int rating;
  final String comment;
  final int likes;
  final int dislikes;
  final bool verified;
  final String? createdAt;
  final String? timeAgo;       // "58 Minutes Ago" / "1 Day Ago"

  factory ReviewModel.fromJson(Map<String, dynamic> j) => ReviewModel(
    id:         j['id'] as String,
    userId:     j['userId'] as String?,
    userName:   j['userName'] as String? ?? 'EV Driver',
    userAvatar: j['userAvatar'] as String?,
    rating:     (j['rating'] as num?)?.toInt() ?? 0,
    comment:    j['comment'] as String? ?? '',
    likes:      (j['likes'] as num?)?.toInt() ?? 0,
    dislikes:   (j['dislikes'] as num?)?.toInt() ?? 0,
    verified:   j['verified'] as bool? ?? true,
    createdAt:  j['createdAt'] as String?,
    timeAgo:    j['timeAgo'] as String?,
  );

  const ReviewModel({
    required this.id, this.userId, required this.userName,
    this.userAvatar, required this.rating, required this.comment,
    required this.likes, required this.dislikes, required this.verified,
    this.createdAt, this.timeAgo,
  });
}
```

### lib/models/refund_model.dart

```dart
class RefundModel {
  final String? id;
  final String? refundId;       // display ref like "W14123467899"
  final String? bookingId;
  final String status;          // Successful | Processing | Rejected
  final bool success;
  final double refundAmount;
  final String refundAmountLabel;
  final double originalAmount;
  final String originalAmountLabel;
  final double totalChargedAmount;
  final String totalChargedLabel;
  final String paymentMethod;   // EV Wallet | Card | UPI
  final String note;
  final String? createdAt;

  factory RefundModel.fromJson(Map<String, dynamic> j) => RefundModel(
    id:                  j['id'] as String?,
    refundId:            j['refundId'] as String?,
    bookingId:           j['bookingId'] as String?,
    status:              j['status'] as String? ?? 'Processing',
    success:             j['success'] as bool? ?? false,
    refundAmount:        (j['refundAmount'] as num?)?.toDouble() ?? 0,
    refundAmountLabel:   j['refundAmountLabel'] as String? ?? '₹0.00',
    originalAmount:      (j['originalAmount'] as num?)?.toDouble() ?? 0,
    originalAmountLabel: j['originalAmountLabel'] as String? ?? '₹0.00',
    totalChargedAmount:  (j['totalChargedAmount'] as num?)?.toDouble() ?? 0,
    totalChargedLabel:   j['totalChargedLabel'] as String? ?? '₹0.00',
    paymentMethod:       j['paymentMethod'] as String? ?? 'EV Wallet',
    note:                j['note'] as String? ?? '',
    createdAt:           j['createdAt'] as String?,
  );

  const RefundModel({
    this.id, this.refundId, this.bookingId,
    required this.status, required this.success,
    required this.refundAmount, required this.refundAmountLabel,
    required this.originalAmount, required this.originalAmountLabel,
    required this.totalChargedAmount, required this.totalChargedLabel,
    required this.paymentMethod, required this.note, this.createdAt,
  });
}
```

### lib/models/vehicle_model.dart

```dart
class VehicleModel {
  final String id;
  final String userId;
  final String ownerName;
  final String vehicleNumber;
  final String? brand;
  final String? model;
  final String? vehicleType;
  final String? chargingType;
  final String? batteryCapacity;
  final double range;
  final String? image;
  final String status;

  factory VehicleModel.fromJson(Map<String, dynamic> j) => VehicleModel(
    id:              j['id'] as String,
    userId:          j['userId'] as String,
    ownerName:       j['ownerName'] as String,
    vehicleNumber:   j['vehicleNumber'] as String,
    brand:           j['brand'] as String?,
    model:           j['model'] as String?,
    vehicleType:     j['vehicleType'] as String?,
    chargingType:    j['chargingType'] as String?,
    batteryCapacity: j['batteryCapacity'] as String?,
    range:           (j['range'] as num?)?.toDouble() ?? 0,
    image:           j['image'] as String?,
    status:          j['status'] as String? ?? 'Active',
  );

  const VehicleModel({
    required this.id, required this.userId, required this.ownerName,
    required this.vehicleNumber, this.brand, this.model,
    this.vehicleType, this.chargingType, this.batteryCapacity,
    required this.range, this.image, required this.status,
  });
}
```

---


## 3. Auth

All auth endpoints: `POST /data/ev/auth/*`

---

### 3.1 Login

```
POST /data/ev/auth/login
```

**Request body**

| Field      | Type   | Required | Notes                  |
|------------|--------|----------|------------------------|
| `email`    | string | ✅       | valid email format     |
| `password` | string | ✅       | min 1 character        |

**Response**

```json
{
  "message": "Login successful",
  "user": { "id": "uuid", "name": "Rajesh Ray", "email": "...", "walletBalance": 10000, ... }
}
```

**Error codes**

| Code | Meaning                       |
|------|-------------------------------|
| 401  | Invalid email or password     |
| 403  | Account suspended             |

**Flutter**

```dart
Future<UserModel> login(String email, String password) async {
  final data = await ApiClient.post('auth/login',
      body: {'email': email, 'password': password});
  final user = UserModel.fromJson(data['user'] as Map<String, dynamic>);
  ApiClient.setUserId(user.id);
  return user;
}
```

---

### 3.2 Signup

```
POST /data/ev/auth/signup
```

**Request body**

| Field      | Type   | Required |
|------------|--------|----------|
| `name`     | string | ✅       |
| `email`    | string | ✅       |
| `mobile`   | string | ✅ (10+) |
| `password` | string | ✅ (6+)  |
| `city`     | string |          |
| `state`    | string |          |

**Error codes:** 409 = email already registered

---

### 3.3 Register (onboarding — Individual or Enterprise)

```
POST /data/ev/auth/register
```

**Individual request**

```json
{
  "accountType": "Individual",
  "fullName": "Rajesh Ray",
  "countryCode": "+91",
  "phone": "9999999999",
  "state": "Rajasthan",
  "city": "Jaipur",
  "latitude": 26.9124,
  "longitude": 75.7873,
  "email": "rajesh@example.com",
  "password": "secret123"
}
```

**Enterprise request**

```json
{
  "accountType": "Enterprise",
  "enterpriseName": "Jakhar Power Pvt Ltd",
  "referralCode": "REF001",
  "email": "info@jakhar.com",
  "password": "secret123"
}
```

**Error codes:** 400 = missing required field, 409 = email collision

---

### 3.4 Send OTP

```
POST /data/ev/auth/send-otp
```

```json
{ "mobile": "9999999999" }
```

**Response** (dev mode returns OTP in response; production sends SMS)

```json
{ "message": "OTP sent", "otp": "123456" }
```

---

### 3.5 Verify OTP

```
POST /data/ev/auth/verify-otp
```

```json
{ "mobile": "9999999999", "otp": "123456" }
```

**Error codes:** 400 = invalid/expired OTP, 404 = mobile not found

---


## 4. Profile

### 4.1 Get profile

```
GET /data/ev/profile/:userId
```

Returns full `UserModel` JSON.

```dart
Future<UserModel> getProfile(String userId) async {
  final data = await ApiClient.get('profile/$userId');
  return UserModel.fromJson(data);
}
```

---

### 4.2 Update profile

```
PUT /data/ev/profile/:userId
```

**Accepted fields** (all optional, send only changed fields)

| Field            | Type   | Notes                            |
|------------------|--------|----------------------------------|
| `fullName`       | string | alias for `name`                 |
| `phone`          | string | alias for `mobile`               |
| `email`          | string | must be unique — 409 on conflict |
| `avatar`         | string | image URL                        |
| `city`           | string |                                  |
| `state`          | string |                                  |
| `latitude`       | number |                                  |
| `longitude`      | number |                                  |
| `enterpriseName` | string | Enterprise accounts              |
| `referralCode`   | string |                                  |

```dart
Future<UserModel> updateProfile(String userId, Map<String, dynamic> fields) async {
  final data = await ApiClient.put('profile/$userId', body: fields);
  return UserModel.fromJson(data);
}
```

---

### 4.3 Change password

```
POST /data/ev/profile/change-password
```

```json
{ "userId": "uuid", "oldPassword": "old", "newPassword": "new123" }
```

**Error codes:** 400 = old password wrong

---


## 5. Stations

### 5.1 Station Details screen

```
GET /data/ev/stations/:stationId
```

Returns the complete `StationDetail` object used by the Station Details screen.

**Key response fields**

| Field               | Type                   | UI usage                                |
|---------------------|------------------------|-----------------------------------------|
| `name`              | string                 | "Jakhar's Power Point - Sector 62"      |
| `address`           | string                 | full address line                       |
| `contactNumber`     | string?                | "Contact Number: …"                     |
| `rating`            | double                 | star rating badge                       |
| `reviewCount`       | int                    | "128 Reviews"                           |
| `hours.statusLabel` | string                 | "Open · Closes at 11:00 PM"             |
| `slots.label`       | string                 | "12/20 Slots Available"                 |
| `connectors`        | `ConnectorInfo[]`      | Available Connectors rows               |
| `pricingDetails`    | `PricingDetail[]`      | Pricing Details card (DC/AC/Parking)    |
| `ratingSummary`     | `RatingSummary`        | aggregate + star distribution           |
| `reviews`           | `ReviewModel[]`        | last 20 reviews                         |

```dart
Future<StationDetail> getStationDetail(String stationId) async {
  final data = await ApiClient.get('stations/$stationId');
  return StationDetail.fromJson(data);
}
```

---

### 5.2 Nearby stations

```
GET /data/ev/stations/nearby?lat=26.9124&lng=75.7873&radius=10&limit=20
```

| Query param    | Type   | Notes                              |
|----------------|--------|------------------------------------|
| `lat`          | double | user's latitude                    |
| `lng`          | double | user's longitude                   |
| `userId`       | string | alternative to lat/lng — uses saved location |
| `radius`       | double | km, default unlimited              |
| `limit`        | int    | default 20                         |
| `fastCharging` | bool   | filter fast-charge only            |
| `availableOnly`| bool   | filter currently-available only    |
| `connectorType`| string | filter by connector e.g. CCS2      |

Returns `List<StationDetail>` (card shape without deep connector data).

```dart
Future<List<StationDetail>> getNearbyStations({
  required double lat,
  required double lng,
  double radius = 10,
}) async {
  final data = await ApiClient.get('stations/nearby', query: {
    'lat': lat.toString(),
    'lng': lng.toString(),
    'radius': radius.toString(),
  });
  // response is a list directly
  return [];   // parse data as List and map to StationDetail.fromJson
}
```

---

### 5.3 Station chargers list

```
GET /data/ev/stations/:stationId/chargers
```

Returns `List<Charger>` (raw connector records, status online/active/offline).

---

### 5.4 Search stations

```
GET /data/ev/search?q=Jakhar&city=Jaipur&fastCharging=true&sort=price
```

| Query param     | Notes                              |
|-----------------|------------------------------------|
| `q`             | name substring search              |
| `city`          | exact city filter                  |
| `fastCharging`  | `true` = fast-charge only          |
| `sort`          | `price` \| `power`                 |

Returns `List<StationDetail>` cards.

---


## 6. Slot Booking

### 6.1 Get time slots (Slot Booking screen)

```
GET /data/ev/stations/:stationId/slots?date=2025-05-20&chargerId=charger-uuid
```

| Query param  | Type   | Notes                          |
|--------------|--------|--------------------------------|
| `date`       | string | `YYYY-MM-DD`, defaults to today|
| `chargerId`  | string | optional — filter by charger   |

**Response**

```json
{
  "stationId": "uuid",
  "date": "2025-05-20",
  "slots": [
    { "value": "09:00", "label": "09:00 AM", "status": "available", "available": true },
    { "value": "10:00", "label": "10:00 AM", "status": "reserved",  "available": false },
    { "value": "11:00", "label": "11:00 AM", "status": "available", "available": true }
  ]
}
```

**Status values:** `available` | `reserved` | `selected` (client-side only)

```dart
Future<List<Map<String, dynamic>>> getTimeSlots(
    String stationId, String date, {String? chargerId}) async {
  final q = {'date': date};
  if (chargerId != null) q['chargerId'] = chargerId;
  final data = await ApiClient.get('stations/$stationId/slots', query: q);
  return List<Map<String, dynamic>>.from(data['slots'] as List);
}
```

---

### 6.2 Quote booking (Booking Summary pricing preview)

```
POST /data/ev/bookings/quote
```

Call this when the user lands on the Booking Summary screen to show the pricing breakdown **before** confirming.

**Request body**

| Field                  | Type   | Required | Notes                        |
|------------------------|--------|----------|------------------------------|
| `stationId`            | string | ✅       |                              |
| `chargerId`            | string |          |                              |
| `connectorType`        | string |          | e.g. `CCS2`                  |
| `ratePerKwh`           | double |          | override tariff              |
| `units`                | double |          | estimated kWh                |
| `power`                | double |          | kW of selected connector     |
| `estimatedStayMinutes` | int    |          | `30` \| `60` \| `90` \| `120`|
| `offerCode`            | string |          | promo code                   |

**Response**

```json
{
  "currency": "INR",
  "ratePerKwh": 18,
  "units": 18,
  "energyCharge": 324.00,
  "energyChargeLabel": "₹324.00",
  "sessionCharge": 20.00,
  "sessionChargeLabel": "₹20.00",
  "convenienceFee": 15.00,
  "convenienceFeeLabel": "₹15.00",
  "gstPercent": 18,
  "gstAmount": 64.62,
  "gstLabel": "₹64.62",
  "total": 423.62,
  "totalLabel": "₹423.62",
  "discount": 0,
  "offer": null,
  "payable": 423.62,
  "payableLabel": "₹423.62"
}
```

```dart
Future<BookingPricing> quoteBooking({
  required String stationId,
  String? chargerId,
  double? power,
  int estimatedStayMinutes = 60,
  String? offerCode,
}) async {
  final data = await ApiClient.post('bookings/quote', body: {
    'stationId': stationId,
    if (chargerId != null) 'chargerId': chargerId,
    if (power != null) 'power': power,
    'estimatedStayMinutes': estimatedStayMinutes,
    if (offerCode != null) 'offerCode': offerCode,
  });
  return BookingPricing.fromJson(data);
}
```

---

### 6.3 Confirm booking

```
POST /data/ev/bookings
```

**Request body**

| Field                  | Type   | Required | Notes                                 |
|------------------------|--------|----------|---------------------------------------|
| `userId`               | string | ✅       |                                       |
| `stationId`            | string | ✅       |                                       |
| `chargerId`            | string | ✅       |                                       |
| `vehicleId`            | string |          | selected vehicle from "Select Vehicle"|
| `startTime`            | string | ✅       | ISO datetime e.g. `2025-05-20T10:00:00` |
| `endTime`              | string |          | if omitted, derived from stay duration|
| `connectorType`        | string |          | e.g. `CCS2`                           |
| `estimatedStayMinutes` | int    |          | `30`\|`60`\|`90`\|`120`               |
| `power`                | double |          | connector kW                          |
| `offerCode`            | string |          |                                       |
| `amount`               | double |          | override estimated total              |

**Response**

```json
{
  "message": "Booking confirmed",
  "booking": {
    "id": "uuid",
    "bookingCode": "EV-2025-X1",
    "status": "confirmed",
    "reservedUntil": "2025-05-20T10:10:00.000Z",
    ...
  }
}
```

A 10-minute slot hold is created (`reservedUntil`). Show the countdown timer on the Booking Summary screen.

**Error codes:** 400 = charger not available

```dart
Future<BookingModel> confirmBooking({
  required String userId,
  required String stationId,
  required String chargerId,
  required String startTime,
  String? vehicleId,
  String? connectorType,
  int estimatedStayMinutes = 60,
  double? power,
  String? offerCode,
}) async {
  final data = await ApiClient.post('bookings', body: {
    'userId': userId, 'stationId': stationId, 'chargerId': chargerId,
    'startTime': startTime,
    if (vehicleId != null) 'vehicleId': vehicleId,
    if (connectorType != null) 'connectorType': connectorType,
    'estimatedStayMinutes': estimatedStayMinutes,
    if (power != null) 'power': power,
    if (offerCode != null) 'offerCode': offerCode,
  });
  return BookingModel.fromJson(data['booking'] as Map<String, dynamic>);
}
```

---


## 7. Booking Summary & Payment

### 7.1 Get booking summary

```
GET /data/ev/bookings/:bookingId/summary
```

Full Booking Summary screen payload — station block, slot/charging-gun details, pricing lines, and the slot-hold countdown.

**Response (key fields)**

```json
{
  "id": "uuid",
  "bookingCode": "EV-2025-X1",
  "status": "confirmed",
  "paymentStatus": "pending",
  "hold": {
    "reservedUntil": "2025-05-20T10:10:00.000Z",
    "secondsLeft": 585,
    "expired": false,
    "label": "09:45 mins"
  },
  "station": { "id": "...", "name": "Jakhar's Power Point", "address": "...", "image": "..." },
  "bookingDetails": {
    "dateLabel": "20 May 2025, Tuesday",
    "timeSlotLabel": "10:00 AM - 12:00 PM",
    "bookingCode": "EV-2025-X1",
    "chargingGun": "AI (CCS2 - DC Fast)",
    "chargingType": "DC Fast Charging",
    "estimatedDurationLabel": "~1h:00min"
  },
  "pricingSummary": {
    "rateLabel": "₹18.00/kWh",
    "lines": [
      { "label": "Energy Charges (18.00/kWh)", "amount": 324.0, "amountLabel": "₹324.00" },
      { "label": "Session Charges",            "amount":  20.0, "amountLabel": "₹20.00"  },
      { "label": "Convenience Fee",            "amount":  15.0, "amountLabel": "₹15.00"  },
      { "label": "GST (18%)",                  "amount":  64.62,"amountLabel": "₹64.62"  }
    ],
    "total": 423.62,
    "totalLabel": "₹423.62"
  },
  "vehicle": { "id": "...", "name": "Tesla Model 3", "vehicleNumber": "JK-09-EV-6421" }
}
```

> **Slot hold timer:** poll `hold.secondsLeft` every second on the client. When `hold.expired = true` (or secondsLeft ≤ 0), show "Slot expired — please rebook."

```dart
Future<BookingModel> getBookingSummary(String bookingId) async {
  final data = await ApiClient.get('bookings/$bookingId/summary');
  return BookingModel.fromJson(data);
}
```

---

### 7.2 Get payment methods (Select Payment Method screen)

```
GET /data/ev/wallet/:userId/payment-methods
```

**Response**

```json
{
  "recommended": {
    "type": "wallet", "label": "EV Wallet",
    "balance": 10000.0, "balanceLabel": "₹10,000.00",
    "description": "Available ₹10,000.00"
  },
  "upi": { "type": "upi", "label": "UPI", "description": "Pay using any UPI app" },
  "savedCards": [
    {
      "id": "card-uuid", "type": "card", "brand": "Visa",
      "last4": "4242", "bankName": "HDFC Bank Credit Card",
      "maskedNumber": "Visa •••• 4242", "label": "HDFC Bank Credit Card",
      "isDefault": true
    },
    {
      "id": "card-uuid2", "type": "card", "brand": "Mastercard",
      "last4": "4242", "bankName": "ICICI Bank Credit Card",
      "maskedNumber": "Mastercard •••• 4242", "isDefault": false
    }
  ],
  "moreOptions": [
    { "type": "netbanking", "label": "Net Banking",     "description": "Pay using your bank account" },
    { "type": "other_upi",  "label": "Other UPI Apps",  "description": "PhonePe, Paytm & more"       }
  ]
}
```

---

### 7.3 Pay for booking ("Pay ₹X" button)

```
POST /data/ev/bookings/:bookingId/pay
```

**Request body**

| Field             | Type   | Required | Notes                                       |
|-------------------|--------|----------|---------------------------------------------|
| `method`          | string | ✅       | `wallet` \| `card` \| `upi` \| `netbanking` \| `other_upi` |
| `paymentMethodId` | string |          | saved card UUID when `method = card`        |
| `upiId`           | string |          | UPI handle when `method = upi`              |

**Response**

```json
{
  "message": "Payment successful",
  "paymentStatus": "completed",
  "paidFrom": "wallet",
  "amount": 423.62,
  "amountLabel": "₹423.62",
  "booking": { ... },
  "invoice": { "id": "...", "invoiceNumber": "INV-2025-123456", ... }
}
```

**Error codes**

| Code | Meaning                           |
|------|-----------------------------------|
| 400  | Insufficient wallet balance       |
| 404  | Booking or saved card not found   |

```dart
Future<Map<String, dynamic>> payBooking(
    String bookingId, String method, {String? paymentMethodId}) async {
  return await ApiClient.post('bookings/$bookingId/pay', body: {
    'method': method,
    if (paymentMethodId != null) 'paymentMethodId': paymentMethodId,
  });
}
```

After a successful pay response, navigate to **Payment Success screen** and call `charging/:bookingId/start` to begin the session.

---


## 8. Live Charging

### 8.1 Start charging

```
POST /data/ev/charging/:bookingId/start
```

No request body needed. Call immediately after payment succeeds.

**Pre-conditions checked by server**
- Booking must exist
- `paymentStatus` must be `completed` → 400 if not paid
- `status` must not be `completed` or `cancelled` → 400 if already done

**Response**

```json
{
  "message": "Charging started",
  "booking": { "id": "...", "status": "active", "isLive": true, "chargePercent": 25, ... }
}
```

```dart
Future<BookingModel> startCharging(String bookingId) async {
  final data = await ApiClient.post('charging/$bookingId/start');
  return BookingModel.fromJson(data['booking'] as Map<String, dynamic>);
}
```

---

### 8.2 Live charging status (poll this screen)

```
GET /data/ev/charging/:bookingId/live
```

Poll every **3–5 seconds** on the Live Charging screen to update the gauge.

**Response**

```json
{
  "id": "uuid",
  "status": "active",
  "stationName": "Jakhar's Power Point",
  "connectorType": "CCS2",
  "live": {
    "isLive": true,
    "isPaused": false,
    "chargePercent": 74,
    "power": 120,
    "powerLabel": "120 kW",
    "energyDelivered": 18.64,
    "progressLabel": "74%"
  }
}
```

```dart
// Polling with Timer.periodic
late Timer _pollTimer;

void startPolling(String bookingId) {
  _pollTimer = Timer.periodic(const Duration(seconds: 4), (_) async {
    try {
      final data = await ApiClient.get('charging/$bookingId/live');
      final live = data['live'] as Map<String, dynamic>;
      setState(() {
        chargePercent = (live['chargePercent'] as num).toInt();
        energyDelivered = (live['energyDelivered'] as num).toDouble();
        powerKw = (live['power'] as num).toDouble();
      });
    } on ApiException catch (_) { /* ignore polling errors silently */ }
  });
}

@override
void dispose() {
  _pollTimer.cancel();
  super.dispose();
}
```

---

### 8.3 Pause charging

```
POST /data/ev/charging/:bookingId/pause
```

**Response:** `{ "message": "Charging paused", "bookingId": "...", "isPaused": true }`

---

### 8.4 Resume charging

```
POST /data/ev/charging/:bookingId/resume
```

**Response:** `{ "message": "Charging resumed", "isPaused": false }`

---

### 8.5 Stop charging ("End Charging" button)

```
POST /data/ev/charging/:bookingId/stop
```

**Optional request body** (pass meter readings if available)

| Field             | Type   | Notes                             |
|-------------------|--------|-----------------------------------|
| `energy`          | double | kWh actually delivered            |
| `finalBattery`    | int    | final battery %                   |
| `durationMinutes` | int    | session duration in minutes       |
| `actualAmount`    | double | override actual charge amount     |

**Response**

```json
{
  "message": "Charging stopped",
  "booking": { "status": "completed", ... },
  "session": { "chargingDetails": { ... }, "paymentDetails": { ... } },
  "refund": {
    "status": "Successful",
    "refundAmount": 50.0,
    "refundAmountLabel": "₹50.00",
    "paymentMethod": "EV Wallet",
    "note": "The refund has been credited to your wallet..."
  }
}
```

If `refund` is non-null and `refund.success = true`, navigate to **Refund Details screen**. Otherwise navigate to **Charging Session Ended screen**.

```dart
Future<Map<String, dynamic>> stopCharging(String bookingId,
    {double? energy, int? finalBattery, int? durationMinutes}) async {
  return await ApiClient.post('charging/$bookingId/stop', body: {
    if (energy != null) 'energy': energy,
    if (finalBattery != null) 'finalBattery': finalBattery,
    if (durationMinutes != null) 'durationMinutes': durationMinutes,
  });
}
```

---


## 9. Session Ended & Refund

### 9.1 Charging Session Ended — get session details

```
GET /data/ev/bookings/item/:bookingId
```

Full session details screen payload.

**Response (key sections)**

```json
{
  "id": "uuid",
  "status": "completed",
  "station": { "name": "Jakhar's Power Point", "address": "..." },
  "chargingDetails": {
    "energyDelivered": 18.64,
    "energyDeliveredLabel": "18.64 kWh",
    "durationMinutes": 66,
    "durationLabel": "~1h:06min",
    "finalBattery": 80
  },
  "paymentDetails": {
    "amountReserved": 450.00,
    "amountReservedLabel": "₹450.00",
    "actualAmount": 400.00,
    "actualAmountLabel": "₹400.00",
    "refundedAmount": 50.00,
    "refundedLabel": "₹50.00",
    "gstPercent": 18,
    "paidFrom": "wallet"
  },
  "vehicle": { "name": "Tesla Model 3 - Logistics Alpha", "vehicleNumber": "JK-09-EV-6421" },
  "actions": {
    "canDownloadInvoice": true,
    "canRate": true,
    "canRebook": true
  }
}
```

---

### 9.2 Refund details screen

```
GET /data/ev/bookings/:bookingId/refund
```

**Response**

```json
{
  "status": "Successful",
  "success": true,
  "refundId": "W1412346789A",
  "refundAmount": 50.00,
  "refundAmountLabel": "₹50.00",
  "originalAmount": 450.00,
  "originalAmountLabel": "₹450.00",
  "totalChargedAmount": 400.00,
  "totalChargedLabel": "₹400.00",
  "refundedAmount": 50.00,
  "refundedLabel": "₹50.00",
  "paymentMethod": "EV Wallet",
  "note": "The refund has been credited to your wallet. It may take a few minutes to reflect."
}
```

```dart
Future<RefundModel> getBookingRefund(String bookingId) async {
  final data = await ApiClient.get('bookings/$bookingId/refund');
  return RefundModel.fromJson(data);
}
```

---

### 9.3 User's full refund history

```
GET /data/ev/refunds/:userId
```

Returns `List<RefundModel>`.

---

### 9.4 Single refund by ID

```
GET /data/ev/refunds/item/:refundId
```

Returns `RefundModel`.

---


## 10. Reviews

### 10.1 All Reviews screen

```
GET /data/ev/ratings/station/:stationId?filter=all
```

| Query param | Values              | Notes                                   |
|-------------|---------------------|-----------------------------------------|
| `filter`    | `all` `new` `recent`| `new` = last 7 days; default = `all`    |

**Response**

```json
{
  "stationId": "uuid",
  "filter": "all",
  "average": 4.8,
  "count": 128,
  "distribution": [
    { "star": 5, "count": 100, "percent": 78 },
    { "star": 4, "count": 20,  "percent": 16 },
    { "star": 3, "count": 5,   "percent": 4  },
    { "star": 2, "count": 2,   "percent": 1  },
    { "star": 1, "count": 1,   "percent": 1  }
  ],
  "reviews": [
    {
      "id": "uuid",
      "userName": "Rajesh Ray",
      "userAvatar": null,
      "rating": 5,
      "comment": "Great charging experience...",
      "likes": 25,
      "dislikes": 3,
      "verified": true,
      "timeAgo": "58 Minutes Ago"
    }
  ]
}
```

```dart
Future<Map<String, dynamic>> getStationReviews(
    String stationId, {String filter = 'all'}) async {
  return await ApiClient.get('ratings/station/$stationId',
      query: {'filter': filter});
}
```

---

### 10.2 Submit review (Review Pop-Up)

```
POST /data/ev/ratings
```

Show this popup after `actions.canRate = true` on the session-ended screen.

**Request body**

| Field       | Type   | Required | Notes              |
|-------------|--------|----------|--------------------|
| `userId`    | string | ✅       |                    |
| `stationId` | string | ✅       |                    |
| `bookingId` | string |          | ties review to session |
| `rating`    | int    | ✅       | 1–5                |
| `comment`   | string |          |                    |

**Response**

```json
{
  "message": "Thanks for rating",
  "rating": { "id": "...", "rating": 4, "comment": "..." },
  "stationRating": 4.8
}
```

```dart
Future<void> submitReview({
  required String userId,
  required String stationId,
  required String bookingId,
  required int rating,
  String? comment,
}) async {
  await ApiClient.post('ratings', body: {
    'userId': userId, 'stationId': stationId,
    'bookingId': bookingId, 'rating': rating,
    if (comment != null) 'comment': comment,
  });
}
```

---

### 10.3 Like / Dislike a review

```
POST /data/ev/ratings/:reviewId/like
POST /data/ev/ratings/:reviewId/dislike
```

Optional body: `{ "userId": "..." }` for de-duplication in future.

**Response:** `{ "id": "...", "likes": 26 }` / `{ "id": "...", "dislikes": 4 }`

```dart
Future<void> voteReview(String reviewId, bool isLike) async {
  final action = isLike ? 'like' : 'dislike';
  await ApiClient.post('ratings/$reviewId/$action');
}
```

---


## 11. Wallet & Top-Up

### 11.1 Get wallet balance + transactions

```
GET /data/ev/wallet/:userId
```

**Response**

```json
{
  "walletBalance": 10000.00,
  "transactions": [
    {
      "id": "uuid", "type": "credit",  "amount": 450.00,
      "description": "Wallet top-up", "createdAt": "..."
    },
    {
      "id": "uuid", "type": "debit", "amount": 423.62,
      "description": "Charging booking payment", "reference": "booking-uuid"
    }
  ]
}
```

`type` values: `credit` | `debit`

---

### 11.2 Add money directly (admin/test)

```
POST /data/ev/wallet/add
```

```json
{ "userId": "uuid", "amount": 500, "description": "Top-up" }
```

---

### 11.3 Initiate wallet top-up (Add Money flow)

```
POST /data/ev/wallet/topup/initiate
```

**Request body**

| Field             | Type   | Required | Notes                              |
|-------------------|--------|----------|------------------------------------|
| `userId`          | string | ✅       |                                    |
| `amount`          | double | ✅       | min 1                              |
| `paymentMethod`   | string | ✅       | `upi` \| `card` \| `netbanking` \| `other_upi` |
| `paymentMethodId` | string |          | required when `paymentMethod=card` |
| `upiId`           | string |          | required for UPI                   |

**Response**

```json
{
  "message": "Processing Payment",
  "status": "processing",
  "topUp": { "id": "topup-uuid", "amount": 500, "status": "processing", "gatewayRef": "pay_xxx" }
}
```

Store `topUp.id` — you will need it for polling and confirmation.

---

### 11.4 Poll top-up status

```
GET /data/ev/wallet/topup/:topUpId
```

Poll while showing the "Processing Payment" screen.

**Response**

```json
{
  "topUp": { "id": "...", "status": "processing" },
  "title": "Processing Payment",
  "message": "Securing your transaction..."
}
```

| `status`     | Screen to show           |
|--------------|--------------------------|
| `processing` | Processing screen (keep polling) |
| `success`    | Top-Up Successful screen |
| `pending`    | Payment Pending screen   |
| `failed`     | Payment Failed screen    |

---

### 11.5 Confirm top-up (gateway callback)

```
POST /data/ev/wallet/topup/:topUpId/confirm
```

Call this when the payment gateway returns a result.

```json
{ "result": "success", "gatewayRef": "pay_xxx" }
```

`result` values: `success` | `pending` | `failed`

On `success`, `walletBalance` is included in the response.

---

### 11.6 Top-up history

```
GET /data/ev/wallet/:userId/topups
```

Returns list of all top-up records for the user.

---


## 12. Payment Methods

### 12.1 List saved cards (Select Payment Method screen)

Already covered via `GET /data/ev/wallet/:userId/payment-methods` (section 7.2).

Direct list endpoint:

```
GET /data/ev/wallet/:userId/cards
```

Returns `{ "cards": [ { "id", "type", "brand", "last4", "maskedNumber", "isDefault", ... } ] }`

---

### 12.2 Add saved card / UPI handle

```
POST /data/ev/wallet/cards
```

**Card request**

```json
{
  "userId": "uuid",
  "type": "card",
  "brand": "Visa",
  "last4": "4242",
  "bankName": "HDFC Bank",
  "cardType": "Credit",
  "holderName": "Rajesh Ray",
  "expiryMonth": 12,
  "expiryYear": 2027,
  "token": "tok_gateway_xxx",
  "isDefault": true
}
```

**UPI request**

```json
{ "userId": "uuid", "type": "upi", "upiId": "rajesh@upi", "isDefault": false }
```

**Error codes:** 400 = `last4` missing for card / `upiId` missing for UPI

---

### 12.3 Delete saved card

```
DELETE /data/ev/wallet/cards/:cardId
```

**Response:** `{ "message": "Payment method removed" }`

---


## 13. Vehicles

### 13.1 Add vehicle

```
POST /data/ev/vehicles
```

**Request body**

| Field             | Type   | Required | Notes                           |
|-------------------|--------|----------|---------------------------------|
| `userId`          | string | ✅       |                                 |
| `ownerName`       | string | ✅       | "Owner Name" field              |
| `vehicleNumber`   | string | ✅       | "JK-09-EV-6421"                 |
| `brand`           | string |          | from `/reference/vehicle-brands`|
| `model`           | string |          | from `/reference/vehicle-models`|
| `vehicleType`     | string |          | from `/reference/vehicle-types` |
| `chargingType`    | string |          | from `/reference/charging-types`|
| `batteryCapacity` | string |          | from `/reference/battery-capacities` |
| `range`           | double |          | km range                        |
| `image`           | string |          | uploaded image URL              |

**Response:** `{ "message": "Vehicle Saved Successfully", "vehicle": {...} }`

---

### 13.2 List user's vehicles

```
GET /data/ev/vehicles/:userId
```

Returns `List<VehicleModel>` newest first.

---

### 13.3 Get single vehicle

```
GET /data/ev/vehicles/item/:vehicleId
```

---

### 13.4 Update vehicle

```
PUT /data/ev/vehicles/:vehicleId
```

Send only fields that changed.

---

### 13.5 Delete vehicle

```
DELETE /data/ev/vehicles/:vehicleId
```

**Response:** `{ "message": "Vehicle deleted successfully" }`

---


## 14. Favourites

### 14.1 Get favourite stations

```
GET /data/ev/favourites/:userId
```

Returns a list of station cards with `isFavourite: true` and `favouriteId` for deletion.

---

### 14.2 Add to favourites

```
POST /data/ev/favourites
```

```json
{ "userId": "uuid", "stationId": "station-uuid" }
```

Idempotent — returns existing record if already favourited.

---

### 14.3 Remove from favourites

```
DELETE /data/ev/favourites/:favouriteId
```

Use the `favouriteId` returned from the list — not the `stationId`.

---

## 15. Offers

### 15.1 All active offers

```
GET /data/ev/offers
```

Returns list of active offer objects.

---

### 15.2 Apply promo code

```
POST /data/ev/offers/apply
```

```json
{ "code": "FIRST50" }
```

**Response**

```json
{
  "valid": true,
  "offer": {
    "id": "uuid", "title": "50% off first charge",
    "discountType": "percentage", "value": 50
  }
}
```

**Error codes:** 400 = invalid/expired code or usage limit reached

`discountType` values: `percentage` | `flat`

---


## 16. Support / Tickets

### 16.1 Create support ticket ("Raise a Ticket")

```
POST /data/ev/support
```

**Request body**

| Field           | Type   | Required | Notes                          |
|-----------------|--------|----------|--------------------------------|
| `userId`        | string | ✅       |                                |
| `category`      | string | ✅       | from `/reference/ticket-categories` |
| `subCategory`   | string | ✅       | from `/reference/ticket-subcategories?category=...` |
| `stationId`     | string | ✅       | "Location/Station" dropdown    |
| `description`   | string | ✅       |                                |
| `chargerId`     | string |          | optional "Charger" dropdown    |
| `transactionId` | string |          | optional booking/tx reference  |
| `attachment`    | string |          | uploaded file URL              |
| `contactEmail`  | string |          | preferred contact method       |
| `contactPhone`  | string |          |                                |

**Error codes:** 400 = station not found / charger not at that station

---

### 16.2 Get user tickets

```
GET /data/ev/support/:userId
```

Returns list newest-first. Each ticket has `status`: `open` | `in_progress` | `resolved`.

---

### 16.3 Get single ticket

```
GET /data/ev/support/item/:ticketId
```

---

### 16.4 Reply to ticket

```
POST /data/ev/support/:ticketId/reply
```

```json
{ "message": "I have attached the screenshot.", "sender": "user" }
```

---

## 17. Invoices

### 17.1 Get / generate booking invoice

```
GET /data/ev/invoices/booking/:bookingId
```

Auto-generates and persists the invoice on first call. Returns the same invoice on repeat calls (idempotent).

**Response (key fields)**

```json
{
  "id": "uuid",
  "invoiceNumber": "INV-2025-847632",
  "bookingId": "...",
  "businessName": "Jakhar's Power Point",
  "clientName": "Rajesh Ray",
  "items": [
    { "description": "Energy Charges (₹18/kWh)", "qty": 18.64, "unitPrice": 18, "amount": 335.52 },
    { "description": "Session Charges",          "qty": 1,     "unitPrice": 20, "amount": 20    },
    { "description": "Convenience Fee",          "qty": 1,     "unitPrice": 15, "amount": 15    }
  ],
  "subTotal": 370.52,
  "gstAmount": 66.69,
  "gstPercent": 18,
  "totalAmount": 437.21,
  "currency": "INR",
  "status": "paid",
  "issuedAt": "2025-05-20T12:05:00.000Z"
}
```

---

### 17.2 User's invoice list

```
GET /data/ev/invoices/:userId
```

Returns all invoices newest-first.

---


## 18. Route Planner

```
POST /data/ev/route/plan
```

**Request body**

| Field                  | Type   | Notes                                          |
|------------------------|--------|------------------------------------------------|
| `origin`               | string | city name e.g. `"Noida Sector 62"`             |
| `originLat`            | double | alternative to `origin`                        |
| `originLng`            | double |                                                |
| `destination`          | string | city name e.g. `"Agra, Uttar Pradesh"`         |
| `destinationLat`       | double | alternative to `destination`                   |
| `destinationLng`       | double |                                                |
| `fastCharging`         | bool   | show only fast-charge stations on route        |
| `availableOnly`        | bool   | show only currently-available stations         |
| `connectorType`        | string | filter by connector                            |
| `corridorKm`           | double | off-route distance (default 12 km)             |
| `rangeKm`              | double | vehicle range (default 250 km)                 |
| `vehicleId`            | string | derive range/consumption from saved vehicle    |
| `maxStops`             | int    | limit number of stops suggested                |

**Response (key fields)**

```json
{
  "origin":      { "city": "Noida", "lat": 28.5355, "lng": 77.3910 },
  "destination": { "city": "Agra",  "lat": 27.1767, "lng": 78.0081 },
  "corridorLabel": "Via Yamuna Expressway",
  "distanceKm": 165,
  "durationLabel": "3h 0 min",
  "stationsOnRoute": [
    {
      "id": "...", "name": "Jakhar's Power Point",
      "distanceFromRouteKm": 0.4, "distanceLabel": "0.4 km from route",
      "isFastCharging": true, "availableChargers": 5
    }
  ],
  "stops": [
    { "stationId": "...", "stopNumber": 1, "reason": "Recommended charging stop" }
  ]
}
```

---

## 19. Home / Dashboard

```
GET /data/ev/home/:userId
```

Single call that powers the entire Home screen.

**Response**

```json
{
  "user": { "name": "Rajesh", "walletBalance": 9576.38, "city": "Jaipur", "avatar": null },
  "liveBooking":     null,
  "upcomingBooking": { "id": "...", "stationName": "...", "startTime": "...", ... },
  "promo": { "code": "FIRST50", "title": "50% off", "discountType": "percentage", "value": 50 },
  "offers": [ ... ],
  "nearbyStations": [ ... ]
}
```

- Show the **"View Live Charging"** widget when `liveBooking` is non-null.
- Show the **upcoming booking card** when `upcomingBooking` is non-null.
- Show promo banner from `promo`.

---


## 20. Reference / Dropdowns

All are `GET` — no authentication required. Use at app startup or when screen loads.

| Endpoint                                            | Returns                       | Used on screen            |
|-----------------------------------------------------|-------------------------------|---------------------------|
| `GET /data/ev/reference/states`                     | `{ "states": ["Rajasthan", ...] }` | Onboarding / Profile |
| `GET /data/ev/reference/cities?state=Rajasthan`     | `{ "cities": ["Jaipur", ...] }` | Onboarding / Profile    |
| `GET /data/ev/reference/vehicle-brands`             | `{ "brands": ["Tesla", ...] }` | Add Vehicle              |
| `GET /data/ev/reference/vehicle-models?brand=Tesla` | `{ "models": ["Model 3", ...] }` | Add Vehicle            |
| `GET /data/ev/reference/vehicle-types`              | `{ "vehicleTypes": [...] }`   | Add Vehicle               |
| `GET /data/ev/reference/charging-types`             | `{ "chargingTypes": [...] }`  | Add Vehicle               |
| `GET /data/ev/reference/battery-capacities`         | `{ "batteryCapacities": [...] }` | Add Vehicle            |
| `GET /data/ev/reference/ticket-categories`          | `{ "categories": [...] }`     | Raise a Ticket            |
| `GET /data/ev/reference/ticket-subcategories?category=Payment Issue` | `{ "subCategories": [...] }` | Raise a Ticket |

### Bookings list tabs

```
GET /data/ev/bookings/:userId?tab=upcoming
GET /data/ev/bookings/:userId?tab=current
GET /data/ev/bookings/:userId?tab=history
GET /data/ev/bookings/:userId?tab=cancelled
```

Shortcut endpoints (same as the query param version):

```
GET /data/ev/bookings/:userId/upcoming
GET /data/ev/bookings/:userId/current
GET /data/ev/bookings/:userId/history
GET /data/ev/bookings/:userId/cancelled
```

---


## 21. Screen-by-Screen Flow Guide

```
Screen                        API calls (in order)
────────────────────────────────────────────────────────────────────────────
Splash / App start            GET /home/:userId   (if already logged in)

Login                         POST /auth/login
OTP Login                     POST /auth/send-otp → POST /auth/verify-otp
Register                      POST /auth/register

Home                          GET /home/:userId

Station Details               GET /stations/:id
  └─ Show Reviews tab         GET /ratings/station/:id?filter=all

Slot Booking
  1. Load time slots          GET /stations/:id/slots?date=YYYY-MM-DD
  2. Load connectors          (already in GET /stations/:id → connectors[])
  3. Load user vehicles       GET /vehicles/:userId
  4. Confirm booking          POST /bookings
  5. Navigate to summary      ↓

Booking Summary
  1. Load full summary        GET /bookings/:id/summary
  2. Show pricing breakdown   ← pricingSummary from above
  3. Show countdown timer     ← hold.secondsLeft from above (poll / countdown)
  4. Quote pricing (optional) POST /bookings/quote   (if user changes options)

Select Payment Method
  1. Load methods             GET /wallet/:userId/payment-methods
  2. Pay                      POST /bookings/:id/pay

Payment Success               (parse response from pay API)
  └─ Start charging           POST /charging/:id/start

Live Charging
  1. Start polling            GET /charging/:id/live  (every 4s)
  2. Pause button             POST /charging/:id/pause
  3. Resume button            POST /charging/:id/resume
  4. Stop / End Charging      POST /charging/:id/stop

Charging Session Ended        GET /bookings/item/:id
  ├─ View Invoice             GET /invoices/booking/:id
  ├─ Rate Station (popup)     POST /ratings
  └─ View Refund (if any)     GET /bookings/:id/refund

Refund Details                GET /bookings/:id/refund
  └─ Back to Home             GET /home/:userId

All Reviews                   GET /ratings/station/:id?filter=all|new|recent
  ├─ Like review              POST /ratings/:reviewId/like
  └─ Dislike review           POST /ratings/:reviewId/dislike

Bookings List
  ├─ Upcoming tab             GET /bookings/:userId/upcoming
  ├─ Current tab              GET /bookings/:userId/current
  ├─ History tab              GET /bookings/:userId/history
  ├─ Cancelled tab            GET /bookings/:userId/cancelled
  └─ Favourites tab           GET /favourites/:userId

Cancel Booking                PUT /bookings/:id/cancel
Rebook                        POST /bookings/:id/rebook

Wallet
  ├─ Balance + history        GET /wallet/:userId
  └─ Add Money flow
       1. Select method       GET /wallet/:userId/payment-methods
       2. Initiate            POST /wallet/topup/initiate
       3. Poll status         GET /wallet/topup/:id   (until not "processing")
       4. Confirm result      POST /wallet/topup/:id/confirm

Saved Cards
  ├─ List                     GET /wallet/:userId/cards
  ├─ Add                      POST /wallet/cards
  └─ Delete                   DELETE /wallet/cards/:id

Vehicles
  ├─ List                     GET /vehicles/:userId
  ├─ Add                      POST /vehicles
  ├─ Edit                     PUT /vehicles/:id
  └─ Delete                   DELETE /vehicles/:id

Offers                        GET /offers
Apply promo code              POST /offers/apply

Support / Raise Ticket
  1. Load categories          GET /reference/ticket-categories
  2. Load subcategories       GET /reference/ticket-subcategories?category=...
  3. Submit ticket            POST /support
  4. View my tickets          GET /support/:userId
  5. Reply to ticket          POST /support/:id/reply

Profile
  ├─ View                     GET /profile/:id
  ├─ Edit                     PUT /profile/:id
  └─ Change password          POST /profile/change-password

Route Planner                 POST /route/plan
```

---


## Complete Error Code Reference

| HTTP Code | When it happens                                          | Flutter handling                        |
|-----------|----------------------------------------------------------|-----------------------------------------|
| 400       | Validation error, missing required field, invalid state  | Show `e.message` as a snackbar          |
| 401       | Wrong credentials                                        | Show "Invalid email or password"        |
| 403       | Account suspended                                        | Show "Account suspended" + logout       |
| 404       | Resource not found (booking, user, station)              | Show "Not found" or navigate back       |
| 409       | Duplicate email / card / already paid                    | Show specific conflict message          |
| 500+      | Server error                                             | Show "Something went wrong, try again"  |

All error responses follow this shape:

```json
{ "message": "Human-readable error description" }
```

---

## Pagination note

Currently all list endpoints return the **full list** (no cursor/page params). For large datasets (many bookings, reviews) the `limit` query param is accepted on:
- `GET /stations/nearby?limit=20`
- `GET /ratings/station/:id` (returns max 20 most-recent reviews by default)

---

## Quick complete Flutter service example

```dart
// lib/services/station_service.dart
import '../core/api_client.dart';
import '../models/station_model.dart';
import '../models/review_model.dart';

class StationService {
  Future<StationDetail> getStationDetail(String id) async {
    final data = await ApiClient.get('stations/$id');
    return StationDetail.fromJson(data);
  }

  Future<List<StationDetail>> getNearby(
      double lat, double lng, {double radius = 10}) async {
    final data = await ApiClient.get('stations/nearby', query: {
      'lat': '$lat', 'lng': '$lng', 'radius': '$radius',
    });
    return (data['stations'] as List? ?? [data] as List)
        .cast<Map<String, dynamic>>()
        .map(StationDetail.fromJson)
        .toList();
  }

  Future<Map<String, dynamic>> getSlots(
      String stationId, String date, {String? chargerId}) async {
    final q = {'date': date};
    if (chargerId != null) q['chargerId'] = chargerId;
    return ApiClient.get('stations/$stationId/slots', query: q);
  }

  Future<Map<String, dynamic>> getReviews(
      String stationId, {String filter = 'all'}) async {
    return ApiClient.get('ratings/station/$stationId',
        query: {'filter': filter});
  }

  Future<void> submitReview({
    required String userId, required String stationId,
    required String bookingId, required int rating, String? comment,
  }) async {
    await ApiClient.post('ratings', body: {
      'userId': userId, 'stationId': stationId,
      'bookingId': bookingId, 'rating': rating,
      if (comment != null) 'comment': comment,
    });
  }
}
```

```dart
// lib/services/booking_service.dart
import '../core/api_client.dart';
import '../models/booking_model.dart';
import '../models/refund_model.dart';

class BookingService {
  Future<BookingPricing> quoteBooking(String stationId,
      {String? chargerId, double? power, int stay = 60,
       String? offerCode}) async {
    final data = await ApiClient.post('bookings/quote', body: {
      'stationId': stationId,
      if (chargerId != null) 'chargerId': chargerId,
      if (power != null) 'power': power,
      'estimatedStayMinutes': stay,
      if (offerCode != null) 'offerCode': offerCode,
    });
    return BookingPricing.fromJson(data);
  }

  Future<BookingModel> createBooking(Map<String, dynamic> body) async {
    final data = await ApiClient.post('bookings', body: body);
    return BookingModel.fromJson(data['booking'] as Map<String, dynamic>);
  }

  Future<BookingModel> getBookingSummary(String id) async {
    return BookingModel.fromJson(await ApiClient.get('bookings/$id/summary'));
  }

  Future<Map<String, dynamic>> payBooking(
      String id, String method, {String? cardId}) async {
    return ApiClient.post('bookings/$id/pay', body: {
      'method': method,
      if (cardId != null) 'paymentMethodId': cardId,
    });
  }

  Future<BookingModel> startCharging(String id) async {
    final d = await ApiClient.post('charging/$id/start');
    return BookingModel.fromJson(d['booking'] as Map<String, dynamic>);
  }

  Future<Map<String, dynamic>> getLiveStatus(String id) =>
      ApiClient.get('charging/$id/live');

  Future<Map<String, dynamic>> stopCharging(String id,
      {double? energy, int? finalBattery}) async {
    return ApiClient.post('charging/$id/stop', body: {
      if (energy != null) 'energy': energy,
      if (finalBattery != null) 'finalBattery': finalBattery,
    });
  }

  Future<BookingModel> getSessionDetail(String id) async {
    return BookingModel.fromJson(await ApiClient.get('bookings/item/$id'));
  }

  Future<RefundModel> getRefund(String bookingId) async {
    return RefundModel.fromJson(
        await ApiClient.get('bookings/$bookingId/refund'));
  }

  Future<List<BookingModel>> getBookings(String userId,
      {String tab = 'all'}) async {
    final data = await ApiClient.get('bookings/$userId',
        query: {'tab': tab});
    return (data as List? ?? [data['bookings'] as List? ?? []])
        .cast<Map<String, dynamic>>()
        .map(BookingModel.fromJson)
        .toList();
  }
}
```

---

*Generated for CitrineOS EV App — Base URL: `http://<server>:8080/data/ev`*
