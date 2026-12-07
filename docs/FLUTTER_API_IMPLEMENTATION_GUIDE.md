# EV App — Flutter API Implementation Guide

> **Base URL:** `http://<server-host>:<port>/data/ev`
>
> All endpoints below are prefixed with `/data/ev/`.
> Content-Type: `application/json`

---

## Table of Contents

1. [Authentication & Onboarding](#1-authentication--onboarding)
2. [User Profile](#2-user-profile)
3. [Vehicle Management](#3-vehicle-management)
4. [Nearby Stations](#4-nearby-stations)
5. [Reference Data (Dropdowns)](#5-reference-data-dropdowns)
6. [Error Handling](#6-error-handling)
7. [Flutter Service Layer (Dart Code)](#7-flutter-service-layer)
8. [Screen → API Mapping](#8-screen--api-mapping)

---

## 1. Authentication & Onboarding

### 1.1 Register (Enter Basic Details Screen)

**`POST /data/ev/auth/register`**

This is the primary onboarding endpoint matching the "Enter Basic Details" screen.
Supports both **Individual** and **Enterprise** account types.

#### Request Body — Individual

```json
{
  "accountType": "Individual",
  "fullName": "Rajesh Ray",
  "countryCode": "+91",
  "phone": "7424874334",
  "state": "Rajasthan",
  "city": "Jaipur",
  "latitude": 26.9124,
  "longitude": 75.7873,
  "email": "rajesh@gmail.com",
  "password": "SecurePass123"
}
```

#### Request Body — Enterprise

```json
{
  "accountType": "Enterprise",
  "enterpriseName": "Jigrotech Solution Pvt. Ltd",
  "referralCode": "FGDF2HDZ12434",
  "email": "admin@jigrotech.com",
  "password": "SecurePass123"
}
```

#### Success Response (201)

```json
{
  "message": "Basic details saved",
  "user": {
    "id": "a1b2c3d4-...",
    "accountType": "Individual",
    "name": "Rajesh Ray",
    "mobile": "7424874334",
    "countryCode": "+91",
    "state": "Rajasthan",
    "city": "Jaipur",
    "role": "EV_USER",
    "status": "Active",
    "walletBalance": 0,
    "vehicles": 0
  }
}
```

#### Error Responses

| Code | Message | When |
|------|---------|------|
| 400 | Full name and phone number are required for an Individual account | Missing fullName/phone |
| 400 | Enterprise name is required for an Enterprise account | Missing enterpriseName |
| 409 | An account with this email already exists | Duplicate email |


### 1.2 Send OTP

**`POST /data/ev/auth/send-otp`**

```json
{ "mobile": "7424874334" }
```

**Response:**
```json
{ "message": "OTP sent successfully", "otp": "123456" }
```
> Note: In production, OTP is sent via SMS and NOT returned in the response.

---

### 1.3 Verify OTP

**`POST /data/ev/auth/verify-otp`**

```json
{ "mobile": "7424874334", "otp": "123456" }
```

**Success Response:**
```json
{ "message": "OTP verified", "user": { "id": "...", "name": "...", ... } }
```

**Error:** `400` — Invalid or expired OTP

---

### 1.4 Login (Email + Password)

**`POST /data/ev/auth/login`**

```json
{ "email": "rajesh@gmail.com", "password": "SecurePass123" }
```

**Success Response:**
```json
{ "message": "Login successful", "user": { "id": "...", ... } }
```

**Errors:** `401` — Invalid email or password

---

## 2. User Profile

### 2.1 Get Profile

**`GET /data/ev/profile/:userId`**

**Response:** Full user object with all fields.

---

### 2.2 Update Profile

**`PUT /data/ev/profile/:userId`**

Accepts any subset of fields. Only provided fields are updated.

```json
{
  "fullName": "Rajesh Kumar Ray",
  "phone": "9876543210",
  "countryCode": "+91",
  "city": "Mumbai",
  "state": "Maharashtra",
  "latitude": 19.076,
  "longitude": 72.8777,
  "email": "new@email.com",
  "avatar": "https://cdn.example.com/avatar.jpg",
  "address": "123 Main Street, Mumbai"
}
```

**Error:** `409` — This email is already in use by another account

---

### 2.3 Change Password

**`POST /data/ev/profile/change-password`**

```json
{
  "userId": "a1b2c3d4-...",
  "oldPassword": "OldPass123",
  "newPassword": "NewPass456"
}
```

**Error:** `400` — Invalid current password

---

## 3. Vehicle Management

### 3.1 Save Vehicle (Enter Vehicle Information Screen)

**`POST /data/ev/vehicles`**

```json
{
  "userId": "a1b2c3d4-...",
  "ownerName": "Rajesh Ray",
  "vehicleNumber": "RJ14CJ4356",
  "brand": "Tesla",
  "vehicleType": "EV",
  "model": "Model X",
  "chargingType": "Connector",
  "batteryCapacity": "30,000 kWh",
  "range": 60,
  "image": "https://cdn.example.com/car.jpg",
  "description": "The pinnacle of Electric Performance"
}
```

**Required fields:** `userId`, `ownerName`, `vehicleNumber`

**Success Response:**
```json
{
  "message": "Vehicle Saved Successfully",
  "vehicle": {
    "id": "v-uuid-...",
    "userId": "a1b2c3d4-...",
    "ownerName": "Rajesh Ray",
    "vehicleNumber": "RJ14CJ4356",
    "brand": "Tesla",
    "vehicleType": "EV",
    "model": "Model X",
    "chargingType": "Connector",
    "batteryCapacity": "30,000 kWh",
    "range": 60,
    "image": "https://cdn.example.com/car.jpg",
    "status": "Active",
    "createdAt": "2026-06-18T..."
  }
}
```

**Errors:** `404` — User not found

---

### 3.2 List User Vehicles

**`GET /data/ev/vehicles/:userId`**

Returns all vehicles for the user, sorted newest-first.

**Response:** `Vehicle[]`

---

### 3.3 Get Vehicle Detail (Success Screen)

**`GET /data/ev/vehicles/item/:vehicleId`**

**Response:** Single `Vehicle` object (used for the "Vehicle Saved Successfully!" screen).

**Error:** `404` — Vehicle not found

---

### 3.4 Update Vehicle

**`PUT /data/ev/vehicles/:vehicleId`**

Accepts any subset of vehicle fields to update.

```json
{
  "brand": "Tata",
  "model": "Nexon EV",
  "status": "Inactive"
}
```

**Error:** `404` — Vehicle not found

---

### 3.5 Delete Vehicle

**`DELETE /data/ev/vehicles/:vehicleId`**

**Response:**
```json
{ "message": "Vehicle deleted successfully" }
```

**Error:** `404` — Vehicle not found

---

## 4. Nearby Stations

### 4.1 Get Nearby Stations (Map / Station List)

**`GET /data/ev/stations/nearby`**

Returns approved charging stations sorted by distance from the given coordinates.

#### Query Parameters

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `lat` | number | Yes* | Latitude of user location |
| `lng` | number | Yes* | Longitude of user location |
| `userId` | string | No | Fallback: uses saved location from user profile |
| `radius` | number | No | Max distance in km (omit = no limit) |
| `limit` | number | No | Max number of results |
| `fastCharging` | string | No | `"true"` to filter only fast-charging stations |
| `availableOnly` | string | No | `"true"` to filter only stations with available chargers |
| `connectorType` | string | No | Filter by connector type (e.g., `"CCS2"`, `"CHAdeMO"`) |

> *Either `lat`+`lng` OR `userId` (with saved location) is required.

#### Example Request

```
GET /data/ev/stations/nearby?lat=26.9124&lng=75.7873&radius=10&limit=20&fastCharging=true
```

#### Success Response

```json
{
  "origin": { "lat": 26.9124, "lng": 75.7873 },
  "count": 3,
  "filters": {
    "fastCharging": true,
    "availableOnly": false,
    "connectorType": null
  },
  "stations": [
    {
      "id": "st-001",
      "name": "GreenCharge Hub Jaipur",
      "address": "MI Road, Jaipur",
      "city": "Jaipur",
      "state": "Rajasthan",
      "lat": 26.92,
      "lng": 75.80,
      "status": "approved",
      "totalChargers": 4,
      "distanceKm": 1.24,
      "availableChargers": 2,
      "chargers": [
        {
          "id": "ch-001",
          "stationId": "st-001",
          "connectorType": "CCS2",
          "power": 60,
          "status": "online"
        }
      ]
    }
  ]
}
```

#### Error Responses

| Code | Message | When |
|------|---------|------|
| 400 | lat and lng are required (or pass a userId...) | Missing coordinates |
| 400 | lat must be between -90 and 90 and lng between -180 and 180 | Invalid range |

---

## 5. Reference Data (Dropdowns)

These endpoints provide static data for the dropdown pickers on the onboarding
and vehicle registration screens.

| Endpoint | Method | Query Params | Response Key |
|----------|--------|--------------|--------------|
| `/data/ev/reference/states` | GET | — | `states: string[]` |
| `/data/ev/reference/cities` | GET | `?state=Rajasthan` | `cities: string[]` |
| `/data/ev/reference/vehicle-brands` | GET | — | `brands: string[]` |
| `/data/ev/reference/vehicle-models` | GET | `?brand=Tesla` | `models: string[]` |
| `/data/ev/reference/vehicle-types` | GET | — | `vehicleTypes: string[]` |
| `/data/ev/reference/charging-types` | GET | — | `chargingTypes: string[]` |
| `/data/ev/reference/battery-capacities` | GET | — | `batteryCapacities: string[]` |

### Example: Get Cities for State

```
GET /data/ev/reference/cities?state=Rajasthan
```

```json
{
  "state": "Rajasthan",
  "cities": ["Jaipur", "Jodhpur", "Udaipur", "Kota", "Ajmer", "Bikaner"]
}
```

### Example: Get Models for Brand

```
GET /data/ev/reference/vehicle-models?brand=Tesla
```

```json
{
  "brand": "Tesla",
  "models": ["Model S", "Model 3", "Model X", "Model Y"]
}
```

---

## 6. Error Handling

All error responses follow a consistent shape:

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Human-readable error description"
}
```

### Common Error Codes

| Code | Meaning | Action |
|------|---------|--------|
| 400 | Validation error / Bad input | Show message to user, highlight field |
| 401 | Unauthorized / Invalid credentials | Redirect to login |
| 404 | Resource not found | Show "not found" state |
| 409 | Conflict (duplicate) | Show inline error (e.g. "email exists") |
| 500 | Server error | Show generic error + retry button |

### Flutter Error Handling Pattern

```dart
try {
  final response = await dio.post('/data/ev/auth/register', data: body);
  return RegisterResponse.fromJson(response.data);
} on DioException catch (e) {
  final statusCode = e.response?.statusCode;
  final message = e.response?.data['message'] ?? 'Something went wrong';
  
  switch (statusCode) {
    case 400:
      throw ValidationException(message);
    case 409:
      throw ConflictException(message);
    case 404:
      throw NotFoundException(message);
    default:
      throw ServerException(message);
  }
}
```

---

## 7. Flutter Service Layer

### 7.1 API Client Setup (Dio)

```dart
// lib/core/network/api_client.dart
import 'package:dio/dio.dart';

class ApiClient {
  static const String baseUrl = 'http://YOUR_SERVER:8080/data/ev';

  late final Dio _dio;

  ApiClient() {
    _dio = Dio(BaseOptions(
      baseUrl: baseUrl,
      connectTimeout: const Duration(seconds: 15),
      receiveTimeout: const Duration(seconds: 15),
      headers: {'Content-Type': 'application/json'},
    ));

    _dio.interceptors.add(LogInterceptor(responseBody: true));
  }

  Dio get dio => _dio;
}
```

---

### 7.2 Auth Service

```dart
// lib/services/auth_service.dart
import 'package:dio/dio.dart';

class AuthService {
  final Dio _dio;
  AuthService(this._dio);

  /// Register Individual user (Enter Basic Details screen)
  Future<Map<String, dynamic>> registerIndividual({
    required String fullName,
    required String phone,
    String countryCode = '+91',
    String? state,
    String? city,
    double? latitude,
    double? longitude,
    String? email,
    String? password,
  }) async {
    final response = await _dio.post('/auth/register', data: {
      'accountType': 'Individual',
      'fullName': fullName,
      'phone': phone,
      'countryCode': countryCode,
      if (state != null) 'state': state,
      if (city != null) 'city': city,
      if (latitude != null) 'latitude': latitude,
      if (longitude != null) 'longitude': longitude,
      if (email != null) 'email': email,
      if (password != null) 'password': password,
    });
    return response.data;
  }

  /// Register Enterprise user (Enter Basic Details screen)
  Future<Map<String, dynamic>> registerEnterprise({
    required String enterpriseName,
    String? referralCode,
    String? email,
    String? password,
  }) async {
    final response = await _dio.post('/auth/register', data: {
      'accountType': 'Enterprise',
      'enterpriseName': enterpriseName,
      if (referralCode != null) 'referralCode': referralCode,
      if (email != null) 'email': email,
      if (password != null) 'password': password,
    });
    return response.data;
  }

  /// Send OTP for mobile verification
  Future<void> sendOtp(String mobile) async {
    await _dio.post('/auth/send-otp', data: {'mobile': mobile});
  }

  /// Verify OTP
  Future<Map<String, dynamic>> verifyOtp(String mobile, String otp) async {
    final response = await _dio.post('/auth/verify-otp', data: {
      'mobile': mobile,
      'otp': otp,
    });
    return response.data;
  }

  /// Login with email + password
  Future<Map<String, dynamic>> login(String email, String password) async {
    final response = await _dio.post('/auth/login', data: {
      'email': email,
      'password': password,
    });
    return response.data;
  }
}
```

---

### 7.3 Vehicle Service

```dart
// lib/services/vehicle_service.dart
import 'package:dio/dio.dart';

class VehicleService {
  final Dio _dio;
  VehicleService(this._dio);

  /// Save a new vehicle (Enter Vehicle Information screen)
  Future<Map<String, dynamic>> saveVehicle({
    required String userId,
    required String ownerName,
    required String vehicleNumber,
    String? brand,
    String? vehicleType,
    String? model,
    String? chargingType,
    String? batteryCapacity,
    double? range,
    String? image,
    String? description,
  }) async {
    final response = await _dio.post('/vehicles', data: {
      'userId': userId,
      'ownerName': ownerName,
      'vehicleNumber': vehicleNumber,
      if (brand != null) 'brand': brand,
      if (vehicleType != null) 'vehicleType': vehicleType,
      if (model != null) 'model': model,
      if (chargingType != null) 'chargingType': chargingType,
      if (batteryCapacity != null) 'batteryCapacity': batteryCapacity,
      if (range != null) 'range': range,
      if (image != null) 'image': image,
      if (description != null) 'description': description,
    });
    return response.data;
  }

  /// Get all vehicles for a user
  Future<List<dynamic>> getUserVehicles(String userId) async {
    final response = await _dio.get('/vehicles/$userId');
    return response.data;
  }

  /// Get single vehicle detail (for success screen)
  Future<Map<String, dynamic>> getVehicleById(String vehicleId) async {
    final response = await _dio.get('/vehicles/item/$vehicleId');
    return response.data;
  }

  /// Update a vehicle
  Future<Map<String, dynamic>> updateVehicle(
    String vehicleId,
    Map<String, dynamic> updates,
  ) async {
    final response = await _dio.put('/vehicles/$vehicleId', data: updates);
    return response.data;
  }

  /// Delete a vehicle
  Future<void> deleteVehicle(String vehicleId) async {
    await _dio.delete('/vehicles/$vehicleId');
  }
}
```

---

### 7.4 Station Service (Nearby Stations)

```dart
// lib/services/station_service.dart
import 'package:dio/dio.dart';

class StationService {
  final Dio _dio;
  StationService(this._dio);

  /// Get nearby stations based on user's current location
  Future<Map<String, dynamic>> getNearbyStations({
    required double lat,
    required double lng,
    double? radiusKm,
    int? limit,
    bool? fastCharging,
    bool? availableOnly,
    String? connectorType,
  }) async {
    final queryParams = <String, dynamic>{
      'lat': lat.toString(),
      'lng': lng.toString(),
      if (radiusKm != null) 'radius': radiusKm.toString(),
      if (limit != null) 'limit': limit.toString(),
      if (fastCharging == true) 'fastCharging': 'true',
      if (availableOnly == true) 'availableOnly': 'true',
      if (connectorType != null) 'connectorType': connectorType,
    };

    final response = await _dio.get(
      '/stations/nearby',
      queryParameters: queryParams,
    );
    return response.data;
  }

  /// Get nearby stations using saved user location (no coordinates needed)
  Future<Map<String, dynamic>> getNearbyStationsByUserId(String userId) async {
    final response = await _dio.get(
      '/stations/nearby',
      queryParameters: {'userId': userId},
    );
    return response.data;
  }
}
```

---

### 7.5 Reference Data Service (Dropdowns)

```dart
// lib/services/reference_service.dart
import 'package:dio/dio.dart';

class ReferenceService {
  final Dio _dio;
  ReferenceService(this._dio);

  Future<List<String>> getStates() async {
    final response = await _dio.get('/reference/states');
    return List<String>.from(response.data['states']);
  }

  Future<List<String>> getCities(String state) async {
    final response = await _dio.get('/reference/cities',
        queryParameters: {'state': state});
    return List<String>.from(response.data['cities']);
  }

  Future<List<String>> getVehicleBrands() async {
    final response = await _dio.get('/reference/vehicle-brands');
    return List<String>.from(response.data['brands']);
  }

  Future<List<String>> getVehicleModels(String brand) async {
    final response = await _dio.get('/reference/vehicle-models',
        queryParameters: {'brand': brand});
    return List<String>.from(response.data['models']);
  }

  Future<List<String>> getVehicleTypes() async {
    final response = await _dio.get('/reference/vehicle-types');
    return List<String>.from(response.data['vehicleTypes']);
  }

  Future<List<String>> getChargingTypes() async {
    final response = await _dio.get('/reference/charging-types');
    return List<String>.from(response.data['chargingTypes']);
  }

  Future<List<String>> getBatteryCapacities() async {
    final response = await _dio.get('/reference/battery-capacities');
    return List<String>.from(response.data['batteryCapacities']);
  }
}
```

---

### 7.6 Models (Dart Classes)

```dart
// lib/models/user.dart
class User {
  final String id;
  final String name;
  final String? email;
  final String? mobile;
  final String? countryCode;
  final String accountType; // 'Individual' | 'Enterprise'
  final String? city;
  final String? state;
  final double? latitude;
  final double? longitude;
  final String? businessName;
  final String? referralCode;
  final String? avatar;
  final String? address;
  final String role;
  final String status;
  final double walletBalance;
  final int vehicles;

  User({
    required this.id, required this.name, this.email, this.mobile,
    this.countryCode, this.accountType = 'Individual', this.city,
    this.state, this.latitude, this.longitude, this.businessName,
    this.referralCode, this.avatar, this.address,
    this.role = 'EV_USER', this.status = 'Active',
    this.walletBalance = 0, this.vehicles = 0,
  });

  factory User.fromJson(Map<String, dynamic> json) => User(
    id: json['id'],
    name: json['name'] ?? '',
    email: json['email'],
    mobile: json['mobile'],
    countryCode: json['countryCode'],
    accountType: json['accountType'] ?? 'Individual',
    city: json['city'],
    state: json['state'],
    latitude: json['latitude']?.toDouble(),
    longitude: json['longitude']?.toDouble(),
    businessName: json['businessName'],
    referralCode: json['referralCode'],
    avatar: json['avatar'],
    address: json['address'],
    role: json['role'] ?? 'EV_USER',
    status: json['status'] ?? 'Active',
    walletBalance: (json['walletBalance'] ?? 0).toDouble(),
    vehicles: json['vehicles'] ?? 0,
  );
}
```

```dart
// lib/models/vehicle.dart
class Vehicle {
  final String id;
  final String userId;
  final String ownerName;
  final String vehicleNumber;
  final String? brand;
  final String? vehicleType;
  final String? model;
  final String? chargingType;
  final String? batteryCapacity;
  final double range;
  final String? image;
  final String? description;
  final String status;

  Vehicle({
    required this.id, required this.userId, required this.ownerName,
    required this.vehicleNumber, this.brand, this.vehicleType,
    this.model, this.chargingType, this.batteryCapacity,
    this.range = 0, this.image, this.description,
    this.status = 'Active',
  });

  factory Vehicle.fromJson(Map<String, dynamic> json) => Vehicle(
    id: json['id'],
    userId: json['userId'],
    ownerName: json['ownerName'] ?? '',
    vehicleNumber: json['vehicleNumber'] ?? '',
    brand: json['brand'],
    vehicleType: json['vehicleType'],
    model: json['model'],
    chargingType: json['chargingType'],
    batteryCapacity: json['batteryCapacity'],
    range: (json['range'] ?? 0).toDouble(),
    image: json['image'],
    description: json['description'],
    status: json['status'] ?? 'Active',
  );
}
```

```dart
// lib/models/station.dart
class NearbyStation {
  final String id;
  final String name;
  final String address;
  final String city;
  final String state;
  final double lat;
  final double lng;
  final double distanceKm;
  final int totalChargers;
  final int availableChargers;
  final List<Charger> chargers;

  NearbyStation({
    required this.id, required this.name, required this.address,
    required this.city, required this.state,
    required this.lat, required this.lng, required this.distanceKm,
    this.totalChargers = 0, this.availableChargers = 0,
    this.chargers = const [],
  });

  factory NearbyStation.fromJson(Map<String, dynamic> json) => NearbyStation(
    id: json['id'],
    name: json['name'] ?? '',
    address: json['address'] ?? '',
    city: json['city'] ?? '',
    state: json['state'] ?? '',
    lat: (json['lat'] ?? 0).toDouble(),
    lng: (json['lng'] ?? 0).toDouble(),
    distanceKm: (json['distanceKm'] ?? 0).toDouble(),
    totalChargers: json['totalChargers'] ?? 0,
    availableChargers: json['availableChargers'] ?? 0,
    chargers: (json['chargers'] as List? ?? [])
        .map((c) => Charger.fromJson(c))
        .toList(),
  );

  String get distanceLabel =>
      distanceKm < 1 ? '${(distanceKm * 1000).round()} m' : '${distanceKm.toStringAsFixed(1)} km';
}

class Charger {
  final String id;
  final String stationId;
  final String? connectorType;
  final int? power;
  final String status;

  Charger({
    required this.id, required this.stationId,
    this.connectorType, this.power, this.status = 'offline',
  });

  factory Charger.fromJson(Map<String, dynamic> json) => Charger(
    id: json['id'],
    stationId: json['stationId'] ?? '',
    connectorType: json['connectorType'],
    power: json['power'],
    status: json['status'] ?? 'offline',
  );

  bool get isAvailable => status == 'online';
}
```

---

## 8. Screen → API Mapping

| Screen | APIs Called | Notes |
|--------|-----------|-------|
| **Enter Basic Details (Individual)** | `POST /auth/register` + `GET /reference/states` + `GET /reference/cities?state=X` | Radio: Individual selected. Fields: fullName, phone, state, city |
| **Enter Basic Details (Enterprise)** | `POST /auth/register` | Radio: Enterprise selected. Fields: enterpriseName, referralCode |
| **Detect Current Location** | Updates `latitude`/`longitude` in register payload | Use `geolocator` package |
| **Enable Location Services** | No API — permission prompt only | Request `Geolocator.requestPermission()` |
| **Enter Vehicle Information** | `GET /reference/vehicle-brands` + `GET /reference/vehicle-models?brand=X` + `GET /reference/vehicle-types` + `GET /reference/charging-types` + `GET /reference/battery-capacities` + `POST /vehicles` | Populate dropdowns, then save |
| **Saving Your Vehicle (loading)** | — | Show loading animation while `POST /vehicles` resolves |
| **Vehicle Saved Successfully!** | `GET /vehicles/item/:id` | Confirm + display the saved vehicle card |
| **Map / Station List** | `GET /stations/nearby?lat=..&lng=..` | After location permission granted |
| **Profile Screen** | `GET /profile/:id` | Display all user info |
| **Edit Profile** | `PUT /profile/:id` | Send only changed fields |

---

## 9. Implementation Flow (Step by Step)

```
┌─────────────────────────────────────────────────────────┐
│ 1. Splash / Welcome Screen                              │
│    └─ Check local storage for userId                    │
│       ├─ Found → GET /profile/:id → Dashboard          │
│       └─ Not found → Onboarding flow                   │
├─────────────────────────────────────────────────────────┤
│ 2. Enter Basic Details                                  │
│    ├─ Load dropdowns: GET /reference/states             │
│    ├─ On state change: GET /reference/cities?state=X    │
│    ├─ "Detect Current Location" → geolocator plugin     │
│    └─ "Continue" → POST /auth/register                  │
│         ├─ Success → save userId locally → Step 3       │
│         └─ 409 → show "email exists" inline error       │
├─────────────────────────────────────────────────────────┤
│ 3. Enable Location Services                             │
│    ├─ "Allow Location" → request permission             │
│    └─ "Ask Later" → skip, proceed to Step 4            │
├─────────────────────────────────────────────────────────┤
│ 4. Enter Vehicle Information                            │
│    ├─ Load dropdowns (brands, types, charging, battery) │
│    ├─ On brand change: GET /reference/vehicle-models    │
│    └─ "Save Vehicle" → POST /vehicles                   │
│         ├─ Show "Saving Your Vehicle" animation         │
│         └─ On success → Step 5                          │
├─────────────────────────────────────────────────────────┤
│ 5. Vehicle Saved Successfully!                          │
│    ├─ Display vehicle card from response                │
│    ├─ "Add Another Vehicle" → back to Step 4           │
│    └─ "Go to Dashboard" → Dashboard                    │
├─────────────────────────────────────────────────────────┤
│ 6. Dashboard / Map                                      │
│    └─ GET /stations/nearby?lat=..&lng=..&radius=10      │
│         Display pins on map + list view                  │
└─────────────────────────────────────────────────────────┘
```

---

## 10. Pubspec Dependencies

```yaml
dependencies:
  dio: ^5.4.0
  geolocator: ^11.0.0
  geocoding: ^3.0.0
  google_maps_flutter: ^2.6.0  # or flutter_map for OSM
  image_picker: ^1.0.0         # for vehicle image upload
  shared_preferences: ^2.2.0   # for local userId storage
  provider: ^6.1.0             # or riverpod for state management
```

---

## 11. Important Notes

1. **Race conditions handled server-side:** Vehicle count uses atomic
   `INCREMENT`/`DECREMENT` SQL operations. No client-side locking needed.

2. **Coordinate validation:** The server rejects lat outside [-90, 90] and
   lng outside [-180, 180]. Validate on the client too to avoid round-trips.

3. **Image upload:** The `image` field in the vehicle endpoint accepts a URL
   string. Upload the image to your CDN/S3 first, then pass the URL.

4. **Detect Current Location flow:**
   - Use `Geolocator.getCurrentPosition()` to get lat/lng.
   - Use `geocoding` package to reverse-geocode into state + city.
   - Pre-fill the state/city dropdowns and store lat/lng in the payload.

5. **Offline handling:** Cache reference data (states, cities, brands) locally
   after first fetch. They change infrequently.

6. **userId persistence:** Store the `user.id` from register/login response
   in `SharedPreferences`. Pass it in subsequent API calls.
