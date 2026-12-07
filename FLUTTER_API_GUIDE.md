# EV App - Complete Flutter API Implementation Guide

## 📋 Table of Contents
1. [Project Setup](#1-project-setup)
2. [Base API Client](#2-base-api-client)
3. [Data Models](#3-data-models)
4. [Services](#4-services)
5. [Error Handling](#5-error-handling)
6. [State Management](#6-state-management)
7. [Usage Examples](#7-usage-examples)

---

## 1. Project Setup

### pubspec.yaml
```yaml
dependencies:
  flutter:
    sdk: flutter
  http: ^1.1.0
  flutter_riverpod: ^2.4.9  # or provider/bloc
  freezed_annotation: ^2.4.1
  json_annotation: ^4.8.1
  shared_preferences: ^2.2.2
  geolocator: ^10.1.0

dev_dependencies:
  flutter_test:
    sdk: flutter
  build_runner: ^2.4.6
  freezed: ^2.4.5
  json_serializable: ^6.7.1
```

### Directory Structure
```
lib/
├── core/
│   ├── api/
│   │   ├── api_client.dart
│   │   ├── api_config.dart
│   │   └── api_exception.dart
│   └── constants/
│       └── app_constants.dart
├── models/
│   ├── user_model.dart
│   ├── station_model.dart
│   ├── booking_model.dart
│   ├── vehicle_model.dart
│   └── ...
├── services/
│   ├── auth_service.dart
│   ├── booking_service.dart
│   ├── station_service.dart
│   └── ...
└── providers/
    └── auth_provider.dart
```

---

## 2. Base API Client

### core/api/api_config.dart
```dart
class ApiConfig {
  static const String baseUrl = 'https://your-domain.com/data/ev';
  static const Duration timeout = Duration(seconds: 30);
  
  static const Map<String, String> headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  };
}
```

### core/api/api_exception.dart
```dart
class ApiException implements Exception {
  final String message;
  final int? statusCode;
  final dynamic error;

  ApiException({
    required this.message,
    this.statusCode,
    this.error,
  });

  @override
  String toString() => 'ApiException: $message (Status: $statusCode)';
  
  static ApiException fromResponse(int statusCode, dynamic body) {
    String message = 'An error occurred';
    
    if (body is Map<String, dynamic>) {
      message = body['error'] ?? body['message'] ?? message;
    }
    
    switch (statusCode) {
      case 400:
        return ApiException(
          message: message,
          statusCode: 400,
          error: body,
        );
      case 401:
        return ApiException(
          message: 'Unauthorized. Please login again.',
          statusCode: 401,
        );
      case 404:
        return ApiException(
          message: message,
          statusCode: 404,
        );
      case 409:
        return ApiException(
          message: message,
          statusCode: 409,
        );
      case 500:
        return ApiException(
          message: 'Server error. Please try again later.',
          statusCode: 500,
        );
      default:
        return ApiException(
          message: message,
          statusCode: statusCode,
        );
    }
  }
}
```


### core/api/api_client.dart
```dart
import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'api_config.dart';
import 'api_exception.dart';

class ApiClient {
  final http.Client _client;
  String? _token;

  ApiClient({http.Client? client}) : _client = client ?? http.Client();

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    _token = prefs.getString('auth_token');
  }

  Future<void> setToken(String? token) async {
    _token = token;
    final prefs = await SharedPreferences.getInstance();
    if (token != null) {
      await prefs.setString('auth_token', token);
    } else {
      await prefs.remove('auth_token');
    }
  }

  Map<String, String> _buildHeaders({Map<String, String>? extra}) {
    final headers = Map<String, String>.from(ApiConfig.headers);
    
    if (_token != null) {
      headers['Authorization'] = 'Bearer $_token';
    }
    
    if (extra != null) {
      headers.addAll(extra);
    }
    
    return headers;
  }

  Future<T> get<T>({
    required String endpoint,
    Map<String, String>? queryParams,
    Map<String, String>? headers,
  }) async {
    final uri = _buildUri(endpoint, queryParams);
    
    try {
      final response = await _client
          .get(uri, headers: _buildHeaders(extra: headers))
          .timeout(ApiConfig.timeout);
      
      return _handleResponse<T>(response);
    } on SocketException {
      throw ApiException(message: 'No internet connection');
    } on TimeoutException {
      throw ApiException(message: 'Request timeout');
    } catch (e) {
      throw ApiException(message: e.toString());
    }
  }

  Future<T> post<T>({
    required String endpoint,
    Map<String, dynamic>? body,
    Map<String, String>? headers,
  }) async {
    final uri = _buildUri(endpoint, null);
    
    try {
      final response = await _client
          .post(
            uri,
            headers: _buildHeaders(extra: headers),
            body: body != null ? jsonEncode(body) : null,
          )
          .timeout(ApiConfig.timeout);
      
      return _handleResponse<T>(response);
    } on SocketException {
      throw ApiException(message: 'No internet connection');
    } on TimeoutException {
      throw ApiException(message: 'Request timeout');
    } catch (e) {
      throw ApiException(message: e.toString());
    }
  }

  Future<T> put<T>({
    required String endpoint,
    Map<String, dynamic>? body,
    Map<String, String>? headers,
  }) async {
    final uri = _buildUri(endpoint, null);
    
    try {
      final response = await _client
          .put(
            uri,
            headers: _buildHeaders(extra: headers),
            body: body != null ? jsonEncode(body) : null,
          )
          .timeout(ApiConfig.timeout);
      
      return _handleResponse<T>(response);
    } catch (e) {
      if (e is SocketException) {
        throw ApiException(message: 'No internet connection');
      }
      throw ApiException(message: e.toString());
    }
  }

  Future<T> delete<T>({
    required String endpoint,
    Map<String, String>? headers,
  }) async {
    final uri = _buildUri(endpoint, null);
    
    try {
      final response = await _client
          .delete(uri, headers: _buildHeaders(extra: headers))
          .timeout(ApiConfig.timeout);
      
      return _handleResponse<T>(response);
    } catch (e) {
      throw ApiException(message: e.toString());
    }
  }

  Uri _buildUri(String endpoint, Map<String, String>? queryParams) {
    final uri = Uri.parse('${ApiConfig.baseUrl}$endpoint');
    
    if (queryParams != null && queryParams.isNotEmpty) {
      return uri.replace(queryParameters: queryParams);
    }
    
    return uri;
  }

  T _handleResponse<T>(http.Response response) {
    final statusCode = response.statusCode;
    
    if (statusCode >= 200 && statusCode < 300) {
      if (response.body.isEmpty) {
        return {} as T;
      }
      
      try {
        return jsonDecode(response.body) as T;
      } catch (e) {
        throw ApiException(
          message: 'Failed to parse response',
          error: e,
        );
      }
    } else {
      final body = response.body.isNotEmpty 
          ? jsonDecode(response.body) 
          : null;
      throw ApiException.fromResponse(statusCode, body);
    }
  }

  void dispose() {
    _client.close();
  }
}
```

---

## 3. Data Models

### models/user_model.dart
```dart
import 'package:freezed_annotation/freezed_annotation.dart';

part 'user_model.freezed.dart';
part 'user_model.g.dart';

@freezed
class User with _$User {
  const factory User({
    required String id,
    required String name,
    String? accountType,
    String? email,
    String? mobile,
    String? countryCode,
    @Default(0) double walletBalance,
    String? city,
    String? state,
    double? latitude,
    double? longitude,
    String? avatar,
    @Default(0) int vehicles,
    String? businessName,
    String? referralCode,
    String? role,
    String? status,
  }) = _User;

  factory User.fromJson(Map<String, dynamic> json) => _$UserFromJson(json);
}
```


### models/station_model.dart
```dart
import 'package:freezed_annotation/freezed_annotation.dart';

part 'station_model.freezed.dart';
part 'station_model.g.dart';

@freezed
class Station with _$Station {
  const factory Station({
    required String id,
    required String name,
    String? address,
    String? city,
    String? state,
    String? pincode,
    String? fullAddress,
    double? lat,
    double? lng,
    String? image,
    @Default(0.0) double rating,
    @Default(0) int reviewCount,
    @Default(0.0) double pricePerUnit,
    @Default('INR') String currency,
    String? priceLabel,
    @Default(0.0) double maxPower,
    String? powerLabel,
    @Default([]) List<String> connectorTypes,
    @Default(false) bool isFastCharging,
    @Default(0) int availableChargers,
    @Default(0) int totalChargers,
    String? availabilityLabel,
    double? distanceKm,
    String? distanceLabel,
    String? status,
  }) = _Station;

  factory Station.fromJson(Map<String, dynamic> json) => 
      _$StationFromJson(json);
}
```

### models/booking_model.dart
```dart
import 'package:freezed_annotation/freezed_annotation.dart';

part 'booking_model.freezed.dart';
part 'booking_model.g.dart';

@freezed
class Booking with _$Booking {
  const factory Booking({
    required String id,
    required String userId,
    required String stationId,
    required String chargerId,
    String? vehicleId,
    String? stationName,
    String? stationAddress,
    String? stationImage,
    String? status,
    String? statusLabel,
    DateTime? startTime,
    DateTime? endTime,
    DateTime? confirmedAt,
    String? connectorType,
    String? connectorName,
    double? power,
    String? connectorSummary,
    @Default(0.0) double energy,
    @Default(0.0) double amount,
    @Default('INR') String currency,
    @Default(false) bool isLive,
    @Default(false) bool isPaused,
    @Default(0) int chargePercent,
    BookingVehicle? vehicle,
    BookingActions? actions,
  }) = _Booking;

  factory Booking.fromJson(Map<String, dynamic> json) => 
      _$BookingFromJson(json);
}

@freezed
class BookingVehicle with _$BookingVehicle {
  const factory BookingVehicle({
    required String id,
    required String name,
    String? vehicleNumber,
  }) = _BookingVehicle;

  factory BookingVehicle.fromJson(Map<String, dynamic> json) => 
      _$BookingVehicleFromJson(json);
}

@freezed
class BookingActions with _$BookingActions {
  const factory BookingActions({
    @Default(false) bool canCancel,
    @Default(false) bool canNavigate,
    @Default(false) bool canViewLive,
    @Default(false) bool canRebook,
    @Default(false) bool hasInvoice,
  }) = _BookingActions;

  factory BookingActions.fromJson(Map<String, dynamic> json) => 
      _$BookingActionsFromJson(json);
}
```

### models/vehicle_model.dart
```dart
import 'package:freezed_annotation/freezed_annotation.dart';

part 'vehicle_model.freezed.dart';
part 'vehicle_model.g.dart';

@freezed
class Vehicle with _$Vehicle {
  const factory Vehicle({
    required String id,
    required String userId,
    required String ownerName,
    required String vehicleNumber,
    String? brand,
    String? vehicleType,
    String? model,
    String? chargingType,
    String? batteryCapacity,
    @Default(0.0) double range,
    String? image,
    String? description,
    @Default('Active') String status,
  }) = _Vehicle;

  factory Vehicle.fromJson(Map<String, dynamic> json) => 
      _$VehicleFromJson(json);
}
```

### models/session_detail_model.dart
```dart
import 'package:freezed_annotation/freezed_annotation.dart';

part 'session_detail_model.freezed.dart';
part 'session_detail_model.g.dart';

@freezed
class SessionDetail with _$SessionDetail {
  const factory SessionDetail({
    required String id,
    String? status,
    String? statusLabel,
    String? statusMessage,
    SessionStation? station,
    ChargingDetails? chargingDetails,
    PaymentDetails? paymentDetails,
    SessionVehicle? vehicle,
    PaymentStatus? paymentStatus,
    int? rating,
    SessionActions? actions,
  }) = _SessionDetail;

  factory SessionDetail.fromJson(Map<String, dynamic> json) => 
      _$SessionDetailFromJson(json);
}

@freezed
class SessionStation with _$SessionStation {
  const factory SessionStation({
    required String id,
    required String name,
    String? address,
    String? fullAddress,
    String? image,
    double? lat,
    double? lng,
    String? getDirectionUrl,
  }) = _SessionStation;

  factory SessionStation.fromJson(Map<String, dynamic> json) => 
      _$SessionStationFromJson(json);
}

@freezed
class ChargingDetails with _$ChargingDetails {
  const factory ChargingDetails({
    int? initialBattery,
    int? finalBattery,
    @Default(0.0) double energyDelivered,
    String? energyDeliveredLabel,
    double? avgPower,
    String? avgPowerLabel,
    double? maxPower,
    String? maxPowerLabel,
    int? durationMinutes,
    String? durationLabel,
    int? efficiency,
    String? efficiencyLabel,
  }) = _ChargingDetails;

  factory ChargingDetails.fromJson(Map<String, dynamic> json) => 
      _$ChargingDetailsFromJson(json);
}

@freezed
class PaymentDetails with _$PaymentDetails {
  const factory PaymentDetails({
    @Default('INR') String currency,
    @Default(0.0) double amountReserved,
    String? amountReservedLabel,
    @Default(0.0) double actualAmount,
    String? actualAmountLabel,
    @Default(0.0) double refundedAmount,
    String? refundedLabel,
    @Default(18) int gstPercent,
    @Default(0.0) double gstAmount,
    String? gstLabel,
    @Default('wallet') String paidFrom,
  }) = _PaymentDetails;

  factory PaymentDetails.fromJson(Map<String, dynamic> json) => 
      _$PaymentDetailsFromJson(json);
}

@freezed
class SessionVehicle with _$SessionVehicle {
  const factory SessionVehicle({
    required String id,
    String? name,
    String? displayName,
    String? ownerName,
    String? vehicleNumber,
    String? regLabel,
  }) = _SessionVehicle;

  factory SessionVehicle.fromJson(Map<String, dynamic> json) => 
      _$SessionVehicleFromJson(json);
}

@freezed
class PaymentStatus with _$PaymentStatus {
  const factory PaymentStatus({
    @Default('pending') String status,
    @Default(false) bool completed,
    @Default('wallet') String paidVia,
    @Default(0.0) double amount,
    String? amountLabel,
  }) = _PaymentStatus;

  factory PaymentStatus.fromJson(Map<String, dynamic> json) => 
      _$PaymentStatusFromJson(json);
}

@freezed
class SessionActions with _$SessionActions {
  const factory SessionActions({
    @Default(false) bool canDownloadInvoice,
    @Default(false) bool canRate,
    @Default(false) bool canRebook,
  }) = _SessionActions;

  factory SessionActions.fromJson(Map<String, dynamic> json) => 
      _$SessionActionsFromJson(json);
}
```

---

## 4. Services

### services/auth_service.dart
```dart
import '../core/api/api_client.dart';
import '../models/user_model.dart';

class AuthService {
  final ApiClient _apiClient;

  AuthService(this._apiClient);

  /// Register Individual Account
  Future<User> registerIndividual({
    required String fullName,
    required String phone,
    String? countryCode,
    String? state,
    String? city,
    double? latitude,
    double? longitude,
    String? email,
    String? password,
  }) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/auth/register',
      body: {
        'accountType': 'Individual',
        'fullName': fullName,
        'phone': phone,
        if (countryCode != null) 'countryCode': countryCode,
        if (state != null) 'state': state,
        if (city != null) 'city': city,
        if (latitude != null) 'latitude': latitude,
        if (longitude != null) 'longitude': longitude,
        if (email != null) 'email': email,
        if (password != null) 'password': password,
      },
    );

    return User.fromJson(response['user'] as Map<String, dynamic>);
  }

  /// Register Enterprise Account
  Future<User> registerEnterprise({
    required String enterpriseName,
    String? referralCode,
    String? email,
    String? password,
  }) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/auth/register',
      body: {
        'accountType': 'Enterprise',
        'enterpriseName': enterpriseName,
        if (referralCode != null) 'referralCode': referralCode,
        if (email != null) 'email': email,
        if (password != null) 'password': password,
      },
    );

    return User.fromJson(response['user'] as Map<String, dynamic>);
  }

  /// Login with Email & Password
  Future<User> login({
    required String email,
    required String password,
  }) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/auth/login',
      body: {
        'email': email,
        'password': password,
      },
    );

    return User.fromJson(response['user'] as Map<String, dynamic>);
  }

  /// Send OTP to Mobile
  Future<String> sendOTP(String mobile) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/auth/send-otp',
      body: {'mobile': mobile},
    );

    // In dev mode, OTP is returned; in production, it's sent via SMS
    return response['otp'] as String? ?? '';
  }

  /// Verify OTP
  Future<User> verifyOTP({
    required String mobile,
    required String otp,
  }) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/auth/verify-otp',
      body: {
        'mobile': mobile,
        'otp': otp,
      },
    );

    return User.fromJson(response['user'] as Map<String, dynamic>);
  }

  /// Get User Profile
  Future<User> getProfile(String userId) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/profile/$userId',
    );

    return User.fromJson(response);
  }

  /// Update User Profile
  Future<User> updateProfile({
    required String userId,
    String? name,
    String? fullName,
    String? mobile,
    String? phone,
    String? countryCode,
    String? avatar,
    String? city,
    String? state,
    double? latitude,
    double? longitude,
    String? accountType,
    String? enterpriseName,
    String? referralCode,
    int? vehicles,
  }) async {
    final response = await _apiClient.put<Map<String, dynamic>>(
      endpoint: '/profile/$userId',
      body: {
        if (name != null) 'name': name,
        if (fullName != null) 'fullName': fullName,
        if (mobile != null) 'mobile': mobile,
        if (phone != null) 'phone': phone,
        if (countryCode != null) 'countryCode': countryCode,
        if (avatar != null) 'avatar': avatar,
        if (city != null) 'city': city,
        if (state != null) 'state': state,
        if (latitude != null) 'latitude': latitude,
        if (longitude != null) 'longitude': longitude,
        if (accountType != null) 'accountType': accountType,
        if (enterpriseName != null) 'enterpriseName': enterpriseName,
        if (referralCode != null) 'referralCode': referralCode,
        if (vehicles != null) 'vehicles': vehicles,
      },
    );

    return User.fromJson(response);
  }

  /// Change Password
  Future<void> changePassword({
    required String userId,
    required String oldPassword,
    required String newPassword,
  }) async {
    await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/profile/change-password',
      body: {
        'userId': userId,
        'oldPassword': oldPassword,
        'newPassword': newPassword,
      },
    );
  }
}
```


### services/home_service.dart
```dart
import '../core/api/api_client.dart';
import '../models/booking_model.dart';
import '../models/station_model.dart';
import '../models/user_model.dart';
import '../models/offer_model.dart';

class HomeResponse {
  final User? user;
  final Booking? liveBooking;
  final Booking? upcomingBooking;
  final Offer? promo;
  final List<Offer> offers;
  final List<Station> nearbyStations;

  HomeResponse({
    this.user,
    this.liveBooking,
    this.upcomingBooking,
    this.promo,
    this.offers = const [],
    this.nearbyStations = const [],
  });

  factory HomeResponse.fromJson(Map<String, dynamic> json) {
    return HomeResponse(
      user: json['user'] != null ? User.fromJson(json['user']) : null,
      liveBooking: json['liveBooking'] != null 
          ? Booking.fromJson(json['liveBooking']) 
          : null,
      upcomingBooking: json['upcomingBooking'] != null 
          ? Booking.fromJson(json['upcomingBooking']) 
          : null,
      promo: json['promo'] != null ? Offer.fromJson(json['promo']) : null,
      offers: (json['offers'] as List<dynamic>?)
          ?.map((e) => Offer.fromJson(e as Map<String, dynamic>))
          .toList() ?? [],
      nearbyStations: (json['nearbyStations'] as List<dynamic>?)
          ?.map((e) => Station.fromJson(e as Map<String, dynamic>))
          .toList() ?? [],
    );
  }
}

class HomeService {
  final ApiClient _apiClient;

  HomeService(this._apiClient);

  /// Get Home Screen Data
  Future<HomeResponse> getHomeData(String userId) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/home/$userId',
    );

    return HomeResponse.fromJson(response);
  }

  /// Search Stations
  Future<List<Station>> searchStations({
    String? query,
    String? city,
    String? sort, // 'distance' | 'price' | 'power'
    bool? fastCharging,
  }) async {
    final response = await _apiClient.get<List<dynamic>>(
      endpoint: '/search',
      queryParams: {
        if (query != null && query.isNotEmpty) 'q': query,
        if (city != null) 'city': city,
        if (sort != null) 'sort': sort,
        if (fastCharging != null) 'fastCharging': fastCharging.toString(),
      },
    );

    return response
        .map((e) => Station.fromJson(e as Map<String, dynamic>))
        .toList();
  }
}
```

### services/station_service.dart
```dart
import '../core/api/api_client.dart';
import '../models/station_model.dart';
import '../models/charger_model.dart';
import '../models/slot_model.dart';

class StationService {
  final ApiClient _apiClient;

  StationService(this._apiClient);

  /// Get Nearby Stations
  Future<StationsResponse> getNearbyStations({
    double? lat,
    double? lng,
    String? userId,
    double? radius,
    int? limit,
  }) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/stations/nearby',
      queryParams: {
        if (lat != null) 'lat': lat.toString(),
        if (lng != null) 'lng': lng.toString(),
        if (userId != null) 'userId': userId,
        if (radius != null) 'radius': radius.toString(),
        if (limit != null) 'limit': limit.toString(),
      },
    );

    return StationsResponse.fromJson(response);
  }

  /// List All Stations
  Future<List<Station>> listStations({
    String? city,
    bool? fastCharging,
    String? sort,
    double? lat,
    double? lng,
  }) async {
    final response = await _apiClient.get<List<dynamic>>(
      endpoint: '/stations',
      queryParams: {
        if (city != null) 'city': city,
        if (fastCharging != null) 'fastCharging': fastCharging.toString(),
        if (sort != null) 'sort': sort,
        if (lat != null) 'lat': lat.toString(),
        if (lng != null) 'lng': lng.toString(),
      },
    );

    return response
        .map((e) => Station.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Get Station Detail
  Future<StationDetail> getStation(String stationId) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/stations/$stationId',
    );

    return StationDetail.fromJson(response);
  }

  /// Get Station Chargers
  Future<List<Charger>> getStationChargers(String stationId) async {
    final response = await _apiClient.get<List<dynamic>>(
      endpoint: '/stations/$stationId/chargers',
    );

    return response
        .map((e) => Charger.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Get Available Time Slots (for Rebook Screen)
  Future<SlotsResponse> getStationSlots({
    required String stationId,
    required String date, // YYYY-MM-DD
    String? chargerId,
  }) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/stations/$stationId/slots',
      queryParams: {
        'date': date,
        if (chargerId != null) 'chargerId': chargerId,
      },
    );

    return SlotsResponse.fromJson(response);
  }
}

class StationsResponse {
  final Map<String, double>? origin;
  final int count;
  final List<Station> stations;

  StationsResponse({
    this.origin,
    required this.count,
    required this.stations,
  });

  factory StationsResponse.fromJson(Map<String, dynamic> json) {
    return StationsResponse(
      origin: json['origin'] != null
          ? {
              'lat': (json['origin']['lat'] as num).toDouble(),
              'lng': (json['origin']['lng'] as num).toDouble(),
            }
          : null,
      count: json['count'] as int,
      stations: (json['stations'] as List<dynamic>)
          .map((e) => Station.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class StationDetail extends Station {
  final List<Charger> chargers;
  final List<Rating> ratings;

  StationDetail({
    required super.id,
    required super.name,
    super.address,
    super.city,
    super.state,
    super.lat,
    super.lng,
    required this.chargers,
    required this.ratings,
  });

  factory StationDetail.fromJson(Map<String, dynamic> json) {
    return StationDetail(
      id: json['id'] as String,
      name: json['name'] as String,
      address: json['address'] as String?,
      city: json['city'] as String?,
      state: json['state'] as String?,
      lat: json['lat'] as double?,
      lng: json['lng'] as double?,
      chargers: (json['chargers'] as List<dynamic>?)
              ?.map((e) => Charger.fromJson(e as Map<String, dynamic>))
              .toList() ??
          [],
      ratings: (json['ratings'] as List<dynamic>?)
              ?.map((e) => Rating.fromJson(e as Map<String, dynamic>))
              .toList() ??
          [],
    );
  }
}
```

### services/booking_service.dart
```dart
import '../core/api/api_client.dart';
import '../models/booking_model.dart';
import '../models/session_detail_model.dart';

class BookingService {
  final ApiClient _apiClient;

  BookingService(this._apiClient);

  /// Get User Bookings
  Future<List<Booking>> getUserBookings({
    required String userId,
    String? status, // 'all' | 'current' | 'upcoming' | 'history' | 'cancelled'
  }) async {
    final response = await _apiClient.get<List<dynamic>>(
      endpoint: '/bookings/$userId',
      queryParams: {
        if (status != null) 'status': status,
      },
    );

    return response
        .map((e) => Booking.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Get Upcoming Bookings
  Future<List<Booking>> getUpcomingBookings(String userId) async {
    final response = await _apiClient.get<List<dynamic>>(
      endpoint: '/bookings/$userId/upcoming',
    );

    return response
        .map((e) => Booking.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Get Current (Live) Bookings
  Future<List<Booking>> getCurrentBookings(String userId) async {
    final response = await _apiClient.get<List<dynamic>>(
      endpoint: '/bookings/$userId/current',
    );

    return response
        .map((e) => Booking.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Get Cancelled Bookings
  Future<List<Booking>> getCancelledBookings(String userId) async {
    final response = await _apiClient.get<List<dynamic>>(
      endpoint: '/bookings/$userId/cancelled',
    );

    return response
        .map((e) => Booking.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Get Booking History
  Future<List<Booking>> getBookingHistory(String userId) async {
    final response = await _apiClient.get<List<dynamic>>(
      endpoint: '/bookings/$userId/history',
    );

    return response
        .map((e) => Booking.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Create Booking
  Future<CreateBookingResponse> createBooking({
    required String userId,
    required String stationId,
    required String chargerId,
    required String startTime, // ISO 8601
    String? vehicleId,
    String? connectorType,
    double? power,
    int? estimatedStayMinutes,
    String? offerCode,
    double? amount,
  }) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/bookings',
      body: {
        'userId': userId,
        'stationId': stationId,
        'chargerId': chargerId,
        'startTime': startTime,
        if (vehicleId != null) 'vehicleId': vehicleId,
        if (connectorType != null) 'connectorType': connectorType,
        if (power != null) 'power': power,
        if (estimatedStayMinutes != null) 
          'estimatedStayMinutes': estimatedStayMinutes,
        if (offerCode != null) 'offerCode': offerCode,
        if (amount != null) 'amount': amount,
      },
    );

    return CreateBookingResponse.fromJson(response);
  }

  /// Cancel Booking
  Future<String> cancelBooking(String bookingId) async {
    final response = await _apiClient.put<Map<String, dynamic>>(
      endpoint: '/bookings/$bookingId/cancel',
    );

    return response['message'] as String;
  }

  /// Rebook Station
  Future<CreateBookingResponse> rebookBooking({
    required String bookingId,
    required String userId,
    String? date, // YYYY-MM-DD
    String? slot, // "10:00"
    String? startTime, // ISO 8601
    String? vehicleId,
    int? estimatedStayMinutes,
  }) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/bookings/$bookingId/rebook',
      body: {
        'userId': userId,
        if (date != null) 'date': date,
        if (slot != null) 'slot': slot,
        if (startTime != null) 'startTime': startTime,
        if (vehicleId != null) 'vehicleId': vehicleId,
        if (estimatedStayMinutes != null) 
          'estimatedStayMinutes': estimatedStayMinutes,
      },
    );

    return CreateBookingResponse.fromJson(response);
  }

  /// Get Booking Detail (Session Details Screen)
  Future<SessionDetail> getBookingDetail(String bookingId) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/bookings/item/$bookingId',
    );

    return SessionDetail.fromJson(response);
  }

  /// Get Live Charging Status
  Future<LiveChargingResponse> getLiveCharging(String bookingId) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/charging/$bookingId/live',
    );

    return LiveChargingResponse.fromJson(response);
  }

  /// Pause Live Charging
  Future<String> pauseCharging(String bookingId) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/charging/$bookingId/pause',
    );

    return response['message'] as String;
  }

  /// Resume Live Charging
  Future<String> resumeCharging(String bookingId) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/charging/$bookingId/resume',
    );

    return response['message'] as String;
  }

  /// Stop Charging
  Future<String> stopCharging(String bookingId) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/charging/$bookingId/stop',
    );

    return response['message'] as String;
  }
}

class CreateBookingResponse {
  final String message;
  final Booking booking;

  CreateBookingResponse({
    required this.message,
    required this.booking,
  });

  factory CreateBookingResponse.fromJson(Map<String, dynamic> json) {
    return CreateBookingResponse(
      message: json['message'] as String,
      booking: Booking.fromJson(json['booking'] as Map<String, dynamic>),
    );
  }
}

class LiveChargingResponse extends Booking {
  final LiveChargingData live;

  LiveChargingResponse({
    required super.id,
    required super.userId,
    required super.stationId,
    required super.chargerId,
    required this.live,
  });

  factory LiveChargingResponse.fromJson(Map<String, dynamic> json) {
    return LiveChargingResponse(
      id: json['id'] as String,
      userId: json['userId'] as String,
      stationId: json['stationId'] as String,
      chargerId: json['chargerId'] as String,
      live: LiveChargingData.fromJson(json['live'] as Map<String, dynamic>),
    );
  }
}

class LiveChargingData {
  final bool isLive;
  final bool isPaused;
  final int chargePercent;
  final double power;
  final String? powerLabel;
  final double energyDelivered;
  final String progressLabel;

  LiveChargingData({
    required this.isLive,
    required this.isPaused,
    required this.chargePercent,
    required this.power,
    this.powerLabel,
    required this.energyDelivered,
    required this.progressLabel,
  });

  factory LiveChargingData.fromJson(Map<String, dynamic> json) {
    return LiveChargingData(
      isLive: json['isLive'] as bool,
      isPaused: json['isPaused'] as bool,
      chargePercent: json['chargePercent'] as int,
      power: (json['power'] as num).toDouble(),
      powerLabel: json['powerLabel'] as String?,
      energyDelivered: (json['energyDelivered'] as num).toDouble(),
      progressLabel: json['progressLabel'] as String,
    );
  }
}
```


### services/vehicle_service.dart
```dart
import '../core/api/api_client.dart';
import '../models/vehicle_model.dart';

class VehicleService {
  final ApiClient _apiClient;

  VehicleService(this._apiClient);

  /// Save Vehicle (Enter Vehicle Information screen)
  Future<SaveVehicleResponse> saveVehicle({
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
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/vehicles',
      body: {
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
      },
    );

    return SaveVehicleResponse.fromJson(response);
  }

  /// Get User Vehicles
  Future<List<Vehicle>> getUserVehicles(String userId) async {
    final response = await _apiClient.get<List<dynamic>>(
      endpoint: '/vehicles/$userId',
    );

    return response
        .map((e) => Vehicle.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Get Vehicle by ID
  Future<Vehicle> getVehicleById(String vehicleId) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/vehicles/item/$vehicleId',
    );

    return Vehicle.fromJson(response);
  }

  /// Update Vehicle
  Future<Vehicle> updateVehicle({
    required String vehicleId,
    String? ownerName,
    String? vehicleNumber,
    String? brand,
    String? vehicleType,
    String? model,
    String? chargingType,
    String? batteryCapacity,
    double? range,
    String? image,
    String? description,
    String? status,
  }) async {
    final response = await _apiClient.put<Map<String, dynamic>>(
      endpoint: '/vehicles/$vehicleId',
      body: {
        if (ownerName != null) 'ownerName': ownerName,
        if (vehicleNumber != null) 'vehicleNumber': vehicleNumber,
        if (brand != null) 'brand': brand,
        if (vehicleType != null) 'vehicleType': vehicleType,
        if (model != null) 'model': model,
        if (chargingType != null) 'chargingType': chargingType,
        if (batteryCapacity != null) 'batteryCapacity': batteryCapacity,
        if (range != null) 'range': range,
        if (image != null) 'image': image,
        if (description != null) 'description': description,
        if (status != null) 'status': status,
      },
    );

    return Vehicle.fromJson(response);
  }

  /// Delete Vehicle
  Future<String> deleteVehicle(String vehicleId) async {
    final response = await _apiClient.delete<Map<String, dynamic>>(
      endpoint: '/vehicles/$vehicleId',
    );

    return response['message'] as String;
  }

  // Reference Data APIs for dropdowns

  /// Get States List
  Future<List<String>> getStates() async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/reference/states',
    );

    return (response['states'] as List<dynamic>).cast<String>();
  }

  /// Get Cities by State
  Future<List<String>> getCities(String state) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/reference/cities',
      queryParams: {'state': state},
    );

    return (response['cities'] as List<dynamic>).cast<String>();
  }

  /// Get Vehicle Brands
  Future<List<String>> getVehicleBrands() async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/reference/vehicle-brands',
    );

    return (response['brands'] as List<dynamic>).cast<String>();
  }

  /// Get Vehicle Models by Brand
  Future<List<String>> getVehicleModels(String brand) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/reference/vehicle-models',
      queryParams: {'brand': brand},
    );

    return (response['models'] as List<dynamic>).cast<String>();
  }

  /// Get Vehicle Types
  Future<List<String>> getVehicleTypes() async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/reference/vehicle-types',
    );

    return (response['vehicleTypes'] as List<dynamic>).cast<String>();
  }

  /// Get Charging Types
  Future<List<String>> getChargingTypes() async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/reference/charging-types',
    );

    return (response['chargingTypes'] as List<dynamic>).cast<String>();
  }

  /// Get Battery Capacities
  Future<List<String>> getBatteryCapacities() async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/reference/battery-capacities',
    );

    return (response['batteryCapacities'] as List<dynamic>).cast<String>();
  }
}

class SaveVehicleResponse {
  final String message;
  final Vehicle vehicle;

  SaveVehicleResponse({
    required this.message,
    required this.vehicle,
  });

  factory SaveVehicleResponse.fromJson(Map<String, dynamic> json) {
    return SaveVehicleResponse(
      message: json['message'] as String,
      vehicle: Vehicle.fromJson(json['vehicle'] as Map<String, dynamic>),
    );
  }
}
```

### services/wallet_service.dart
```dart
import '../core/api/api_client.dart';
import '../models/wallet_transaction_model.dart';

class WalletService {
  final ApiClient _apiClient;

  WalletService(this._apiClient);

  /// Get Wallet Balance & Transactions
  Future<WalletResponse> getWallet(String userId) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/wallet/$userId',
    );

    return WalletResponse.fromJson(response);
  }

  /// Add Money to Wallet
  Future<AddWalletResponse> addToWallet({
    required String userId,
    required double amount,
    String? description,
  }) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/wallet/add',
      body: {
        'userId': userId,
        'amount': amount,
        if (description != null) 'description': description,
      },
    );

    return AddWalletResponse.fromJson(response);
  }
}

class WalletResponse {
  final double walletBalance;
  final List<WalletTransaction> transactions;

  WalletResponse({
    required this.walletBalance,
    required this.transactions,
  });

  factory WalletResponse.fromJson(Map<String, dynamic> json) {
    return WalletResponse(
      walletBalance: (json['walletBalance'] as num).toDouble(),
      transactions: (json['transactions'] as List<dynamic>)
          .map((e) => WalletTransaction.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class AddWalletResponse {
  final String message;
  final double walletBalance;

  AddWalletResponse({
    required this.message,
    required this.walletBalance,
  });

  factory AddWalletResponse.fromJson(Map<String, dynamic> json) {
    return AddWalletResponse(
      message: json['message'] as String,
      walletBalance: (json['walletBalance'] as num).toDouble(),
    );
  }
}
```

### services/invoice_service.dart
```dart
import '../core/api/api_client.dart';
import '../models/invoice_model.dart';

class InvoiceService {
  final ApiClient _apiClient;

  InvoiceService(this._apiClient);

  /// Get User Invoices
  Future<List<Invoice>> getUserInvoices(String userId) async {
    final response = await _apiClient.get<List<dynamic>>(
      endpoint: '/invoices/$userId',
    );

    return response
        .map((e) => Invoice.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Get Booking Invoice (Download Invoice Screen)
  Future<Invoice> getBookingInvoice(String bookingId) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/invoices/booking/$bookingId',
    );

    return Invoice.fromJson(response);
  }
}
```

### services/rating_service.dart
```dart
import '../core/api/api_client.dart';
import '../models/rating_model.dart';

class RatingService {
  final ApiClient _apiClient;

  RatingService(this._apiClient);

  /// Rate Station
  Future<RateStationResponse> rateStation({
    required String userId,
    required String stationId,
    required int rating, // 1-5
    String? bookingId,
    String? comment,
  }) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/ratings',
      body: {
        'userId': userId,
        'stationId': stationId,
        'rating': rating,
        if (bookingId != null) 'bookingId': bookingId,
        if (comment != null) 'comment': comment,
      },
    );

    return RateStationResponse.fromJson(response);
  }

  /// Get Station Ratings
  Future<StationRatingsResponse> getStationRatings(String stationId) async {
    final response = await _apiClient.get<Map<String, dynamic>>(
      endpoint: '/ratings/station/$stationId',
    );

    return StationRatingsResponse.fromJson(response);
  }
}

class RateStationResponse {
  final String message;
  final Rating rating;
  final double stationRating;

  RateStationResponse({
    required this.message,
    required this.rating,
    required this.stationRating,
  });

  factory RateStationResponse.fromJson(Map<String, dynamic> json) {
    return RateStationResponse(
      message: json['message'] as String,
      rating: Rating.fromJson(json['rating'] as Map<String, dynamic>),
      stationRating: (json['stationRating'] as num).toDouble(),
    );
  }
}

class StationRatingsResponse {
  final String stationId;
  final double average;
  final int count;
  final List<Rating> ratings;

  StationRatingsResponse({
    required this.stationId,
    required this.average,
    required this.count,
    required this.ratings,
  });

  factory StationRatingsResponse.fromJson(Map<String, dynamic> json) {
    return StationRatingsResponse(
      stationId: json['stationId'] as String,
      average: (json['average'] as num).toDouble(),
      count: json['count'] as int,
      ratings: (json['ratings'] as List<dynamic>)
          .map((e) => Rating.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}
```

### services/favourite_service.dart
```dart
import '../core/api/api_client.dart';
import '../models/station_model.dart';
import '../models/favourite_model.dart';

class FavouriteService {
  final ApiClient _apiClient;

  FavouriteService(this._apiClient);

  /// Get User Favourites
  Future<List<Station>> getFavourites(String userId) async {
    final response = await _apiClient.get<List<dynamic>>(
      endpoint: '/favourites/$userId',
    );

    return response
        .map((e) => Station.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Add to Favourites
  Future<AddFavouriteResponse> addFavourite({
    required String userId,
    required String stationId,
  }) async {
    final response = await _apiClient.post<Map<String, dynamic>>(
      endpoint: '/favourites',
      body: {
        'userId': userId,
        'stationId': stationId,
      },
    );

    return AddFavouriteResponse.fromJson(response);
  }

  /// Remove from Favourites
  Future<String> removeFavourite(String favouriteId) async {
    final response = await _apiClient.delete<Map<String, dynamic>>(
      endpoint: '/favourites/$favouriteId',
    );

    return response['message'] as String;
  }
}

class AddFavouriteResponse {
  final String message;
  final Favourite favourite;

  AddFavouriteResponse({
    required this.message,
    required this.favourite,
  });

  factory AddFavouriteResponse.fromJson(Map<String, dynamic> json) {
    return AddFavouriteResponse(
      message: json['message'] as String,
      favourite: Favourite.fromJson(json['favourite'] as Map<String, dynamic>),
    );
  }
}
```

---

## 5. Error Handling

### core/utils/error_handler.dart
```dart
import 'package:flutter/material.dart';
import '../api/api_exception.dart';

class ErrorHandler {
  static void showError(BuildContext context, dynamic error) {
    String message = 'An error occurred';

    if (error is ApiException) {
      message = error.message;
      
      // Handle specific status codes
      if (error.statusCode == 401) {
        // Redirect to login
        Navigator.of(context).pushReplacementNamed('/login');
        return;
      }
    } else {
      message = error.toString();
    }

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: Colors.red,
        duration: const Duration(seconds: 3),
      ),
    );
  }

  static String getErrorMessage(dynamic error) {
    if (error is ApiException) {
      return error.message;
    }
    return 'An unexpected error occurred';
  }
}
```

---

## 6. State Management (Using Riverpod)

### providers/auth_provider.dart
```dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/user_model.dart';
import '../services/auth_service.dart';
import '../core/api/api_client.dart';

final apiClientProvider = Provider<ApiClient>((ref) {
  return ApiClient();
});

final authServiceProvider = Provider<AuthService>((ref) {
  return AuthService(ref.read(apiClientProvider));
});

final currentUserProvider = StateNotifierProvider<CurrentUserNotifier, User?>((ref) {
  return CurrentUserNotifier(ref.read(authServiceProvider));
});

class CurrentUserNotifier extends StateNotifier<User?> {
  final AuthService _authService;

  CurrentUserNotifier(this._authService) : super(null);

  Future<void> login(String email, String password) async {
    final user = await _authService.login(email: email, password: password);
    state = user;
  }

  Future<void> register({
    required String fullName,
    required String phone,
    String? email,
    String? password,
  }) async {
    final user = await _authService.registerIndividual(
      fullName: fullName,
      phone: phone,
      email: email,
      password: password,
    );
    state = user;
  }

  Future<void> loadProfile(String userId) async {
    final user = await _authService.getProfile(userId);
    state = user;
  }

  void logout() {
    state = null;
  }
}
```


---

## 7. Usage Examples

### Example 1: Registration Flow (Enter Basic Details Screen)

```dart
class RegistrationScreen extends ConsumerStatefulWidget {
  const RegistrationScreen({Key? key}) : super(key: key);

  @override
  ConsumerState<RegistrationScreen> createState() => _RegistrationScreenState();
}

class _RegistrationScreenState extends ConsumerState<RegistrationScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _phoneController = TextEditingController();
  String _selectedState = '';
  String _selectedCity = '';
  bool _isLoading = false;

  Future<void> _handleRegister() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() => _isLoading = true);

    try {
      final authService = ref.read(authServiceProvider);
      final user = await authService.registerIndividual(
        fullName: _nameController.text.trim(),
        phone: _phoneController.text.trim(),
        state: _selectedState,
        city: _selectedCity,
      );

      if (!mounted) return;

      // Navigate to OTP verification screen
      Navigator.pushReplacementNamed(
        context,
        '/verify-otp',
        arguments: {'mobile': _phoneController.text.trim()},
      );
    } on ApiException catch (e) {
      ErrorHandler.showError(context, e);
    } finally {
      setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Enter Basic Details')),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextFormField(
              controller: _nameController,
              decoration: const InputDecoration(labelText: 'Full Name *'),
              validator: (value) {
                if (value == null || value.trim().isEmpty) {
                  return 'Please enter your full name';
                }
                return null;
              },
            ),
            const SizedBox(height: 16),
            TextFormField(
              controller: _phoneController,
              decoration: const InputDecoration(labelText: 'Phone Number *'),
              keyboardType: TextInputType.phone,
              validator: (value) {
                if (value == null || value.trim().length < 10) {
                  return 'Please enter a valid phone number';
                }
                return null;
              },
            ),
            const SizedBox(height: 24),
            ElevatedButton(
              onPressed: _isLoading ? null : _handleRegister,
              child: _isLoading
                  ? const CircularProgressIndicator()
                  : const Text('Continue'),
            ),
          ],
        ),
      ),
    );
  }
}
```

### Example 2: Home Screen with Nearby Stations

```dart
class HomeScreen extends ConsumerWidget {
  const HomeScreen({Key? key}) : super(key: key);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final currentUser = ref.watch(currentUserProvider);
    
    return Scaffold(
      body: FutureBuilder<HomeResponse>(
        future: ref.read(homeServiceProvider).getHomeData(currentUser!.id),
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }

          if (snapshot.hasError) {
            return Center(
              child: Text('Error: ${ErrorHandler.getErrorMessage(snapshot.error)}'),
            );
          }

          final home = snapshot.data!;
          
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              // Live Charging Widget
              if (home.liveBooking != null)
                _LiveChargingWidget(booking: home.liveBooking!),
              
              // Promo Banner
              if (home.promo != null)
                _PromoBanner(offer: home.promo!),
              
              // Nearby Stations
              const SizedBox(height: 24),
              const Text(
                'Nearby Charging Stations',
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 16),
              ...home.nearbyStations.map((station) => 
                _StationCard(station: station),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _StationCard extends StatelessWidget {
  final Station station;

  const _StationCard({required this.station});

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 16),
      child: ListTile(
        leading: station.image != null
            ? Image.network(station.image!, width: 60, height: 60, fit: BoxFit.cover)
            : const Icon(Icons.ev_station, size: 60),
        title: Text(station.name),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (station.fullAddress != null) Text(station.fullAddress!),
            const SizedBox(height: 4),
            Row(
              children: [
                Icon(Icons.star, size: 16, color: Colors.amber),
                Text(' ${station.rating.toStringAsFixed(1)}'),
                const SizedBox(width: 16),
                Text('${station.priceLabel}'),
                const SizedBox(width: 16),
                if (station.distanceLabel != null)
                  Text(station.distanceLabel!),
              ],
            ),
            Text(
              station.availabilityLabel ?? '',
              style: TextStyle(
                color: station.availableChargers > 0 ? Colors.green : Colors.red,
              ),
            ),
          ],
        ),
        onTap: () {
          Navigator.pushNamed(
            context,
            '/station-detail',
            arguments: station.id,
          );
        },
      ),
    );
  }
}
```

### Example 3: Create Booking Flow

```dart
class BookingConfirmationScreen extends ConsumerStatefulWidget {
  final String stationId;
  final String chargerId;

  const BookingConfirmationScreen({
    Key? key,
    required this.stationId,
    required this.chargerId,
  }) : super(key: key);

  @override
  ConsumerState<BookingConfirmationScreen> createState() =>
      _BookingConfirmationScreenState();
}

class _BookingConfirmationScreenState
    extends ConsumerState<BookingConfirmationScreen> {
  DateTime? _selectedDate;
  String? _selectedSlot;
  String? _selectedVehicleId;
  int _estimatedStay = 60; // minutes
  bool _isLoading = false;

  Future<void> _handleConfirmBooking() async {
    if (_selectedDate == null || _selectedSlot == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select date and time')),
      );
      return;
    }

    setState(() => _isLoading = true);

    try {
      final currentUser = ref.read(currentUserProvider);
      final bookingService = ref.read(bookingServiceProvider);

      // Combine date and slot into ISO 8601 string
      final startTime = DateTime(
        _selectedDate!.year,
        _selectedDate!.month,
        _selectedDate!.day,
        int.parse(_selectedSlot!.split(':')[0]),
      ).toIso8601String();

      final response = await bookingService.createBooking(
        userId: currentUser!.id,
        stationId: widget.stationId,
        chargerId: widget.chargerId,
        startTime: startTime,
        vehicleId: _selectedVehicleId,
        estimatedStayMinutes: _estimatedStay,
      );

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(response.message)),
      );

      Navigator.pushReplacementNamed(
        context,
        '/bookings',
        arguments: {'tab': 'upcoming'},
      );
    } on ApiException catch (e) {
      if (e.statusCode == 400 && e.message.contains('not available')) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('This charger is currently unavailable. Please select another time slot.'),
            backgroundColor: Colors.red,
          ),
        );
      } else {
        ErrorHandler.showError(context, e);
      }
    } finally {
      setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Confirm Booking')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // Date Selector
          _DateSelector(
            selectedDate: _selectedDate,
            onDateSelected: (date) => setState(() => _selectedDate = date),
          ),
          
          // Time Slot Selector
          if (_selectedDate != null)
            _TimeSlotSelector(
              stationId: widget.stationId,
              chargerId: widget.chargerId,
              date: _selectedDate!,
              onSlotSelected: (slot) => setState(() => _selectedSlot = slot),
            ),
          
          // Vehicle Selector
          _VehicleSelector(
            userId: ref.read(currentUserProvider)!.id,
            onVehicleSelected: (vehicleId) =>
                setState(() => _selectedVehicleId = vehicleId),
          ),
          
          // Estimated Stay Duration
          _StayDurationSelector(
            duration: _estimatedStay,
            onChanged: (duration) => setState(() => _estimatedStay = duration),
          ),
          
          const SizedBox(height: 24),
          ElevatedButton(
            onPressed: _isLoading ? null : _handleConfirmBooking,
            style: ElevatedButton.styleFrom(
              padding: const EdgeInsets.symmetric(vertical: 16),
            ),
            child: _isLoading
                ? const CircularProgressIndicator(color: Colors.white)
                : const Text('Confirm Booking', style: TextStyle(fontSize: 18)),
          ),
        ],
      ),
    );
  }
}
```

### Example 4: Live Charging Screen

```dart
class LiveChargingScreen extends ConsumerStatefulWidget {
  final String bookingId;

  const LiveChargingScreen({Key? key, required this.bookingId}) : super(key: key);

  @override
  ConsumerState<LiveChargingScreen> createState() => _LiveChargingScreenState();
}

class _LiveChargingScreenState extends ConsumerState<LiveChargingScreen> {
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    // Auto-refresh every 5 seconds
    _refreshTimer = Timer.periodic(const Duration(seconds: 5), (_) {
      setState(() {});
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _handlePause() async {
    try {
      final bookingService = ref.read(bookingServiceProvider);
      final message = await bookingService.pauseCharging(widget.bookingId);
      
      if (!mounted) return;
      
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message)),
      );
      setState(() {});
    } on ApiException catch (e) {
      ErrorHandler.showError(context, e);
    }
  }

  Future<void> _handleResume() async {
    try {
      final bookingService = ref.read(bookingServiceProvider);
      final message = await bookingService.resumeCharging(widget.bookingId);
      
      if (!mounted) return;
      
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message)),
      );
      setState(() {});
    } on ApiException catch (e) {
      ErrorHandler.showError(context, e);
    }
  }

  Future<void> _handleStop() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Stop Charging'),
        content: const Text('Are you sure you want to stop charging? Any unused amount will be refunded to your wallet.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Stop'),
          ),
        ],
      ),
    );

    if (confirmed != true) return;

    try {
      final bookingService = ref.read(bookingServiceProvider);
      final message = await bookingService.stopCharging(widget.bookingId);
      
      if (!mounted) return;
      
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message)),
      );
      
      Navigator.pushReplacementNamed(context, '/bookings');
    } on ApiException catch (e) {
      ErrorHandler.showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final bookingService = ref.read(bookingServiceProvider);
    
    return Scaffold(
      appBar: AppBar(title: const Text('Live Charging')),
      body: FutureBuilder<LiveChargingResponse>(
        future: bookingService.getLiveCharging(widget.bookingId),
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }

          if (snapshot.hasError) {
            return Center(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text('Error: ${ErrorHandler.getErrorMessage(snapshot.error)}'),
                  const SizedBox(height: 16),
                  ElevatedButton(
                    onPressed: () => setState(() {}),
                    child: const Text('Retry'),
                  ),
                ],
              ),
            );
          }

          final live = snapshot.data!.live;
          
          return Padding(
            padding: const EdgeInsets.all(16),
            children: [
              // Circular Progress Indicator
              Center(
                child: SizedBox(
                  width: 200,
                  height: 200,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      CircularProgressIndicator(
                        value: live.chargePercent / 100,
                        strokeWidth: 12,
                        backgroundColor: Colors.grey[300],
                        valueColor: const AlwaysStoppedAnimation<Color>(Colors.green),
                      ),
                      Center(
                        child: Text(
                          '${live.chargePercent}%',
                          style: const TextStyle(
                            fontSize: 48,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              
              const SizedBox(height: 32),
              
              // Charging Stats
              _StatRow(label: 'Power', value: live.powerLabel ?? '0 kW'),
              _StatRow(label: 'Energy Delivered', value: '${live.energyDelivered.toStringAsFixed(2)} kWh'),
              _StatRow(label: 'Status', value: live.isPaused ? 'Paused' : 'Charging'),
              
              const SizedBox(height: 32),
              
              // Control Buttons
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  if (!live.isPaused)
                    ElevatedButton.icon(
                      onPressed: _handlePause,
                      icon: const Icon(Icons.pause),
                      label: const Text('Pause'),
                    )
                  else
                    ElevatedButton.icon(
                      onPressed: _handleResume,
                      icon: const Icon(Icons.play_arrow),
                      label: const Text('Resume'),
                    ),
                  
                  ElevatedButton.icon(
                    onPressed: _handleStop,
                    icon: const Icon(Icons.stop),
                    label: const Text('Stop'),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: Colors.red,
                    ),
                  ),
                ],
              ),
            ],
          );
        },
      ),
    );
  }
}

class _StatRow extends StatelessWidget {
  final String label;
  final String value;

  const _StatRow({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(fontSize: 16)),
          Text(
            value,
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
          ),
        ],
      ),
    );
  }
}
```

---

## 8. Best Practices

### 1. **Token Management**
```dart
// Always refresh token on app startup
class MyApp extends ConsumerWidget {
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return FutureBuilder(
      future: ref.read(apiClientProvider).init(),
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const CircularProgressIndicator();
        }
        return MaterialApp(...);
      },
    );
  }
}
```

### 2. **Error Handling**
```dart
// Always wrap API calls in try-catch
try {
  final result = await service.someMethod();
} on ApiException catch (e) {
  // Handle API errors
  if (e.statusCode == 401) {
    // Redirect to login
  } else if (e.statusCode == 404) {
    // Show not found message
  } else {
    // Show generic error
  }
} on SocketException {
  // Handle no internet
} catch (e) {
  // Handle other errors
}
```

### 3. **Loading States**
```dart
// Always show loading indicators
bool _isLoading = false;

Future<void> _loadData() async {
  setState(() => _isLoading = true);
  try {
    await fetchData();
  } finally {
    setState(() => _isLoading = false);
  }
}
```

### 4. **Offline Support**
```dart
// Cache important data locally
final prefs = await SharedPreferences.getInstance();
await prefs.setString('cached_user', jsonEncode(user.toJson()));
```

---

## 9. Testing

### Unit Test Example
```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/mockito.dart';

void main() {
  group('BookingService', () {
    late MockApiClient mockApiClient;
    late BookingService bookingService;

    setUp(() {
      mockApiClient = MockApiClient();
      bookingService = BookingService(mockApiClient);
    });

    test('createBooking returns booking on success', () async {
      when(mockApiClient.post<Map<String, dynamic>>(
        endpoint: any,
        body: any,
      )).thenAnswer((_) async => {
        'message': 'Booking confirmed',
        'booking': {'id': 'booking-1', 'userId': 'user-1'},
      });

      final response = await bookingService.createBooking(
        userId: 'user-1',
        stationId: 'station-1',
        chargerId: 'charger-1',
        startTime: DateTime.now().toIso8601String(),
      );

      expect(response.message, 'Booking confirmed');
      expect(response.booking.id, 'booking-1');
    });

    test('createBooking throws ApiException on charger unavailable', () async {
      when(mockApiClient.post<Map<String, dynamic>>(
        endpoint: any,
        body: any,
      )).thenThrow(ApiException(
        message: 'Charger not available',
        statusCode: 400,
      ));

      expect(
        () => bookingService.createBooking(
          userId: 'user-1',
          stationId: 'station-1',
          chargerId: 'charger-1',
          startTime: DateTime.now().toIso8601String(),
        ),
        throwsA(isA<ApiException>()),
      );
    });
  });
}
```

---

## 10. Common Pitfalls & Solutions

### Issue 1: Token Expiry
```dart
// Solution: Implement token refresh logic
class ApiClient {
  Future<T> request<T>(...) async {
    try {
      return await _makeRequest();
    } on ApiException catch (e) {
      if (e.statusCode == 401) {
        // Refresh token
        await _refreshToken();
        // Retry request
        return await _makeRequest();
      }
      rethrow;
    }
  }
}
```

### Issue 2: Race Conditions in Concurrent Bookings
```dart
// Solution: Implement optimistic locking
final response = await bookingService.createBooking(...);
// Server returns 409 if slot is already taken
if (response.statusCode == 409) {
  // Show "slot taken" message
  // Fetch updated slots
}
```

### Issue 3: Large Image Uploads
```dart
// Solution: Compress images before upload
import 'package:flutter_image_compress/flutter_image_compress.dart';

final compressed = await FlutterImageCompress.compressWithFile(
  file.absolute.path,
  minWidth: 1024,
  minHeight: 1024,
  quality: 85,
);
```

---

## Support & Contact

For API issues or questions:
- API Documentation: `https://your-domain.com/api-docs`
- Support Email: `support@your-domain.com`
- GitHub Issues: `https://github.com/your-org/ev-app/issues`

---

**Last Updated:** June 18, 2026
**API Version:** 2.0.0
