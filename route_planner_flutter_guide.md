# Route Planner Flow — Flutter API Implementation Guide

This guide covers the backend APIs that power the **Route Planner Flow** screens of the EV
consumer app, and shows how to call them from Flutter (models, an API client, and screen
wiring).

All three endpoints live in the EV app module (`/data/ev/...`) and return plain JSON.

| # | Screen | Method | Endpoint |
|:--|:--|:--|:--|
| 1 | Filter Bottom Sheet ("Find Charging Stations") | — | UI only (navigation choice) |
| 2 | Route Planner – Enter location (autocomplete) | `GET` | `/data/ev/places/search` |
| 3 | Route Planner – Map + stations along route | `POST` | `/data/ev/route/plan` |
| 4 | Route Planner – "Recommended Route" sheet | `POST` | `/data/ev/route/plan` (same call) |
| 5 | Nearby EV Station (filter chips) | `GET` | `/data/ev/stations/nearby` |

> **Base URL:** `http://<SERVER_IP>:8080`
> **Swagger UI:** `http://<SERVER_IP>:8080/docs`

Screens 3 and 4 are served by a **single** `route/plan` call — the map uses
`stationsAlongRoute` + `route`, and the bottom sheet uses `route` + `energy` +
`recommendedStops`.

---

## 1. Nearby EV Stations — `GET /data/ev/stations/nearby`

Backs the **Nearby EV Station** screen, including the filter chips
(All Station / Fast Charging / Available Now).

### Query parameters

| Param | Type | Required | Notes |
|:--|:--|:--|:--|
| `lat` | number | yes* | Current latitude (e.g. from device GPS). |
| `lng` | number | yes* | Current longitude. |
| `userId` | string | no | Fallback: use the lat/lng saved on the user profile when `lat`/`lng` are omitted. |
| `radius` | number | no | Only return stations within this many km. |
| `limit` | number | no | Cap the number of results. |
| `fastCharging` | bool | no | `true` → only fast-charging stations (the "Fast Charging" chip). |
| `availableOnly` | bool | no | `true` → only stations with at least one free charger ("Available Now"). |
| `connectorType` | string | no | Filter by connector, e.g. `CCS2`, `CHAdeMO` (substring match). |

\* Either `lat`+`lng` **or** a `userId` with a saved location is required.

### Example

```
GET /data/ev/stations/nearby?lat=28.5355&lng=77.3910&radius=25&fastCharging=true&availableOnly=true
```

### Response

```json
{
  "origin": { "lat": 28.5355, "lng": 77.391 },
  "filters": { "fastCharging": true, "availableOnly": true, "connectorType": null },
  "count": 2,
  "stations": [
    {
      "id": "st_001",
      "name": "EVolt Charging Station",
      "address": "Block C, Sector 62",
      "city": "Noida",
      "state": "Uttar Pradesh",
      "pincode": "201309",
      "fullAddress": "Block C, Sector 62, Noida, 201309",
      "lat": 28.6271,
      "lng": 77.3725,
      "image": "https://...",
      "rating": 4.6,
      "reviewCount": 128,
      "pricePerUnit": 10.98,
      "currency": "INR",
      "priceLabel": "₹10.98/Unit",
      "maxPower": 120,
      "powerLabel": "120 kW",
      "connectorTypes": ["CCS2", "CHAdeMO"],
      "isFastCharging": true,
      "availableChargers": 4,
      "totalChargers": 6,
      "availabilityLabel": "4/6 Available",
      "distanceKm": 5.2,
      "distanceLabel": "5.2 km",
      "status": "approved"
    }
  ]
}
```

`availabilityLabel` ("4/6 Available") and `distanceLabel` map directly to the card UI.

---

## 2. Place Search (autocomplete) — `GET /data/ev/places/search`

Backs the two **"Enter location"** fields on the Route Planner. Returns matching cities
(from an offline gazetteer) and approved stations, each with the coordinates you pass to
`route/plan`.

### Query parameters

| Param | Type | Required | Notes |
|:--|:--|:--|:--|
| `q` | string | yes | The text the user is typing, e.g. `Noida`, `Agra`. |
| `limit` | number | no | Max suggestions (default `8`). |

### Example

```
GET /data/ev/places/search?q=noida&limit=8
```

### Response

```json
{
  "query": "noida",
  "count": 3,
  "results": [
    { "type": "city", "label": "Noida, Uttar Pradesh", "city": "Noida", "state": "Uttar Pradesh", "lat": 28.5355, "lng": 77.391 },
    { "type": "city", "label": "Greater Noida, Uttar Pradesh", "city": "Greater Noida", "state": "Uttar Pradesh", "lat": 28.4744, "lng": 77.504 },
    { "type": "station", "label": "EVolt Charging Station", "sublabel": "Block C, Sector 62, Noida", "city": "Noida", "state": "Uttar Pradesh", "lat": 28.6271, "lng": 77.3725, "stationId": "st_001" }
  ]
}
```

`type` is either `city` or `station`. Use the `lat`/`lng` from the selected result as the
origin/destination for the route plan.

---

## 3. Route Planner — `POST /data/ev/route/plan`

Backs the Route Planner **map** (screen 3) and the **Recommended Route** bottom sheet
(screen 4) in one call.

Send `Content-Type: application/json`. Origin/destination may be **coordinates** OR
**place names** (names are resolved against the gazetteer + station list).

### Request body

| Field | Type | Required | Notes |
|:--|:--|:--|:--|
| `originLat`, `originLng` | number | one of* | Origin coordinates. |
| `origin` | string | one of* | Origin name, e.g. `"Noida Sector 62"`. |
| `destinationLat`, `destinationLng` | number | one of* | Destination coordinates. |
| `destination` | string | one of* | Destination name, e.g. `"Agra, Uttar Pradesh"`. |
| `fastCharging` | bool | no | Filter chip — only fast-charging stations. |
| `availableOnly` | bool | no | Filter chip — only stations with a free charger. |
| `connectorType` | string | no | Filter by connector substring. |
| `corridorKm` | number | no | How far off the route a station may sit (default `12`). |
| `rangeKm` | number | no | Vehicle full range (default `250`). |
| `consumptionKwhPerKm` | number | no | Energy use (default `0.2` ≈ 20 kWh/100 km). |
| `avgSpeedKmph` | number | no | Average trip speed for ETA (default `55`). |
| `reservePercent` | number | no | Battery buffer kept in reserve (default `15`). |
| `maxStops` | integer | no | Cap on recommended charging stops. |
| `vehicleId` | string | no | Derive `rangeKm` from a saved vehicle. |

\* For each endpoint, pass either the lat/lng pair or the name.

### Example request

```json
{
  "origin": "Noida Sector 62",
  "destination": "Agra, Uttar Pradesh",
  "rangeKm": 120,
  "fastCharging": false,
  "availableOnly": false
}
```

### Example response (trimmed)

```json
{
  "origin":      { "lat": 28.5355, "lng": 77.391, "label": "Noida Sector 62", "city": "Noida", "source": "gazetteer" },
  "destination": { "lat": 27.1767, "lng": 78.0081, "label": "Agra, Uttar Pradesh", "city": "Agra", "source": "gazetteer" },
  "route": {
    "summary": "Via Yamuna Expressway",
    "distanceKm": 185,
    "distanceText": "185 km",
    "straightLineKm": 156.78,
    "durationMinutes": 202,
    "durationText": "3h 22 min",
    "geometry": [ { "lat": 28.5355, "lng": 77.391 }, { "lat": 27.1767, "lng": 78.0081 } ],
    "geometryNote": "Straight-line approximation; overlay your maps SDK polyline for true road geometry."
  },
  "energy": {
    "estimatedEnergyKwh": 37,
    "estimatedEnergyText": "37kWh",
    "consumptionKwhPerKm": 0.2,
    "assumedRangeKm": 120
  },
  "filters": { "fastCharging": false, "availableOnly": false, "connectorType": null },
  "corridorKm": 12,
  "stationCount": 3,
  "stationsAlongRoute": [
    {
      "id": "st_010", "name": "ChargeZone", "city": "Mathura",
      "lat": 27.49, "lng": 77.67,
      "availableChargers": 3, "totalChargers": 4, "availabilityLabel": "3/4 Available",
      "maxPower": 60, "powerLabel": "60 kW", "isFastCharging": true,
      "connectorTypes": ["CCS2"],
      "distanceFromRouteKm": 1.2, "distanceFromRouteLabel": "1.2 km from route",
      "progress": 0.62, "distanceFromOriginKm": 115
    }
  ],
  "recommendedStops": {
    "count": 2,
    "countText": "2 Stops",
    "totalChargingMinutes": 40,
    "totalChargingText": "Total - 40 min",
    "stops": [
      {
        "stationId": "st_010", "name": "ChargeZone", "city": "Mathura",
        "lat": 27.49, "lng": 77.67,
        "offRouteKm": 1.2, "offRouteLabel": "1.2 km off Route",
        "distanceFromOriginKm": 115,
        "availableChargers": 3, "totalChargers": 4, "availabilityLabel": "3/4 Available",
        "maxPower": 60, "powerLabel": "60 kW", "isFastCharging": true,
        "energyToAddKwh": 20, "chargingMinutes": 20, "chargingLabel": "20 Min"
      }
    ]
  }
}
```

### UI field mapping

| UI element | JSON field |
|:--|:--|
| Map distance/time badge ("209 km · 3h 45m") | `route.distanceText` + `route.durationText` |
| "Via Yamuna Expressway" | `route.summary` |
| "Est. Energy Needed → 38kWh" | `energy.estimatedEnergyText` |
| "Suggested Charging Stops → 2 Stops" | `recommendedStops.countText` |
| "Charging Stops on Route → Total - 40 min" | `recommendedStops.totalChargingText` |
| Per-station "5.2 km from route" + "4/6 Available" | `stationsAlongRoute[].distanceFromRouteLabel` + `availabilityLabel` |
| Per-stop "1.2 km off Route" + "20 Min" | `recommendedStops.stops[].offRouteLabel` + `chargingLabel` |

> **Note:** The backend has no external maps/routing provider, so `route.geometry` is a
> straight line (origin → destination). Draw the real road polyline with your Maps SDK
> (Google Directions / Mapbox) and use this API for the charging logic and metrics.

---

## 4. Flutter implementation

### 4.1 Dependencies (`pubspec.yaml`)

```yaml
dependencies:
  http: ^1.2.0
```

### 4.2 API client

```dart
// lib/api/ev_api_client.dart
import 'dart:convert';
import 'package:http/http.dart' as http;

class EvApiClient {
  EvApiClient({required this.baseUrl, this.authToken});

  /// e.g. 'http://10.0.2.2:8080' on Android emulator, or your server IP.
  final String baseUrl;
  final String? authToken;

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (authToken != null) 'Authorization': 'Bearer $authToken',
      };

  Uri _uri(String path, [Map<String, dynamic>? query]) {
    final q = query?.map((k, v) => MapEntry(k, '$v'))
      ?..removeWhere((_, v) => v == 'null' || v.isEmpty);
    return Uri.parse('$baseUrl$path').replace(queryParameters: q);
  }

  Future<Map<String, dynamic>> _get(String path, [Map<String, dynamic>? query]) async {
    final res = await http.get(_uri(path, query), headers: _headers);
    return _decode(res);
  }

  Future<Map<String, dynamic>> _post(String path, Map<String, dynamic> body) async {
    final res = await http.post(_uri(path), headers: _headers, body: jsonEncode(body));
    return _decode(res);
  }

  Map<String, dynamic> _decode(http.Response res) {
    final json = res.body.isNotEmpty ? jsonDecode(res.body) : {};
    if (res.statusCode >= 400) {
      throw EvApiException(res.statusCode, (json is Map ? json['message'] : null) ?? 'Request failed');
    }
    return Map<String, dynamic>.from(json as Map);
  }

  // ---- Route Planner Flow endpoints ----

  Future<NearbyResult> getNearbyStations({
    required double lat,
    required double lng,
    double? radiusKm,
    int? limit,
    bool? fastCharging,
    bool? availableOnly,
    String? connectorType,
  }) async {
    final json = await _get('/data/ev/stations/nearby', {
      'lat': lat,
      'lng': lng,
      if (radiusKm != null) 'radius': radiusKm,
      if (limit != null) 'limit': limit,
      if (fastCharging != null) 'fastCharging': fastCharging,
      if (availableOnly != null) 'availableOnly': availableOnly,
      if (connectorType != null) 'connectorType': connectorType,
    });
    return NearbyResult.fromJson(json);
  }

  Future<List<PlaceResult>> searchPlaces(String query, {int limit = 8}) async {
    if (query.trim().isEmpty) return [];
    final json = await _get('/data/ev/places/search', {'q': query, 'limit': limit});
    return (json['results'] as List).map((e) => PlaceResult.fromJson(e)).toList();
  }

  Future<RoutePlan> planRoute(RoutePlanRequest request) async {
    final json = await _post('/data/ev/route/plan', request.toJson());
    return RoutePlan.fromJson(json);
  }
}

class EvApiException implements Exception {
  EvApiException(this.statusCode, this.message);
  final int statusCode;
  final String message;
  @override
  String toString() => 'EvApiException($statusCode): $message';
}
```

### 4.3 Models

```dart
// lib/api/models.dart

double? _toD(dynamic v) => v == null ? null : (v as num).toDouble();
int _toI(dynamic v) => v == null ? 0 : (v as num).toInt();

/// Shared station card used by nearby + stationsAlongRoute.
class StationCard {
  StationCard({
    required this.id,
    required this.name,
    this.address,
    this.city,
    this.state,
    this.lat,
    this.lng,
    this.image,
    this.rating = 0,
    this.pricePerUnit = 0,
    this.priceLabel,
    this.maxPower = 0,
    this.powerLabel,
    this.connectorTypes = const [],
    this.isFastCharging = false,
    this.availableChargers = 0,
    this.totalChargers = 0,
    this.availabilityLabel,
    this.distanceKm,
    this.distanceLabel,
    this.distanceFromRouteKm,
    this.distanceFromRouteLabel,
  });

  final String id;
  final String name;
  final String? address;
  final String? city;
  final String? state;
  final double? lat;
  final double? lng;
  final String? image;
  final double rating;
  final double pricePerUnit;
  final String? priceLabel;
  final double maxPower;
  final String? powerLabel;
  final List<String> connectorTypes;
  final bool isFastCharging;
  final int availableChargers;
  final int totalChargers;
  final String? availabilityLabel; // "4/6 Available"
  final double? distanceKm;
  final String? distanceLabel;
  final double? distanceFromRouteKm;     // route plan only
  final String? distanceFromRouteLabel;  // "5.2 km from route"

  factory StationCard.fromJson(Map<String, dynamic> j) => StationCard(
        id: j['id'] as String,
        name: j['name'] as String,
        address: j['address'] as String?,
        city: j['city'] as String?,
        state: j['state'] as String?,
        lat: _toD(j['lat']),
        lng: _toD(j['lng']),
        image: j['image'] as String?,
        rating: _toD(j['rating']) ?? 0,
        pricePerUnit: _toD(j['pricePerUnit']) ?? 0,
        priceLabel: j['priceLabel'] as String?,
        maxPower: _toD(j['maxPower']) ?? 0,
        powerLabel: j['powerLabel'] as String?,
        connectorTypes: (j['connectorTypes'] as List?)?.cast<String>() ?? const [],
        isFastCharging: j['isFastCharging'] == true,
        availableChargers: _toI(j['availableChargers']),
        totalChargers: _toI(j['totalChargers']),
        availabilityLabel: j['availabilityLabel'] as String?,
        distanceKm: _toD(j['distanceKm']),
        distanceLabel: j['distanceLabel'] as String?,
        distanceFromRouteKm: _toD(j['distanceFromRouteKm']),
        distanceFromRouteLabel: j['distanceFromRouteLabel'] as String?,
      );
}

class NearbyResult {
  NearbyResult({required this.count, required this.stations});
  final int count;
  final List<StationCard> stations;

  factory NearbyResult.fromJson(Map<String, dynamic> j) => NearbyResult(
        count: _toI(j['count']),
        stations: (j['stations'] as List).map((e) => StationCard.fromJson(e)).toList(),
      );
}

class PlaceResult {
  PlaceResult({
    required this.type,
    required this.label,
    this.sublabel,
    this.city,
    this.state,
    this.lat,
    this.lng,
    this.stationId,
  });

  final String type; // 'city' | 'station'
  final String label;
  final String? sublabel;
  final String? city;
  final String? state;
  final double? lat;
  final double? lng;
  final String? stationId;

  factory PlaceResult.fromJson(Map<String, dynamic> j) => PlaceResult(
        type: j['type'] as String,
        label: j['label'] as String,
        sublabel: j['sublabel'] as String?,
        city: j['city'] as String?,
        state: j['state'] as String?,
        lat: _toD(j['lat']),
        lng: _toD(j['lng']),
        stationId: j['stationId'] as String?,
      );
}

class RoutePlanRequest {
  RoutePlanRequest({
    this.origin,
    this.originLat,
    this.originLng,
    this.destination,
    this.destinationLat,
    this.destinationLng,
    this.fastCharging,
    this.availableOnly,
    this.connectorType,
    this.corridorKm,
    this.rangeKm,
    this.consumptionKwhPerKm,
    this.avgSpeedKmph,
    this.reservePercent,
    this.maxStops,
    this.vehicleId,
  });

  final String? origin;
  final double? originLat;
  final double? originLng;
  final String? destination;
  final double? destinationLat;
  final double? destinationLng;
  final bool? fastCharging;
  final bool? availableOnly;
  final String? connectorType;
  final double? corridorKm;
  final double? rangeKm;
  final double? consumptionKwhPerKm;
  final double? avgSpeedKmph;
  final double? reservePercent;
  final int? maxStops;
  final String? vehicleId;

  Map<String, dynamic> toJson() {
    final m = <String, dynamic>{
      'origin': origin,
      'originLat': originLat,
      'originLng': originLng,
      'destination': destination,
      'destinationLat': destinationLat,
      'destinationLng': destinationLng,
      'fastCharging': fastCharging,
      'availableOnly': availableOnly,
      'connectorType': connectorType,
      'corridorKm': corridorKm,
      'rangeKm': rangeKm,
      'consumptionKwhPerKm': consumptionKwhPerKm,
      'avgSpeedKmph': avgSpeedKmph,
      'reservePercent': reservePercent,
      'maxStops': maxStops,
      'vehicleId': vehicleId,
    };
    m.removeWhere((_, v) => v == null);
    return m;
  }
}

class LatLng {
  LatLng(this.lat, this.lng);
  final double lat;
  final double lng;
  factory LatLng.fromJson(Map<String, dynamic> j) =>
      LatLng(_toD(j['lat']) ?? 0, _toD(j['lng']) ?? 0);
}

class RouteEndpoint {
  RouteEndpoint({required this.lat, required this.lng, this.label, this.city});
  final double lat;
  final double lng;
  final String? label;
  final String? city;
  factory RouteEndpoint.fromJson(Map<String, dynamic> j) => RouteEndpoint(
        lat: _toD(j['lat']) ?? 0,
        lng: _toD(j['lng']) ?? 0,
        label: j['label'] as String?,
        city: j['city'] as String?,
      );
}

class RouteSummary {
  RouteSummary({
    required this.summary,
    required this.distanceKm,
    required this.distanceText,
    required this.durationMinutes,
    required this.durationText,
    required this.geometry,
  });
  final String summary;          // "Via Yamuna Expressway"
  final int distanceKm;
  final String distanceText;     // "185 km"
  final int durationMinutes;
  final String durationText;     // "3h 22 min"
  final List<LatLng> geometry;

  factory RouteSummary.fromJson(Map<String, dynamic> j) => RouteSummary(
        summary: j['summary'] as String,
        distanceKm: _toI(j['distanceKm']),
        distanceText: j['distanceText'] as String,
        durationMinutes: _toI(j['durationMinutes']),
        durationText: j['durationText'] as String,
        geometry: (j['geometry'] as List).map((e) => LatLng.fromJson(e)).toList(),
      );
}

class RouteEnergy {
  RouteEnergy({required this.estimatedEnergyKwh, required this.estimatedEnergyText});
  final int estimatedEnergyKwh;
  final String estimatedEnergyText; // "37kWh"
  factory RouteEnergy.fromJson(Map<String, dynamic> j) => RouteEnergy(
        estimatedEnergyKwh: _toI(j['estimatedEnergyKwh']),
        estimatedEnergyText: j['estimatedEnergyText'] as String,
      );
}

class ChargingStop {
  ChargingStop({
    required this.stationId,
    required this.name,
    this.city,
    this.lat,
    this.lng,
    required this.offRouteKm,
    required this.offRouteLabel,
    required this.availabilityLabel,
    required this.chargingMinutes,
    required this.chargingLabel,
    this.isFastCharging = false,
    this.powerLabel,
  });

  final String stationId;
  final String name;
  final String? city;
  final double? lat;
  final double? lng;
  final double offRouteKm;
  final String offRouteLabel;    // "1.2 km off Route"
  final String availabilityLabel;
  final int chargingMinutes;
  final String chargingLabel;    // "20 Min"
  final bool isFastCharging;
  final String? powerLabel;

  factory ChargingStop.fromJson(Map<String, dynamic> j) => ChargingStop(
        stationId: j['stationId'] as String,
        name: j['name'] as String,
        city: j['city'] as String?,
        lat: _toD(j['lat']),
        lng: _toD(j['lng']),
        offRouteKm: _toD(j['offRouteKm']) ?? 0,
        offRouteLabel: j['offRouteLabel'] as String,
        availabilityLabel: j['availabilityLabel'] as String? ?? '',
        chargingMinutes: _toI(j['chargingMinutes']),
        chargingLabel: j['chargingLabel'] as String,
        isFastCharging: j['isFastCharging'] == true,
        powerLabel: j['powerLabel'] as String?,
      );
}

class RecommendedStops {
  RecommendedStops({
    required this.count,
    required this.countText,
    required this.totalChargingMinutes,
    required this.totalChargingText,
    required this.stops,
  });
  final int count;
  final String countText;           // "2 Stops"
  final int totalChargingMinutes;
  final String totalChargingText;   // "Total - 40 min"
  final List<ChargingStop> stops;

  factory RecommendedStops.fromJson(Map<String, dynamic> j) => RecommendedStops(
        count: _toI(j['count']),
        countText: j['countText'] as String,
        totalChargingMinutes: _toI(j['totalChargingMinutes']),
        totalChargingText: j['totalChargingText'] as String,
        stops: (j['stops'] as List).map((e) => ChargingStop.fromJson(e)).toList(),
      );
}

class RoutePlan {
  RoutePlan({
    required this.origin,
    required this.destination,
    required this.route,
    required this.energy,
    required this.stationsAlongRoute,
    required this.recommendedStops,
  });

  final RouteEndpoint origin;
  final RouteEndpoint destination;
  final RouteSummary route;
  final RouteEnergy energy;
  final List<StationCard> stationsAlongRoute;
  final RecommendedStops recommendedStops;

  factory RoutePlan.fromJson(Map<String, dynamic> j) => RoutePlan(
        origin: RouteEndpoint.fromJson(j['origin']),
        destination: RouteEndpoint.fromJson(j['destination']),
        route: RouteSummary.fromJson(j['route']),
        energy: RouteEnergy.fromJson(j['energy']),
        stationsAlongRoute:
            (j['stationsAlongRoute'] as List).map((e) => StationCard.fromJson(e)).toList(),
        recommendedStops: RecommendedStops.fromJson(j['recommendedStops']),
      );
}
```

### 4.4 Screen wiring (example)

```dart
final api = EvApiClient(baseUrl: 'http://10.0.2.2:8080', authToken: myToken);

// Screen 2 — "Enter location" autocomplete (debounce the text field ~300ms).
final suggestions = await api.searchPlaces(textController.text);
// On tap, store the chosen PlaceResult's lat/lng as origin/destination.

// Screens 3 + 4 — plan the route once both endpoints are picked.
final plan = await api.planRoute(RoutePlanRequest(
  originLat: origin.lat, originLng: origin.lng,
  destinationLat: dest.lat, destinationLng: dest.lng,
  fastCharging: fastChip, availableOnly: availableChip,
));

// Map badge:        '${plan.route.distanceText} · ${plan.route.durationText}'
// "Via ...":        plan.route.summary
// Energy needed:    plan.energy.estimatedEnergyText
// Suggested stops:  plan.recommendedStops.countText
// Stops list:       plan.recommendedStops.stops  (offRouteLabel + chargingLabel)
// Map markers:      plan.stationsAlongRoute       (distanceFromRouteLabel + availabilityLabel)

// Screen 5 — Nearby with filter chips.
final nearby = await api.getNearbyStations(
  lat: pos.latitude, lng: pos.longitude,
  fastCharging: fastChip, availableOnly: availableChip,
);
```

---

## 5. Notes & caveats

- **Auth:** these endpoints follow the same auth model as the other `/data/...` APIs. Send
  the bearer token if your deployment requires it.
- **Android emulator:** use `10.0.2.2` to reach `localhost` on the host machine.
- **Coordinates vs names:** `route/plan` accepts either. Prefer coordinates from
  `places/search` results for accuracy; bare names fall back to a city-centre gazetteer.
- **Route geometry is straight-line.** There is no Directions provider on the backend, so
  draw the real road polyline with your Maps SDK and treat `route.distanceKm`/
  `durationMinutes` as estimates (straight-line × detour factor ÷ average speed).
- **Tuning the plan:** pass `rangeKm`, `consumptionKwhPerKm`, `reservePercent`, and
  `maxStops` (or a `vehicleId`) to control how many charging stops are suggested and the
  per-stop charging time.
- **Empty results:** stations need `lat`/`lng` and `status = approved` to appear. If
  `stationsAlongRoute` is empty, widen `corridorKm` or relax the filter chips.
```
