# EV App — Flutter API Implementation Guide

Covers the **EV driver app** screens backed by the `EvAppDataApi` module:
Profile / Setting screen, Edit Profile, Saved Vehicles, Saved Station, Change
Password (OTP), Set M-Pin and Allow Face ID.

> For login / Keycloak / OCPP-admin APIs see `citrineos_flutter_api_guide.md`.
> This document is only about the consumer (EV user) endpoints under `/data/ev/*`.

---

## 1. Conventions

| Item | Value |
|:---|:---|
| Base URL | `http://<SERVER_IP>:8080` |
| EV app path prefix | `/data/ev` |
| Android emulator host | use `http://10.0.2.2:8080` (maps to host `localhost`) |
| iOS simulator host | `http://localhost:8080` |
| Content type | `application/json` |
| Auth | These `/data/ev/*` routes are **open** (no `Authorization` header required by the backend today). Treat `userId` as the identity and keep it in secure storage. Add a bearer token in production once auth is wired. |
| Swagger | `http://<SERVER_IP>:8080/docs` (when `swagger.exposeData` is on) |

### Response shape

- **Success**: the handler returns a JSON object or array directly. Some endpoints wrap
  results as `{ "message": "...", "<entity>": { ... } }`, others return the row/array as-is.
- **Error**: HTTP status is set from the handler (`400/401/403/404/409/500`) and the body is
  a JSON error: `{ "statusCode": 404, "error": "Not Found", "message": "User not found" }`.
  Always branch on the HTTP status and surface `message`.

---

## 2. Project setup

`pubspec.yaml`:

```yaml
dependencies:
  flutter:
    sdk: flutter
  http: ^1.2.0                 # REST client
  flutter_secure_storage: ^9.2.2   # store userId / session
  local_auth: ^2.3.0           # Face ID / fingerprint (Allow Face ID screen)
```

Android `local_auth` needs `FlutterFragmentActivity` and the `USE_BIOMETRIC` permission;
iOS needs `NSFaceIDUsageDescription` in `Info.plist`.

---

## 3. Networking layer

```dart
// lib/api/api_client.dart
import 'dart:convert';
import 'package:http/http.dart' as http;

class ApiException implements Exception {
  final int statusCode;
  final String message;
  ApiException(this.statusCode, this.message);
  @override
  String toString() => 'ApiException($statusCode): $message';
}

class ApiClient {
  ApiClient({required this.baseUrl, this.userToken});

  /// e.g. http://10.0.2.2:8080  (Android emulator) or http://localhost:8080
  final String baseUrl;
  final String? userToken; // reserved for when auth is enabled

  static const _evPrefix = '/data/ev';

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (userToken != null) 'Authorization': 'Bearer $userToken',
      };

  Uri _uri(String path, [Map<String, dynamic>? query]) {
    final qp = query?.map((k, v) => MapEntry(k, '$v'));
    return Uri.parse('$baseUrl$_evPrefix$path')
        .replace(queryParameters: (qp != null && qp.isNotEmpty) ? qp : null);
  }

  Future<dynamic> get(String path, {Map<String, dynamic>? query}) =>
      _send(http.get(_uri(path, query), headers: _headers));

  Future<dynamic> post(String path, {Object? body}) =>
      _send(http.post(_uri(path), headers: _headers, body: jsonEncode(body ?? {})));

  Future<dynamic> put(String path, {Object? body}) =>
      _send(http.put(_uri(path), headers: _headers, body: jsonEncode(body ?? {})));

  Future<dynamic> delete(String path) =>
      _send(http.delete(_uri(path), headers: _headers));

  Future<dynamic> _send(Future<http.Response> req) async {
    final res = await req;
    final isJson = (res.headers['content-type'] ?? '').contains('application/json');
    final body = (res.body.isNotEmpty && isJson) ? jsonDecode(res.body) : res.body;
    if (res.statusCode >= 200 && res.statusCode < 300) return body;
    final msg = (body is Map && body['message'] != null)
        ? body['message'].toString()
        : 'Request failed (${res.statusCode})';
    throw ApiException(res.statusCode, msg);
  }
}
```

### Session helper

```dart
// lib/api/session.dart
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class Session {
  static const _storage = FlutterSecureStorage();
  static Future<void> setUserId(String id) => _storage.write(key: 'userId', value: id);
  static Future<String?> getUserId() => _storage.read(key: 'userId');
  static Future<void> clear() => _storage.deleteAll();
}
```

---

## 4. Endpoint reference

| Screen | Method | Path | Body / Query |
|:---|:---:|:---|:---|
| Setting screen | GET | `/data/ev/settings/{userId}` | – |
| Profile (raw) | GET | `/data/ev/profile/{id}` | – |
| Edit Profile | PUT | `/data/ev/profile/{id}` | `fullName,email,mobile,state,city,address,avatar` |
| Support row | GET | `/data/ev/info/support` | – |
| Term of Services | GET | `/data/ev/info/terms` | – |
| Privacy Policy | GET | `/data/ev/info/privacy` | – |
| Saved Vehicles list | GET | `/data/ev/vehicles/{userId}` | – |
| Add Vehicle | POST | `/data/ev/vehicles` | vehicle fields |
| Vehicle detail | GET | `/data/ev/vehicles/item/{id}` | – |
| Update Vehicle | PUT | `/data/ev/vehicles/{id}` | partial vehicle |
| Set Active Vehicle | PUT | `/data/ev/vehicles/{id}/active` | – |
| Delete Vehicle | DELETE | `/data/ev/vehicles/{id}` | – |
| Vehicle dropdowns | GET | `/data/ev/reference/vehicle-brands` … | see §7.3 |
| Saved Station list | GET | `/data/ev/favourites/{userId}` | `?lat&lng` (optional) |
| Save Station | POST | `/data/ev/favourites` | `userId,stationId` |
| Unsave Station | DELETE | `/data/ev/favourites/{id}` | – |
| Is Saved? | GET | `/data/ev/favourites/{userId}/check/{stationId}` | – |
| Search Station | GET | `/data/ev/search` | `?q&city&sort&fastCharging` |
| Station detail | GET | `/data/ev/stations/{id}` | – |
| Change Pwd — Send OTP | POST | `/data/ev/profile/password/send-otp` | `userId` |
| Change Pwd — Submit | POST | `/data/ev/profile/password/reset` | `userId,otp,newPassword,confirmPassword` |
| Set M-Pin | POST | `/data/ev/security/mpin/set` | `userId,mpin,confirmMpin` |
| Verify M-Pin | POST | `/data/ev/security/mpin/verify` | `userId,mpin` |
| Security status | GET | `/data/ev/security/status/{userId}` | – |
| Allow / Disable Face ID | POST | `/data/ev/security/biometric` | `userId,enabled` |
| Face ID login | POST | `/data/ev/security/biometric/login` | `userId` |

---

## 5. Models

```dart
// lib/models/ev_models.dart

class UserProfile {
  final String id, name;
  final String? email, mobile, countryCode, phoneLabel, avatar, address, city, state, accountType;
  UserProfile.fromJson(Map<String, dynamic> j)
      : id = j['id'],
        name = j['name'] ?? '',
        email = j['email'],
        mobile = j['mobile'],
        countryCode = j['countryCode'],
        phoneLabel = j['phoneLabel'],
        avatar = j['avatar'],
        address = j['address'],
        city = j['city'],
        state = j['state'],
        accountType = j['accountType'];
}

class SettingsData {
  final UserProfile profile;
  final int vehicles, savedStations;
  final String vehiclesLabel, savedStationsLabel;
  final bool mpinSet, biometricEnabled;
  final Map<String, dynamic> support;
  final List<dynamic> menu;
  SettingsData.fromJson(Map<String, dynamic> j)
      : profile = UserProfile.fromJson(j['profile']),
        vehicles = j['counts']['vehicles'] ?? 0,
        savedStations = j['counts']['savedStations'] ?? 0,
        vehiclesLabel = j['counts']['vehiclesLabel'] ?? '',
        savedStationsLabel = j['counts']['savedStationsLabel'] ?? '',
        mpinSet = j['security']['mpinSet'] ?? false,
        biometricEnabled = j['security']['biometricEnabled'] ?? false,
        support = Map<String, dynamic>.from(j['support'] ?? {}),
        menu = j['menu'] ?? [];
}

class Vehicle {
  final String id, ownerName, vehicleNumber;
  final String? brand, model, vehicleType, chargingType, batteryCapacity, image, description, status;
  final double range;
  Vehicle.fromJson(Map<String, dynamic> j)
      : id = j['id'],
        ownerName = j['ownerName'] ?? '',
        vehicleNumber = j['vehicleNumber'] ?? '',
        brand = j['brand'],
        model = j['model'],
        vehicleType = j['vehicleType'],
        chargingType = j['chargingType'],
        batteryCapacity = j['batteryCapacity'],
        image = j['image'],
        description = j['description'],
        status = j['status'],
        range = (j['range'] ?? 0).toDouble();
  bool get isActive => status == 'Active';
  String get title => [brand, model].where((e) => e != null).join(' ');
}

/// Shape returned by /favourites and station list/search endpoints.
class StationCard {
  final String id, name;
  final String? address, city, fullAddress, image, powerLabel, priceLabel,
      availabilityLabel, distanceLabel, getDirectionUrl, favouriteId;
  final double? lat, lng, pricePerUnit, distanceKm;
  final num maxPower, rating;
  final int availableChargers, totalChargers;
  final bool isFavourite, isFastCharging;
  final List<String> connectorTypes;
  StationCard.fromJson(Map<String, dynamic> j)
      : id = j['id'],
        name = j['name'] ?? '',
        address = j['address'],
        city = j['city'],
        fullAddress = j['fullAddress'],
        image = j['image'],
        powerLabel = j['powerLabel'],
        priceLabel = j['priceLabel'],
        availabilityLabel = j['availabilityLabel'],
        distanceLabel = j['distanceLabel'],
        getDirectionUrl = j['getDirectionUrl'],
        favouriteId = j['favouriteId'],
        lat = (j['lat'] as num?)?.toDouble(),
        lng = (j['lng'] as num?)?.toDouble(),
        pricePerUnit = (j['pricePerUnit'] as num?)?.toDouble(),
        distanceKm = (j['distanceKm'] as num?)?.toDouble(),
        maxPower = j['maxPower'] ?? 0,
        rating = j['rating'] ?? 0,
        availableChargers = j['availableChargers'] ?? 0,
        totalChargers = j['totalChargers'] ?? 0,
        isFavourite = j['isFavourite'] ?? false,
        isFastCharging = j['isFastCharging'] ?? false,
        connectorTypes = List<String>.from(j['connectorTypes'] ?? const []);
}
```

---

## 6. Service layer

```dart
// lib/api/ev_api_service.dart
import 'api_client.dart';
import '../models/ev_models.dart';

class EvApiService {
  EvApiService(this._api);
  final ApiClient _api;

  // ---- Profile / Settings ----
  Future<SettingsData> getSettings(String userId) async =>
      SettingsData.fromJson(await _api.get('/settings/$userId'));

  Future<Map<String, dynamic>> updateProfile(String userId, Map<String, dynamic> patch) async =>
      Map<String, dynamic>.from(await _api.put('/profile/$userId', body: patch));

  Future<Map<String, dynamic>> getSupportInfo() async =>
      Map<String, dynamic>.from(await _api.get('/info/support'));
  Future<Map<String, dynamic>> getTerms() async =>
      Map<String, dynamic>.from(await _api.get('/info/terms'));
  Future<Map<String, dynamic>> getPrivacy() async =>
      Map<String, dynamic>.from(await _api.get('/info/privacy'));

  // ---- Vehicles ----
  Future<List<Vehicle>> getVehicles(String userId) async {
    final list = await _api.get('/vehicles/$userId') as List;
    return list.map((e) => Vehicle.fromJson(e)).toList();
  }

  Future<Vehicle> addVehicle(Map<String, dynamic> body) async {
    final res = await _api.post('/vehicles', body: body);
    return Vehicle.fromJson(res['vehicle']);
  }

  Future<Vehicle> updateVehicle(String id, Map<String, dynamic> patch) async =>
      Vehicle.fromJson(await _api.put('/vehicles/$id', body: patch));

  Future<Vehicle> setActiveVehicle(String id) async {
    final res = await _api.put('/vehicles/$id/active');
    return Vehicle.fromJson(res['vehicle']);
  }

  Future<void> deleteVehicle(String id) => _api.delete('/vehicles/$id');

  Future<List<String>> vehicleBrands() async =>
      List<String>.from((await _api.get('/reference/vehicle-brands'))['brands']);
  Future<List<String>> vehicleModels(String brand) async =>
      List<String>.from((await _api.get('/reference/vehicle-models', query: {'brand': brand}))['models']);
  Future<List<String>> chargingTypes() async =>
      List<String>.from((await _api.get('/reference/charging-types'))['chargingTypes']);
  Future<List<String>> batteryCapacities() async =>
      List<String>.from((await _api.get('/reference/battery-capacities'))['batteryCapacities']);

  // ---- Saved Stations (favourites) ----
  Future<List<StationCard>> getSavedStations(String userId, {double? lat, double? lng}) async {
    final q = <String, dynamic>{};
    if (lat != null && lng != null) { q['lat'] = lat; q['lng'] = lng; }
    final list = await _api.get('/favourites/$userId', query: q) as List;
    return list.map((e) => StationCard.fromJson(e)).toList();
  }

  Future<String> saveStation(String userId, String stationId) async {
    final res = await _api.post('/favourites', body: {'userId': userId, 'stationId': stationId});
    return res['favourite']['id'];
  }

  Future<void> unsaveStation(String favouriteId) => _api.delete('/favourites/$favouriteId');

  Future<bool> isStationSaved(String userId, String stationId) async {
    final res = await _api.get('/favourites/$userId/check/$stationId');
    return res['isFavourite'] == true;
  }

  Future<List<StationCard>> searchStations({String? q, String? city, String? sort}) async {
    final query = <String, dynamic>{};
    if (q != null) query['q'] = q;
    if (city != null) query['city'] = city;
    if (sort != null) query['sort'] = sort;
    final list = await _api.get('/search', query: query) as List;
    return list.map((e) => StationCard.fromJson(e)).toList();
  }

  // ---- Change Password (OTP) ----
  Future<String> sendPasswordOtp(String userId) async {
    final res = await _api.post('/profile/password/send-otp', body: {'userId': userId});
    return res['sentTo']?.toString() ?? ''; // res['otp'] is also returned in dev
  }

  Future<void> resetPassword({
    required String userId,
    required String otp,
    required String newPassword,
    required String confirmPassword,
  }) =>
      _api.post('/profile/password/reset', body: {
        'userId': userId,
        'otp': otp,
        'newPassword': newPassword,
        'confirmPassword': confirmPassword,
      });

  // ---- Security: M-Pin + Face ID ----
  Future<void> setMpin(String userId, String mpin, String confirmMpin) =>
      _api.post('/security/mpin/set',
          body: {'userId': userId, 'mpin': mpin, 'confirmMpin': confirmMpin});

  Future<bool> verifyMpin(String userId, String mpin) async {
    final res = await _api.post('/security/mpin/verify', body: {'userId': userId, 'mpin': mpin});
    return res['valid'] == true;
  }

  Future<Map<String, dynamic>> securityStatus(String userId) async =>
      Map<String, dynamic>.from(await _api.get('/security/status/$userId'));

  Future<void> setBiometric(String userId, bool enabled) =>
      _api.post('/security/biometric', body: {'userId': userId, 'enabled': enabled});

  Future<Map<String, dynamic>> biometricLogin(String userId) async {
    final res = await _api.post('/security/biometric/login', body: {'userId': userId});
    return Map<String, dynamic>.from(res['user']);
  }
}
```

---

## 7. Screen-by-screen implementation

### 7.1 Setting screen

`GET /data/ev/settings/{userId}` → everything the screen renders in one call.

```json
{
  "profile": { "id": "u1", "name": "Rajesh Ray", "phoneLabel": "+91 9123456789",
               "avatar": null, "address": "Panch Batti, M.I. Road, Jaipur, RJ",
               "city": "Jaipur", "state": "Rajasthan", "email": "rajesh1234@gmail.com" },
  "counts": { "vehicles": 2, "vehiclesLabel": "2 Vehicles Added",
              "savedStations": 1, "savedStationsLabel": "Station Saved" },
  "security": { "mpinSet": true, "biometricEnabled": false },
  "support": { "email": "support@devcharge.in", "phone": "1000-123-4567", "hours": "Mon-Sat, 9:00 AM - 7:00 PM" },
  "menu": [
    { "key": "address", "label": "Address", "value": "Panch Batti, M.I. Road, Jaipur, RJ" },
    { "key": "vehicle", "label": "Vehicle", "value": "2 Vehicles Added", "route": "vehicles" },
    { "key": "savedStation", "label": "Saved Station", "value": "Station Saved", "route": "favourites" },
    { "key": "support", "label": "Support", "value": "support@devcharge.in", "route": "info/support" },
    { "key": "changePassword", "label": "Change Password", "route": "profile/password" },
    { "key": "terms", "label": "Term of Services", "route": "info/terms" },
    { "key": "privacy", "label": "Privacy Policy", "route": "info/privacy" }
  ]
}
```

```dart
class SettingScreen extends StatelessWidget {
  final EvApiService api;
  const SettingScreen(this.api, {super.key});
  @override
  Widget build(BuildContext context) {
    return FutureBuilder<SettingsData>(
      future: Session.getUserId().then((id) => api.getSettings(id!)),
      builder: (context, snap) {
        if (!snap.hasData) return const Center(child: CircularProgressIndicator());
        final s = snap.data!;
        return ListView(children: [
          ListTile(
            leading: CircleAvatar(backgroundImage: s.profile.avatar != null ? NetworkImage(s.profile.avatar!) : null),
            title: Text(s.profile.name),
            subtitle: Text(s.profile.phoneLabel ?? ''),
          ),
          for (final item in s.menu)
            ListTile(
              title: Text(item['label']),
              subtitle: item['value'] != null ? Text('${item['value']}') : null,
              onTap: () => _route(context, item['route']),
            ),
        ]);
      },
    );
  }
  void _route(BuildContext context, String? route) { /* navigate by route key */ }
}
```

### 7.2 Edit Profile

`PUT /data/ev/profile/{id}`. The screen sends Full Name, Email, Mobile, State, City (and `address`).
UI aliases are accepted: `fullName→name`, `phone→mobile`.

```dart
await api.updateProfile(userId, {
  'fullName': 'Rajesh Ray',
  'email': 'rajesh1234@gmail.com',
  'mobile': '9123456789',
  'state': 'Rajasthan',
  'city': 'Jaipur',
  'address': 'Panch Batti, M.I. Road, Jaipur, RJ',
});
// 409 ApiException => "This email is already in use by another account"
```

State/City dropdowns: `GET /reference/states` and `GET /reference/cities?state=Rajasthan`.

### 7.3 Saved Vehicles

```dart
final vehicles = await api.getVehicles(userId);     // list (Active badge => v.isActive)
await api.setActiveVehicle(vehicleId);               // tap a card => mark Active (others Inactive)

// Add Vehicle (dropdowns from /reference/*)
await api.addVehicle({
  'userId': userId,
  'ownerName': 'Rajesh Ray',
  'vehicleNumber': 'RJ14CJ4356',
  'brand': 'Tesla', 'model': 'Model S', 'vehicleType': 'EV',
  'chargingType': 'CCS2', 'batteryCapacity': '100,000 kWh', 'range': 396,
});
```

Card fields map directly to the UI: `v.title` (“Tesla Model S Plaid”), `range` (“396 mi Range”),
`batteryCapacity` (“100 kWh Battery”), `description`, and the green **Active** badge from `v.isActive`.

### 7.4 Saved Station

```dart
// Pass the device location so each card gets distanceLabel ("0.8 miles") + getDirectionUrl.
final saved = await api.getSavedStations(userId, lat: 26.91, lng: 75.78);
// card.name "Jakhars Power Point", card.fullAddress, card.powerLabel "250 kW",
// card.availabilityLabel "4/6 Available", card.priceLabel "₹10.98/Unit", card.distanceLabel.

// Heart toggle on a station detail screen:
final isSaved = await api.isStationSaved(userId, stationId);
final favId = await api.saveStation(userId, stationId);  // save
await api.unsaveStation(favId);                           // unsave

// "Start Navigation" button => launch card.getDirectionUrl with url_launcher.
```

### 7.5 Change Password (OTP flow)

Two-step UI: **screen 1** collects Enter Password + Confirm Password and taps **Send OTP**;
**screen 2** collects the 6-digit OTP and taps **Change Password!**. Hold the typed password in
app state between the two screens.

```dart
// Screen 1: "Send OTP"  (also used by "Resend OTP")
final sentTo = await api.sendPasswordOtp(userId); // dev response also returns the otp

// Screen 2: "Change Password!"
try {
  await api.resetPassword(
    userId: userId, otp: enteredOtp,
    newPassword: typedPassword, confirmPassword: typedConfirm,
  );
  // success -> pop back / show success
} on ApiException catch (e) {
  // 400 => "Invalid or expired OTP" or "Passwords do not match"
  showError(e.message);
}
```

### 7.6 Set 4 Digit M-Pin

Two PIN entry screens (“Set” then “Re-Enter”). Send both so the backend verifies they match.

```dart
try {
  await api.setMpin(userId, pin, confirmPin);
  // success -> proceed to "Allow Face ID"
} on ApiException catch (e) {
  // 400 => "M-PIN entries do not match"
  showError(e.message);
}

// Later, on app unlock / payment approval:
final ok = await api.verifyMpin(userId, enteredPin); // false-path throws 401 "Incorrect M-PIN"
```

### 7.7 Allow Face ID

After the M-Pin is set, the OS prompts for Face ID. On **Allow**, run the local biometric check,
then persist the choice on the backend. On later launches, a successful local scan calls the
biometric-login endpoint.

```dart
import 'package:local_auth/local_auth.dart';

final _auth = LocalAuthentication();

Future<void> onAllowFaceId(String userId) async {
  final canCheck = await _auth.canCheckBiometrics;
  if (!canCheck) return;
  final ok = await _auth.authenticate(
    localizedReason: 'Enable Face ID to login and approve payments',
    options: const AuthenticationOptions(biometricOnly: true),
  );
  if (ok) {
    await api.setBiometric(userId, true);   // requires M-Pin set first (else 400)
  }
}

// Subsequent biometric login:
Future<void> faceIdLogin(String userId) async {
  final ok = await _auth.authenticate(localizedReason: 'Login with Face ID');
  if (!ok) return;
  try {
    final user = await api.biometricLogin(userId); // 403 if not enabled / suspended
    await Session.setUserId(user['id']);
  } on ApiException catch (e) {
    showError(e.message);
  }
}
```

---

## 8. Error handling cheatsheet

| Status | Meaning | Typical screen action |
|:---:|:---|:---|
| 400 | Validation / bad OTP / PIN mismatch | Inline field error using `e.message` |
| 401 | Wrong M-PIN / credentials | Shake PIN field, allow retry |
| 403 | Face ID not enabled / account suspended | Fall back to password login |
| 404 | User / vehicle / station not found | Show empty state |
| 409 | Email already in use | Highlight email field |

All of these arrive as `ApiException(statusCode, message)` from the `ApiClient`.

---

## 9. Quick cURL smoke tests

```bash
BASE=http://localhost:8080/data/ev

# Settings screen
curl $BASE/settings/<userId>

# Edit profile
curl -X PUT $BASE/profile/<userId> -H "Content-Type: application/json" \
  -d '{"fullName":"Rajesh Ray","email":"rajesh1234@gmail.com","city":"Jaipur","state":"Rajasthan"}'

# Saved stations (with location for distance)
curl "$BASE/favourites/<userId>?lat=26.91&lng=75.78"

# Change password (OTP)
curl -X POST $BASE/profile/password/send-otp -H "Content-Type: application/json" -d '{"userId":"<userId>"}'
curl -X POST $BASE/profile/password/reset    -H "Content-Type: application/json" \
  -d '{"userId":"<userId>","otp":"123456","newPassword":"secret12","confirmPassword":"secret12"}'

# M-Pin
curl -X POST $BASE/security/mpin/set    -H "Content-Type: application/json" -d '{"userId":"<userId>","mpin":"5555","confirmMpin":"5555"}'
curl -X POST $BASE/security/mpin/verify -H "Content-Type: application/json" -d '{"userId":"<userId>","mpin":"5555"}'

# Face ID
curl -X POST $BASE/security/biometric       -H "Content-Type: application/json" -d '{"userId":"<userId>","enabled":true}'
curl -X POST $BASE/security/biometric/login -H "Content-Type: application/json" -d '{"userId":"<userId>"}'
```
