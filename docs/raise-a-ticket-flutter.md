# Raise a Ticket — Flutter Implementation Guide

A complete, production-oriented Flutter client for the EV-app **Raise a Ticket**
APIs. It mirrors the verified backend contract in
[`raise-a-ticket-api.md`](./raise-a-ticket-api.md).

Stack used here: plain `http` + a thin client + immutable models + a
`ChangeNotifier` controller. Swap in `dio`, Riverpod, or Bloc if you prefer —
the models and service layer stay the same.

## Contents
1. [Setup & dependencies](#1-setup--dependencies)
2. [Base URL (emulator gotcha)](#2-base-url-emulator-gotcha)
3. [Folder structure](#3-folder-structure)
4. [Error type](#4-error-type-apiexception)
5. [Models](#5-models)
6. [API client (low level)](#6-api-client-low-level)
7. [Support ticket service (endpoints)](#7-support-ticket-service-endpoints)
8. [Client-side validation](#8-client-side-validation)
9. [Form controller (state + double-submit)](#9-form-controller-state--double-submit)
10. [Wiring the UI](#10-wiring-the-ui)
11. [Attachment upload](#11-attachment-upload)
12. [Unit testing the service](#12-unit-testing-the-service)

---

## 1. Setup & dependencies

`pubspec.yaml`:

```yaml
dependencies:
  flutter:
    sdk: flutter
  http: ^1.2.0          # REST calls
  # optional, only if you do attachment uploads:
  image_picker: ^1.1.0
  http_parser: ^4.0.2

dev_dependencies:
  flutter_test:
    sdk: flutter
  mocktail: ^1.0.0      # service unit tests
```

```bash
flutter pub get
```

---

## 2. Base URL (emulator gotcha)

`localhost` inside an emulator does **not** point to your dev machine. Use the
right host per target:

| Target | Base URL |
|---|---|
| Android emulator | `http://10.0.2.2:8080` |
| iOS simulator | `http://localhost:8080` |
| Physical device | `http://<your-LAN-ip>:8080` |
| Production | `https://api.yourdomain.com` |

```dart
// lib/core/api_config.dart
import 'dart:io' show Platform;

class ApiConfig {
  ApiConfig._();

  static String get _host {
    // For real apps, prefer --dart-define=API_BASE=... over this switch.
    const fromEnv = String.fromEnvironment('API_BASE');
    if (fromEnv.isNotEmpty) return fromEnv;
    if (Platform.isAndroid) return 'http://10.0.2.2:8080';
    return 'http://localhost:8080';
  }

  static String get evBase => '$_host/data/ev';
  static const Duration timeout = Duration(seconds: 20);
}
```

Build with an explicit base when needed:
```bash
flutter run --dart-define=API_BASE=https://api.yourdomain.com
```

> Android cleartext HTTP: for local testing over `http://`, set
> `android:usesCleartextTraffic="true"` in `AndroidManifest.xml` (debug only).

---

## 3. Folder structure

```
lib/
  core/
    api_config.dart
    api_client.dart
    api_exception.dart
  features/support/
    models/
      ticket.dart
      ticket_message.dart
      station_option.dart
      charger_option.dart
      create_ticket_request.dart
    data/
      support_ticket_api.dart
    state/
      raise_ticket_controller.dart
    ui/
      raise_ticket_screen.dart
```

---

## 4. Error type (`ApiException`)

Every non-2xx response carries a JSON `message`. We surface it uniformly.

```dart
// lib/core/api_exception.dart
class ApiException implements Exception {
  final int statusCode;     // 0 = network/timeout/parse
  final String message;     // safe to show to the user
  final dynamic body;       // raw decoded body, for debugging

  ApiException(this.statusCode, this.message, [this.body]);

  bool get isValidation => statusCode == 400;
  bool get isNotFound => statusCode == 404;
  bool get isNetwork => statusCode == 0;
  bool get isServer => statusCode >= 500;

  @override
  String toString() => 'ApiException($statusCode): $message';
}
```

---

## 5. Models

### 5.1 `TicketMessage`

```dart
// lib/features/support/models/ticket_message.dart
class TicketMessage {
  final String sender;       // 'user' | 'agent'
  final String text;
  final DateTime? timestamp;

  const TicketMessage({required this.sender, required this.text, this.timestamp});

  factory TicketMessage.fromJson(Map<String, dynamic> json) => TicketMessage(
        sender: json['sender'] as String? ?? 'user',
        text: json['text'] as String? ?? '',
        timestamp: DateTime.tryParse(json['timestamp']?.toString() ?? ''),
      );
}
```

### 5.2 `Ticket`

```dart
// lib/features/support/models/ticket.dart
import 'ticket_message.dart';

class Ticket {
  final String id;
  final String userId;
  final String? subject;
  final String? category;
  final String? subCategory;
  final String? stationId;
  final String? chargerId;
  final String? transactionId;
  final String? description;
  final String? attachment;
  final String? contactEmail;
  final String? contactPhone;
  final String status;       // open | in_progress | closed
  final String priority;     // low | medium | high
  final List<TicketMessage> messages;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  const Ticket({
    required this.id,
    required this.userId,
    required this.status,
    required this.priority,
    required this.messages,
    this.subject,
    this.category,
    this.subCategory,
    this.stationId,
    this.chargerId,
    this.transactionId,
    this.description,
    this.attachment,
    this.contactEmail,
    this.contactPhone,
    this.createdAt,
    this.updatedAt,
  });

  factory Ticket.fromJson(Map<String, dynamic> json) => Ticket(
        id: json['id'] as String,
        userId: json['userId'] as String? ?? '',
        subject: json['subject'] as String?,
        category: json['category'] as String?,
        subCategory: json['subCategory'] as String?,
        stationId: json['stationId'] as String?,
        chargerId: json['chargerId'] as String?,
        transactionId: json['transactionId'] as String?,
        description: json['description'] as String?,
        attachment: json['attachment'] as String?,
        contactEmail: json['contactEmail'] as String?,
        contactPhone: json['contactPhone'] as String?,
        status: json['status'] as String? ?? 'open',
        priority: json['priority'] as String? ?? 'medium',
        messages: (json['messages'] as List<dynamic>? ?? [])
            .map((m) => TicketMessage.fromJson(m as Map<String, dynamic>))
            .toList(),
        createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? ''),
        updatedAt: DateTime.tryParse(json['updatedAt']?.toString() ?? ''),
      );
}
```

### 5.3 Dropdown options — `StationOption`, `ChargerOption`

```dart
// lib/features/support/models/station_option.dart
class StationOption {
  final String id;
  final String name;
  final String? city;
  final String? state;
  final int availableChargers;

  const StationOption({
    required this.id,
    required this.name,
    this.city,
    this.state,
    this.availableChargers = 0,
  });

  /// Matches the UI label, e.g. "Green Park Hub, Bengaluru, Karnataka".
  String get label => [name, city, state].where((s) => s != null && s!.isNotEmpty).join(', ');

  factory StationOption.fromJson(Map<String, dynamic> json) => StationOption(
        id: json['id'] as String,
        name: json['name'] as String? ?? 'Station',
        city: json['city'] as String?,
        state: json['state'] as String?,
        availableChargers: (json['availableChargers'] as num?)?.toInt() ?? 0,
      );
}
```

```dart
// lib/features/support/models/charger_option.dart
class ChargerOption {
  final String id;
  final String? type;     // AC | DC
  final num? power;       // kW

  const ChargerOption({required this.id, this.type, this.power});

  /// Matches the UI label, e.g. "DC fast Charger 60kW - CHG1007".
  String get label {
    final t = (type ?? '').isEmpty ? 'Charger' : '$type fast Charger';
    final p = power == null ? '' : '${power}kW ';
    return '$t $p- $id';
  }

  factory ChargerOption.fromJson(Map<String, dynamic> json) => ChargerOption(
        id: json['id'] as String,
        type: json['type'] as String?,
        power: json['power'] as num?,
      );
}
```

### 5.4 Request model — `CreateTicketRequest`

`toJson()` omits null optionals so the body stays clean.

```dart
// lib/features/support/models/create_ticket_request.dart
class CreateTicketRequest {
  final String userId;
  final String category;
  final String subCategory;
  final String stationId;
  final String description;
  final String? chargerId;
  final String? transactionId;
  final String? attachment;
  final String? contactEmail;
  final String? contactPhone;

  const CreateTicketRequest({
    required this.userId,
    required this.category,
    required this.subCategory,
    required this.stationId,
    required this.description,
    this.chargerId,
    this.transactionId,
    this.attachment,
    this.contactEmail,
    this.contactPhone,
  });

  Map<String, dynamic> toJson() {
    final map = <String, dynamic>{
      'userId': userId,
      'category': category,
      'subCategory': subCategory,
      'stationId': stationId,
      'description': description,
      'chargerId': chargerId,
      'transactionId': transactionId,
      'attachment': attachment,
      'contactEmail': contactEmail,
      'contactPhone': contactPhone,
    };
    map.removeWhere((_, v) => v == null || (v is String && v.isEmpty));
    return map;
  }
}
```

---

## 6. API client (low level)

Centralises JSON encoding, timeouts, and status→`ApiException` mapping.

```dart
// lib/core/api_client.dart
import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;
import 'api_config.dart';
import 'api_exception.dart';

class ApiClient {
  final http.Client _http;
  ApiClient([http.Client? client]) : _http = client ?? http.Client();

  Future<dynamic> get(String path, {Map<String, String>? query}) {
    final uri = Uri.parse('${ApiConfig.evBase}$path').replace(queryParameters: query);
    return _send(() => _http.get(uri, headers: _headers).timeout(ApiConfig.timeout));
  }

  Future<dynamic> post(String path, Object? body) {
    final uri = Uri.parse('${ApiConfig.evBase}$path');
    return _send(() => _http
        .post(uri, headers: _headers, body: jsonEncode(body ?? {}))
        .timeout(ApiConfig.timeout));
  }

  static const _headers = {'Content-Type': 'application/json'};

  Future<dynamic> _send(Future<http.Response> Function() run) async {
    http.Response res;
    try {
      res = await run();
    } on TimeoutException {
      throw ApiException(0, 'Request timed out. Check your connection and try again.');
    } catch (e) {
      throw ApiException(0, 'Network error. Please try again.', e);
    }

    dynamic decoded;
    if (res.body.isNotEmpty) {
      try {
        decoded = jsonDecode(res.body);
      } catch (_) {
        decoded = res.body;
      }
    }

    if (res.statusCode >= 200 && res.statusCode < 300) {
      return decoded;
    }

    final message = (decoded is Map && decoded['message'] != null)
        ? decoded['message'].toString()
        : 'Something went wrong (${res.statusCode}).';
    throw ApiException(res.statusCode, message, decoded);
  }

  void close() => _http.close();
}
```

---

## 7. Support ticket service (endpoints)

One typed method per endpoint, returning models.

```dart
// lib/features/support/data/support_ticket_api.dart
import '../../../core/api_client.dart';
import '../models/charger_option.dart';
import '../models/create_ticket_request.dart';
import '../models/station_option.dart';
import '../models/ticket.dart';

class SupportTicketApi {
  final ApiClient _client;
  SupportTicketApi(this._client);

  // ── Dropdowns ────────────────────────────────────────────────────────────

  /// GET /reference/ticket-categories
  Future<List<String>> getCategories() async {
    final json = await _client.get('/reference/ticket-categories');
    return (json['categories'] as List).map((e) => e.toString()).toList();
  }

  /// GET /reference/ticket-subcategories?category=...
  Future<List<String>> getSubCategories(String category) async {
    final json = await _client.get(
      '/reference/ticket-subcategories',
      query: {'category': category},
    );
    return (json['subCategories'] as List).map((e) => e.toString()).toList();
  }

  /// GET /stations
  Future<List<StationOption>> getStations() async {
    final json = await _client.get('/stations');
    return (json as List)
        .map((e) => StationOption.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// GET /stations/{stationId}/chargers (online chargers only)
  Future<List<ChargerOption>> getStationChargers(String stationId) async {
    final json = await _client.get('/stations/$stationId/chargers');
    return (json as List)
        .map((e) => ChargerOption.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  // ── Tickets ────────────────────────────────────────────────────────────────

  /// POST /support — returns the created ticket.
  Future<Ticket> createTicket(CreateTicketRequest request) async {
    final json = await _client.post('/support', request.toJson());
    return Ticket.fromJson(json['ticket'] as Map<String, dynamic>);
  }

  /// GET /support/{userId}
  Future<List<Ticket>> getUserTickets(String userId) async {
    final json = await _client.get('/support/$userId');
    return (json as List)
        .map((e) => Ticket.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// GET /support/item/{id}  (throws ApiException(404) if missing)
  Future<Ticket> getTicket(String id) async {
    final json = await _client.get('/support/item/$id');
    return Ticket.fromJson(json as Map<String, dynamic>);
  }

  /// POST /support/{id}/reply
  Future<Ticket> replyToTicket(String id, String message, {String sender = 'user'}) async {
    final json = await _client.post('/support/$id/reply', {
      'message': message,
      'sender': sender,
    });
    return Ticket.fromJson(json['ticket'] as Map<String, dynamic>);
  }
}
```

---

## 8. Client-side validation

Mirror the server rules so the user gets instant feedback (the server still
validates as the source of truth).

```dart
// lib/features/support/state/ticket_validators.dart
class TicketValidators {
  static String? category(String? v) =>
      (v == null || v.trim().isEmpty) ? 'Please select an issue category' : null;

  static String? subCategory(String? v) =>
      (v == null || v.trim().isEmpty) ? 'Please select a sub category' : null;

  static String? station(String? v) =>
      (v == null || v.trim().isEmpty) ? 'Please select a location / station' : null;

  static String? description(String? v) =>
      (v == null || v.trim().isEmpty) ? 'Please describe the issue' : null;

  static final _emailRe = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$');
  static String? email(String? v) {
    if (v == null || v.trim().isEmpty) return null; // optional
    return _emailRe.hasMatch(v.trim()) ? null : 'Enter a valid email';
  }
}
```

| Field | Rule (client + server) |
|---|---|
| category | required, non-empty |
| subCategory | required, non-empty |
| stationId | required, must exist server-side |
| description | required, non-empty (trim before send) |
| chargerId | optional; must belong to the station server-side |
| contactEmail | optional; valid email format |
| transactionId, attachment, contactPhone | optional, free text |

---

## 9. Form controller (state + double-submit)

`ChangeNotifier` keeps it dependency-free. Handles dependent dropdowns and
prevents duplicate submissions.

```dart
// lib/features/support/state/raise_ticket_controller.dart
import 'package:flutter/foundation.dart';
import '../../../core/api_exception.dart';
import '../data/support_ticket_api.dart';
import '../models/charger_option.dart';
import '../models/create_ticket_request.dart';
import '../models/station_option.dart';
import '../models/ticket.dart';

class RaiseTicketController extends ChangeNotifier {
  RaiseTicketController(this._api, this.userId);

  final SupportTicketApi _api;
  final String userId;

  // dropdown data
  List<String> categories = [];
  List<String> subCategories = [];
  List<StationOption> stations = [];
  List<ChargerOption> chargers = [];

  // selections / fields
  String? category, subCategory, stationId, chargerId;
  String description = '', transactionId = '', attachment = '';
  String contactEmail = '', contactPhone = '';

  bool loadingRefs = false;
  bool submitting = false;            // ← double-submit guard
  String? error;

  Future<void> init() async {
    loadingRefs = true;
    notifyListeners();
    try {
      final results = await Future.wait([_api.getCategories(), _api.getStations()]);
      categories = results[0] as List<String>;
      stations = results[1] as List<StationOption>;
    } on ApiException catch (e) {
      error = e.message;
    } finally {
      loadingRefs = false;
      notifyListeners();
    }
  }

  Future<void> onCategoryChanged(String? value) async {
    category = value;
    subCategory = null;          // reset dependent field
    subCategories = [];
    notifyListeners();
    if (value == null) return;
    try {
      subCategories = await _api.getSubCategories(value);
    } on ApiException catch (e) {
      error = e.message;
    }
    notifyListeners();
  }

  Future<void> onStationChanged(String? value) async {
    stationId = value;
    chargerId = null;            // reset dependent field
    chargers = [];
    notifyListeners();
    if (value == null) return;
    try {
      chargers = await _api.getStationChargers(value);
    } on ApiException catch (e) {
      error = e.message;
    }
    notifyListeners();
  }

  /// Returns the created ticket, or null if it failed (see [error]).
  Future<Ticket?> submit() async {
    if (submitting) return null;   // ignore rapid double taps
    submitting = true;
    error = null;
    notifyListeners();
    try {
      final ticket = await _api.createTicket(CreateTicketRequest(
        userId: userId,
        category: category!.trim(),
        subCategory: subCategory!.trim(),
        stationId: stationId!,
        description: description.trim(),
        chargerId: chargerId,
        transactionId: transactionId,
        attachment: attachment,
        contactEmail: contactEmail,
        contactPhone: contactPhone,
      ));
      return ticket;
    } on ApiException catch (e) {
      // Recover from stale dropdowns
      if (e.message.contains('Station not found')) {
        await _refreshStations();
      } else if (e.message.contains('Charger does not belong')) {
        if (stationId != null) chargers = await _api.getStationChargers(stationId!);
        chargerId = null;
      }
      error = e.message;
      return null;
    } finally {
      submitting = false;
      notifyListeners();
    }
  }

  Future<void> _refreshStations() async {
    try {
      stations = await _api.getStations();
      stationId = null;
    } catch (_) {/* keep prior list */}
  }
}
```

---

## 10. Wiring the UI

Minimal example with `provider`. (Add `provider: ^6.1.0` if you use it, or adapt
to your state lib.)

```dart
// lib/features/support/ui/raise_ticket_screen.dart
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../state/raise_ticket_controller.dart';
import '../state/ticket_validators.dart';

class RaiseTicketScreen extends StatelessWidget {
  const RaiseTicketScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.watch<RaiseTicketController>();

    return Scaffold(
      appBar: AppBar(title: const Text('Raise a Ticket')),
      body: c.loadingRefs
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Issue Category
                  DropdownButtonFormField<String>(
                    value: c.category,
                    decoration: const InputDecoration(labelText: 'Issue Category'),
                    items: c.categories
                        .map((e) => DropdownMenuItem(value: e, child: Text(e)))
                        .toList(),
                    onChanged: c.onCategoryChanged,
                  ),
                  // Sub Category (depends on category)
                  DropdownButtonFormField<String>(
                    value: c.subCategory,
                    decoration: const InputDecoration(labelText: 'Sub Category'),
                    items: c.subCategories
                        .map((e) => DropdownMenuItem(value: e, child: Text(e)))
                        .toList(),
                    onChanged: (v) => context.read<RaiseTicketController>()
                      ..subCategory = v
                      ..notifyListeners(),
                  ),
                  // Location / Station
                  DropdownButtonFormField<String>(
                    value: c.stationId,
                    decoration: const InputDecoration(labelText: 'Location / Station'),
                    items: c.stations
                        .map((s) => DropdownMenuItem(value: s.id, child: Text(s.label)))
                        .toList(),
                    onChanged: c.onStationChanged,
                  ),
                  // Charger (optional, depends on station)
                  DropdownButtonFormField<String>(
                    value: c.chargerId,
                    decoration: const InputDecoration(labelText: 'Charger (Optional)'),
                    items: c.chargers
                        .map((ch) => DropdownMenuItem(value: ch.id, child: Text(ch.label)))
                        .toList(),
                    onChanged: (v) => context.read<RaiseTicketController>()
                      ..chargerId = v
                      ..notifyListeners(),
                  ),
                  TextFormField(
                    decoration: const InputDecoration(labelText: 'Transaction Id (Optional)'),
                    onChanged: (v) => c.transactionId = v,
                  ),
                  TextFormField(
                    decoration: const InputDecoration(labelText: 'Description'),
                    maxLines: 4,
                    onChanged: (v) => c.description = v,
                  ),
                  const SizedBox(height: 12),
                  const Text('Preferred Contact Method'),
                  TextFormField(
                    decoration: const InputDecoration(labelText: 'Email'),
                    keyboardType: TextInputType.emailAddress,
                    onChanged: (v) => c.contactEmail = v,
                  ),
                  TextFormField(
                    decoration: const InputDecoration(labelText: 'Phone'),
                    keyboardType: TextInputType.phone,
                    onChanged: (v) => c.contactPhone = v,
                  ),
                  if (c.error != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: Text(c.error!, style: const TextStyle(color: Colors.red)),
                    ),
                  const SizedBox(height: 20),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton(
                      // disabled while submitting → double-submit guard
                      onPressed: c.submitting ? null : () => _onSubmit(context),
                      child: c.submitting
                          ? const SizedBox(
                              height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2))
                          : const Text('Submit Ticket'),
                    ),
                  ),
                ],
              ),
            ),
    );
  }

  Future<void> _onSubmit(BuildContext context) async {
    final c = context.read<RaiseTicketController>();

    // client-side validation first
    final err = TicketValidators.category(c.category) ??
        TicketValidators.subCategory(c.subCategory) ??
        TicketValidators.station(c.stationId) ??
        TicketValidators.description(c.description) ??
        TicketValidators.email(c.contactEmail);
    if (err != null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(err)));
      return;
    }

    final ticket = await c.submit();
    if (!context.mounted) return;
    if (ticket != null) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text('Ticket #${ticket.id} created')));
      Navigator.of(context).pop(ticket);
    }
    // on failure, c.error is already shown inline
  }
}
```

Provide the controller above the screen:

```dart
ChangeNotifierProvider(
  create: (_) => RaiseTicketController(
    SupportTicketApi(ApiClient()),
    currentUser.id,
  )..init(),
  child: const RaiseTicketScreen(),
);
```

---

## 11. Attachment upload

The API stores `attachment` as a **URL string**, not a file. Flow:

1. Pick the file (`image_picker` / a file picker), validate type & size client-side (JPG/PNG/PDF, ≤ 5 MB).
2. Upload it to your storage/CDN (or an upload endpoint) → get a URL back.
3. Pass that URL as `attachment` in `createTicket`.

```dart
// Example: validate before upload
const maxBytes = 5 * 1024 * 1024;
bool isAllowed(String path) {
  final p = path.toLowerCase();
  return p.endsWith('.jpg') || p.endsWith('.jpeg') || p.endsWith('.png') || p.endsWith('.pdf');
}
// if (bytes.length > maxBytes) -> show "File too large (max 5MB)"
// final url = await myUploader.upload(file);  // your storage
// controller.attachment = url;
```

If you don't have an upload destination yet, just leave `attachment` empty — it's optional.

---

## 12. Unit testing the service

Mock the `ApiClient` and assert the service maps responses and errors correctly.

```dart
// test/support_ticket_api_test.dart
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:your_app/core/api_client.dart';
import 'package:your_app/core/api_exception.dart';
import 'package:your_app/features/support/data/support_ticket_api.dart';
import 'package:your_app/features/support/models/create_ticket_request.dart';

class MockApiClient extends Mock implements ApiClient {}

void main() {
  late MockApiClient client;
  late SupportTicketApi api;

  setUp(() {
    client = MockApiClient();
    api = SupportTicketApi(client);
  });

  test('createTicket parses the returned ticket', () async {
    when(() => client.post('/support', any())).thenAnswer((_) async => {
          'message': 'Support ticket created',
          'ticket': {
            'id': 'abc',
            'userId': 'user-1',
            'category': 'Payment Issue',
            'subCategory': 'Refund not received',
            'stationId': 'st-1',
            'status': 'open',
            'priority': 'medium',
            'messages': [
              {'sender': 'user', 'text': 'hi', 'timestamp': '2026-06-18T10:00:00.000Z'}
            ],
          },
        });

    final ticket = await api.createTicket(const CreateTicketRequest(
      userId: 'user-1',
      category: 'Payment Issue',
      subCategory: 'Refund not received',
      stationId: 'st-1',
      description: 'hi',
    ));

    expect(ticket.id, 'abc');
    expect(ticket.status, 'open');
    expect(ticket.messages.single.text, 'hi');
  });

  test('surfaces server validation errors', () async {
    when(() => client.post('/support', any()))
        .thenThrow(ApiException(400, 'Station not found'));

    expect(
      () => api.createTicket(const CreateTicketRequest(
        userId: 'u', category: 'c', subCategory: 's', stationId: 'ghost', description: 'd',
      )),
      throwsA(isA<ApiException>().having((e) => e.statusCode, 'status', 400)),
    );
  });
}
```

---

## Quick reference

| Action | Method | Path |
|---|---|---|
| Categories | GET | `/data/ev/reference/ticket-categories` |
| Sub-categories | GET | `/data/ev/reference/ticket-subcategories?category=…` |
| Stations | GET | `/data/ev/stations` |
| Chargers | GET | `/data/ev/stations/{stationId}/chargers` |
| Create ticket | POST | `/data/ev/support` |
| User's tickets | GET | `/data/ev/support/{userId}` |
| Ticket detail | GET | `/data/ev/support/item/{id}` |
| Reply | POST | `/data/ev/support/{id}/reply` |

> Auth: these endpoints are currently public and take `userId` in the body.
> Once the backend gates them behind auth, add an `Authorization` header in
> `ApiClient._headers` and derive `userId` from the signed-in session.
