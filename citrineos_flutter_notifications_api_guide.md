# EV App Notifications API, Flutter Implementation Guide

This guide covers the **Notification** feature endpoints (the "Notification" screen) of the
CitrineOS EV driver app and how to consume them from a Flutter client.

All routes are served by the `EvAppNotificationApi` (Jakhar module) under the `/data/ev` prefix.

---

## 1. Conventions

| Item | Value |
| --- | --- |
| Base URL | `https://<your-citrineos-host>` (e.g. `http://10.0.2.2:8080` for Android emulator) |
| Path prefix | `/data/ev` |
| Content-Type | `application/json` |
| Auth | None enforced on these routes today. Send a bearer token anyway so you are ready when auth is added (see §6). |
| IDs | All ids are UUID strings. |
| Timestamps | ISO-8601 UTC strings (`createdAt`, `updatedAt`). |

> `:userId` is the logged-in EV user's id. Persist it after login and pass it on every call.

---

## 2. Notification types

The `type` field is an enum. Each type has a default title and an optional call-to-action
that maps to a screen, exactly matching the Notification screen mockups.

| `type` | Default title | `actionLabel` | Suggested target screen |
| --- | --- | --- | --- |
| `booking_confirmation` | Booking Confirmation | View Details | Booking detail |
| `charging_start` | Charging Start Alert | — | Live session |
| `charging_complete` | Charging Complete Alert | View Summary | Session summary |
| `payment_success` | Payment Success | View Invoice | Invoice |
| `booking_reminder` | Booking Reminder | — | Booking detail |
| `special_offer` | Special Offer | — | Offers |
| `general` | Notification | — | — |

`actionRef` carries the id the action targets (bookingId / transactionId / offerCode).

---

## 3. Endpoint reference

### 3.1 List notifications
`GET /data/ev/notifications/:userId`

Powers the Notification screen list. Returns newest-first, with an unread count and a
pre-grouped view (Today / Yesterday / date) so the client renders sections directly.

Query params (all optional):

| Param | Values | Meaning |
| --- | --- | --- |
| `filter` | `all` (default) \| `unread` | The "All / Unread" tab. |
| `type` | any enum value | Filter to a single type. |

**200 response**
```json
{
  "unreadCount": 3,
  "total": 5,
  "notifications": [
    {
      "id": "0e8c1f2a-...",
      "userId": "5b1a-...",
      "type": "booking_confirmation",
      "title": "Booking Confirmation",
      "message": "Your booking at Jakhar Power Point on 20 May 2026, 10:00 AM is Confirmed.",
      "isRead": false,
      "actionLabel": "View Details",
      "actionRef": "booking-123",
      "tenantId": null,
      "createdAt": "2026-06-18T04:31:00.000Z",
      "updatedAt": "2026-06-18T04:31:00.000Z",
      "dateGroup": "Today"
    }
  ],
  "groups": [
    { "label": "Today", "items": [ /* notifications */ ] },
    { "label": "Yesterday", "items": [ /* ... */ ] },
    { "label": "19 May 2026", "items": [ /* ... */ ] }
  ]
}
```

### 3.2 Unread count
`GET /data/ev/notifications/:userId/unread-count`

For the bell-icon badge. Cheap to poll.

**200 response**
```json
{ "unreadCount": 3 }
```

### 3.3 Mark all read
`PUT /data/ev/notifications/:userId/read-all`

**200 response**
```json
{ "message": "All notifications marked read", "updated": 3 }
```

### 3.4 Mark one read
`PUT /data/ev/notifications/item/:id/read`

`:id` is the notification id (not the user id).

**200 response**
```json
{ "message": "Notification marked read", "notification": { /* full row, isRead: true */ } }
```
**404** if the id does not exist.

### 3.5 Delete one
`DELETE /data/ev/notifications/item/:id`

**200 response**
```json
{ "message": "Notification deleted" }
```
**404** if the id does not exist.

### 3.6 Create (server/admin trigger)
`POST /data/ev/notifications`

Normally called by backend triggers (booking confirmed, charging events, payment success,
reminders, offers). Useful from the client only for local testing/seeding.

**Request body**
```json
{
  "userId": "5b1a-...",            // required
  "type": "payment_success",        // required, must be one of the enum values
  "message": "Payment of ₹423.62 successful.",
  "title": "Payment Success",       // optional, defaults from type
  "actionLabel": "View Invoice",    // optional, defaults from type
  "actionRef": "txn-987"            // optional
}
```
**200 response**
```json
{ "message": "Notification created", "notification": { /* full row */ } }
```

---

## 4. Error handling

Errors use the standard Fastify shape:
```json
{ "statusCode": 404, "error": "Not Found", "message": "Notification not found" }
```

| Status | When | Client action |
| --- | --- | --- |
| `400` | Body validation failed (missing `userId`/`type`, `type` not in enum). | Fix request; show field error. |
| `404` | `item/:id` not found on mark-read / delete. | Remove the row locally; refresh list. |
| `500` | Unexpected server/DB error. | Show retry; log. |

Validation example (`POST` missing `userId`):
```json
{ "statusCode": 400, "error": "Bad Request", "message": "body must have required property 'userId'" }
```

### cURL quick test
```bash
# Seed one
curl -X POST http://localhost:8080/data/ev/notifications \
  -H 'Content-Type: application/json' \
  -d '{"userId":"USER_ID","type":"booking_confirmation","message":"Confirmed for 20 May, 10:00 AM"}'

# List (unread only)
curl 'http://localhost:8080/data/ev/notifications/USER_ID?filter=unread'

# Badge count
curl http://localhost:8080/data/ev/notifications/USER_ID/unread-count

# Mark all read
curl -X PUT http://localhost:8080/data/ev/notifications/USER_ID/read-all
```

---

## 5. Flutter implementation

### 5.1 Dependencies (`pubspec.yaml`)
```yaml
dependencies:
  dio: ^5.7.0                 # HTTP client with interceptors
  flutter_riverpod: ^2.5.1    # state management (swap for Bloc/Provider if preferred)
  intl: ^0.19.0               # date formatting
```

### 5.2 Notification type enum (`notification_type.dart`)
```dart
enum NotificationType {
  bookingConfirmation,
  chargingStart,
  chargingComplete,
  paymentSuccess,
  bookingReminder,
  specialOffer,
  general;

  static NotificationType fromApi(String? raw) {
    switch (raw) {
      case 'booking_confirmation': return NotificationType.bookingConfirmation;
      case 'charging_start':       return NotificationType.chargingStart;
      case 'charging_complete':    return NotificationType.chargingComplete;
      case 'payment_success':      return NotificationType.paymentSuccess;
      case 'booking_reminder':     return NotificationType.bookingReminder;
      case 'special_offer':        return NotificationType.specialOffer;
      default:                     return NotificationType.general;
    }
  }

  String get api => switch (this) {
    NotificationType.bookingConfirmation => 'booking_confirmation',
    NotificationType.chargingStart       => 'charging_start',
    NotificationType.chargingComplete    => 'charging_complete',
    NotificationType.paymentSuccess      => 'payment_success',
    NotificationType.bookingReminder     => 'booking_reminder',
    NotificationType.specialOffer        => 'special_offer',
    NotificationType.general             => 'general',
  };
}
```

### 5.3 Models (`ev_notification.dart`)
```dart
import 'notification_type.dart';

class EvNotification {
  final String id;
  final String userId;
  final NotificationType type;
  final String title;
  final String message;
  final bool isRead;
  final String? actionLabel;
  final String? actionRef;
  final DateTime? createdAt;
  final String dateGroup; // "Today" | "Yesterday" | "19 May 2026"

  EvNotification({
    required this.id,
    required this.userId,
    required this.type,
    required this.title,
    required this.message,
    required this.isRead,
    this.actionLabel,
    this.actionRef,
    this.createdAt,
    this.dateGroup = '',
  });

  factory EvNotification.fromJson(Map<String, dynamic> j) => EvNotification(
        id: j['id'] as String,
        userId: j['userId'] as String? ?? '',
        type: NotificationType.fromApi(j['type'] as String?),
        title: j['title'] as String? ?? '',
        message: j['message'] as String? ?? '',
        isRead: j['isRead'] as bool? ?? false,
        actionLabel: j['actionLabel'] as String?,
        actionRef: j['actionRef'] as String?,
        createdAt: j['createdAt'] != null ? DateTime.tryParse(j['createdAt']) : null,
        dateGroup: j['dateGroup'] as String? ?? '',
      );

  EvNotification copyWith({bool? isRead}) => EvNotification(
        id: id, userId: userId, type: type, title: title, message: message,
        isRead: isRead ?? this.isRead, actionLabel: actionLabel, actionRef: actionRef,
        createdAt: createdAt, dateGroup: dateGroup,
      );
}
```

The list endpoint returns groups; model them too:
```dart
class NotificationGroup {
  final String label;            // "Today", "Yesterday", "19 May 2026"
  final List<EvNotification> items;
  NotificationGroup(this.label, this.items);

  factory NotificationGroup.fromJson(Map<String, dynamic> j) => NotificationGroup(
        j['label'] as String? ?? '',
        ((j['items'] as List?) ?? [])
            .map((e) => EvNotification.fromJson(e as Map<String, dynamic>))
            .toList(),
      );
}

class NotificationListResult {
  final int unreadCount;
  final int total;
  final List<EvNotification> notifications;
  final List<NotificationGroup> groups;

  NotificationListResult({
    required this.unreadCount,
    required this.total,
    required this.notifications,
    required this.groups,
  });

  factory NotificationListResult.fromJson(Map<String, dynamic> j) => NotificationListResult(
        unreadCount: j['unreadCount'] as int? ?? 0,
        total: j['total'] as int? ?? 0,
        notifications: ((j['notifications'] as List?) ?? [])
            .map((e) => EvNotification.fromJson(e as Map<String, dynamic>))
            .toList(),
        groups: ((j['groups'] as List?) ?? [])
            .map((e) => NotificationGroup.fromJson(e as Map<String, dynamic>))
            .toList(),
      );
}
```

### 5.4 Exceptions (`api_exception.dart`)
```dart
class ApiException implements Exception {
  final int? statusCode;
  final String message;
  ApiException(this.message, {this.statusCode});

  bool get isNotFound => statusCode == 404;
  bool get isValidation => statusCode == 400;

  @override
  String toString() => 'ApiException($statusCode): $message';
}
```

### 5.5 Dio client (`api_client.dart`)
```dart
import 'package:dio/dio.dart';
import 'api_exception.dart';

class ApiClient {
  final Dio dio;

  ApiClient({required String baseUrl, String? Function()? tokenProvider})
      : dio = Dio(BaseOptions(
          baseUrl: baseUrl,
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 20),
          headers: {'Content-Type': 'application/json'},
        )) {
    dio.interceptors.add(InterceptorsWrapper(
      onRequest: (options, handler) {
        final token = tokenProvider?.call();
        if (token != null) options.headers['Authorization'] = 'Bearer $token';
        handler.next(options);
      },
    ));
  }

  /// Normalises Dio errors into the server's {statusCode,error,message} shape.
  Never _rethrow(DioException e) {
    final code = e.response?.statusCode;
    final data = e.response?.data;
    final msg = (data is Map && data['message'] != null)
        ? data['message'].toString()
        : (e.message ?? 'Network error');
    throw ApiException(msg, statusCode: code);
  }

  Future<T> get<T>(String path, {Map<String, dynamic>? query}) async {
    try {
      final r = await dio.get(path, queryParameters: query);
      return r.data as T;
    } on DioException catch (e) { _rethrow(e); }
  }

  Future<T> put<T>(String path) async {
    try { final r = await dio.put(path); return r.data as T; }
    on DioException catch (e) { _rethrow(e); }
  }

  Future<T> post<T>(String path, Object body) async {
    try { final r = await dio.post(path, data: body); return r.data as T; }
    on DioException catch (e) { _rethrow(e); }
  }

  Future<T> delete<T>(String path) async {
    try { final r = await dio.delete(path); return r.data as T; }
    on DioException catch (e) { _rethrow(e); }
  }
}
```

### 5.6 Service (`notification_api.dart`)
```dart
import 'api_client.dart';
import 'ev_notification.dart';
import 'notification_type.dart';

class NotificationApi {
  final ApiClient _client;
  NotificationApi(this._client);

  static const _base = '/data/ev/notifications';

  /// filter: 'all' | 'unread'; optional type filter.
  Future<NotificationListResult> list(
    String userId, {
    String filter = 'all',
    NotificationType? type,
  }) async {
    final data = await _client.get<Map<String, dynamic>>(
      '$_base/$userId',
      query: {
        'filter': filter,
        if (type != null) 'type': type.api,
      },
    );
    return NotificationListResult.fromJson(data);
  }

  Future<int> unreadCount(String userId) async {
    final data = await _client.get<Map<String, dynamic>>('$_base/$userId/unread-count');
    return data['unreadCount'] as int? ?? 0;
  }

  Future<int> markAllRead(String userId) async {
    final data = await _client.put<Map<String, dynamic>>('$_base/$userId/read-all');
    return data['updated'] as int? ?? 0;
  }

  Future<EvNotification> markRead(String id) async {
    final data = await _client.put<Map<String, dynamic>>('$_base/item/$id/read');
    return EvNotification.fromJson(data['notification'] as Map<String, dynamic>);
  }

  Future<void> delete(String id) async {
    await _client.delete<Map<String, dynamic>>('$_base/item/$id');
  }

  Future<EvNotification> create({
    required String userId,
    required NotificationType type,
    String? message,
    String? title,
    String? actionLabel,
    String? actionRef,
  }) async {
    final data = await _client.post<Map<String, dynamic>>(_base, {
      'userId': userId,
      'type': type.api,
      if (message != null) 'message': message,
      if (title != null) 'title': title,
      if (actionLabel != null) 'actionLabel': actionLabel,
      if (actionRef != null) 'actionRef': actionRef,
    });
    return EvNotification.fromJson(data['notification'] as Map<String, dynamic>);
  }
}
```

### 5.7 State management (`notification_providers.dart`)
```dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'api_client.dart';
import 'notification_api.dart';
import 'ev_notification.dart';
import 'notification_type.dart';

// --- wiring (override currentUserId after login) ---
final apiClientProvider = Provider<ApiClient>((ref) => ApiClient(
      baseUrl: const String.fromEnvironment('API_BASE_URL',
          defaultValue: 'http://10.0.2.2:8080'),
      // tokenProvider: () => ref.read(authProvider).token,
    ));

final notificationApiProvider =
    Provider<NotificationApi>((ref) => NotificationApi(ref.read(apiClientProvider)));

final currentUserIdProvider = Provider<String>((ref) => throw UnimplementedError(
      'override currentUserIdProvider with the logged-in user id',
    ));

// "All" vs "Unread" tab.
final notificationFilterProvider = StateProvider<String>((ref) => 'all');

// Bell badge. Refresh after actions, or poll periodically.
final unreadCountProvider = FutureProvider.autoDispose<int>((ref) {
  final userId = ref.watch(currentUserIdProvider);
  return ref.watch(notificationApiProvider).unreadCount(userId);
});
```

```dart
// The screen state: the grouped list for the active filter.
final notificationsControllerProvider = AsyncNotifierProvider.autoDispose<
    NotificationsController, NotificationListResult>(NotificationsController.new);

class NotificationsController
    extends AutoDisposeAsyncNotifier<NotificationListResult> {
  NotificationApi get _api => ref.read(notificationApiProvider);
  String get _userId => ref.read(currentUserIdProvider);

  @override
  Future<NotificationListResult> build() {
    final filter = ref.watch(notificationFilterProvider);
    return _api.list(_userId, filter: filter);
  }

  Future<void> refresh() async {
    state = const AsyncLoading();
    state = await AsyncValue.guard(() => _api.list(
          _userId, filter: ref.read(notificationFilterProvider)));
    ref.invalidate(unreadCountProvider);
  }

  // Optimistic: flip locally first, reconcile on failure.
  Future<void> markRead(String id) async {
    final prev = state.valueOrNull;
    if (prev != null) state = AsyncData(_patch(prev, id, read: true));
    try {
      await _api.markRead(id);
      ref.invalidate(unreadCountProvider);
    } catch (_) {
      if (prev != null) state = AsyncData(prev); // rollback
      rethrow;
    }
  }

  Future<void> markAllRead() async {
    await _api.markAllRead(_userId);
    await refresh();
  }

  Future<void> remove(String id) async {
    await _api.delete(id);
    await refresh();
  }

  NotificationListResult _patch(NotificationListResult r, String id, {required bool read}) {
    EvNotification map(EvNotification n) => n.id == id ? n.copyWith(isRead: read) : n;
    return NotificationListResult(
      unreadCount: r.notifications.where((n) => !(n.id == id ? read : n.isRead)).length,
      total: r.total,
      notifications: r.notifications.map(map).toList(),
      groups: r.groups
          .map((g) => NotificationGroup(g.label, g.items.map(map).toList()))
          .toList(),
    );
  }
}
```

### 5.8 Type → icon/colour helper (`notification_style.dart`)
```dart
import 'package:flutter/material.dart';
import 'notification_type.dart';

({IconData icon, Color color}) styleFor(NotificationType t) => switch (t) {
  NotificationType.bookingConfirmation => (icon: Icons.event_available, color: Color(0xFF4CAF50)),
  NotificationType.chargingStart       => (icon: Icons.bolt,            color: Color(0xFF4CAF50)),
  NotificationType.chargingComplete    => (icon: Icons.battery_charging_full, color: Color(0xFF4CAF50)),
  NotificationType.paymentSuccess      => (icon: Icons.payments,        color: Color(0xFF4CAF50)),
  NotificationType.bookingReminder     => (icon: Icons.alarm,           color: Color(0xFF4CAF50)),
  NotificationType.specialOffer        => (icon: Icons.local_offer,     color: Color(0xFF4CAF50)),
  NotificationType.general             => (icon: Icons.notifications,   color: Color(0xFF4CAF50)),
};
```

### 5.9 Bell badge (`notification_bell.dart`)
```dart
class NotificationBell extends ConsumerWidget {
  final VoidCallback onTap;
  const NotificationBell({super.key, required this.onTap});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final count = ref.watch(unreadCountProvider).valueOrNull ?? 0;
    return Stack(children: [
      IconButton(icon: const Icon(Icons.notifications_none), onPressed: onTap),
      if (count > 0)
        Positioned(
          right: 6, top: 6,
          child: Container(
            padding: const EdgeInsets.all(4),
            decoration: const BoxDecoration(color: Colors.red, shape: BoxShape.circle),
            constraints: const BoxConstraints(minWidth: 18, minHeight: 18),
            child: Text('$count',
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white, fontSize: 10)),
          ),
        ),
    ]);
  }
}
```

### 5.10 Notification screen (`notification_screen.dart`)
```dart
class NotificationScreen extends ConsumerWidget {
  const NotificationScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final filter = ref.watch(notificationFilterProvider);
    final async = ref.watch(notificationsControllerProvider);
    final ctrl = ref.read(notificationsControllerProvider.notifier);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications'),
        actions: [
          TextButton(onPressed: ctrl.markAllRead, child: const Text('Mark all read')),
        ],
      ),
      body: Column(children: [
        // All / Unread tabs
        Padding(
          padding: const EdgeInsets.all(12),
          child: Row(children: [
            for (final f in const ['all', 'unread'])
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(f == 'all' ? 'All' : 'Unread'),
                  selected: filter == f,
                  onSelected: (_) =>
                      ref.read(notificationFilterProvider.notifier).state = f,
                ),
              ),
          ]),
        ),
        Expanded(
          child: async.when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (e, _) => _ErrorView(message: '$e', onRetry: ctrl.refresh),
            data: (result) => result.notifications.isEmpty
                ? const Center(child: Text('No notifications yet'))
                : RefreshIndicator(
                    onRefresh: ctrl.refresh,
                    child: ListView(
                      children: [
                        for (final g in result.groups) ...[
                          Padding(
                            padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                            child: Text(g.label,
                                style: const TextStyle(fontWeight: FontWeight.bold)),
                          ),
                          for (final n in g.items)
                            _NotificationTile(notification: n, controller: ctrl),
                        ],
                      ],
                    ),
                  ),
          ),
        ),
      ]),
    );
  }
}
```

```dart
class _NotificationTile extends StatelessWidget {
  final EvNotification notification;
  final NotificationsController controller;
  const _NotificationTile({required this.notification, required this.controller});

  @override
  Widget build(BuildContext context) {
    final s = styleFor(notification.type);
    return Dismissible(
      key: ValueKey(notification.id),
      direction: DismissDirection.endToStart,
      background: Container(
        color: Colors.red, alignment: Alignment.centerRight,
        padding: const EdgeInsets.only(right: 20),
        child: const Icon(Icons.delete, color: Colors.white),
      ),
      onDismissed: (_) => controller.remove(notification.id),
      child: ListTile(
        leading: CircleAvatar(
          backgroundColor: s.color.withOpacity(0.15),
          child: Icon(s.icon, color: s.color),
        ),
        title: Text(notification.title,
            style: TextStyle(
                fontWeight: notification.isRead ? FontWeight.w400 : FontWeight.w700)),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(notification.message),
            if (notification.actionLabel != null)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(notification.actionLabel!,
                    style: TextStyle(color: s.color, fontWeight: FontWeight.w600)),
              ),
          ],
        ),
        trailing: notification.isRead
            ? null
            : const Icon(Icons.circle, size: 10, color: Color(0xFF4CAF50)),
        onTap: () {
          if (!notification.isRead) controller.markRead(notification.id);
          // Route using notification.type + notification.actionRef:
          // e.g. paymentSuccess -> InvoiceScreen(notification.actionRef)
        },
      ),
    );
  }
}

class _ErrorView extends StatelessWidget {
  final String message; final VoidCallback onRetry;
  const _ErrorView({required this.message, required this.onRetry});
  @override
  Widget build(BuildContext context) => Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(message, textAlign: TextAlign.center),
          const SizedBox(height: 8),
          ElevatedButton(onPressed: onRetry, child: const Text('Retry')),
        ]),
      );
}
```

---

## 6. Production notes

- **Auth:** these routes are currently unauthenticated. Once the backend adds auth, set
  `tokenProvider` on `ApiClient` (already wired) and the `Authorization: Bearer` header flows
  through automatically. Do not ship an unauthenticated notification feed to production.
- **Badge refresh / real-time:** `unreadCountProvider` is pull-based. Options, cheapest first:
  1. Re-fetch on app resume + after each action (already wired via `ref.invalidate`).
  2. Periodic poll (e.g. `Timer.periodic` every 30–60s) of the unread-count endpoint.
  3. Push (FCM): when a push arrives, call `ref.invalidate(unreadCountProvider)` and
     `notificationsControllerProvider`. The push payload's `type`/`actionRef` should mirror
     the API enum so deep-linking is identical.
- **Date sections:** the server already returns `groups` (Today / Yesterday / `dd MMM yyyy`)
  and a per-item `dateGroup`. Render `groups` directly; no client-side bucketing needed.
- **Optimistic updates:** `markRead` flips state locally then reconciles; on error it rolls
  back and rethrows so you can show a snackbar.
- **404 on mark/delete:** means the row is gone server-side. Treat as success-ish: drop it
  locally and refresh.
- **Pagination:** the list endpoint is currently unpaged (returns all rows for the user).
  If volume grows, add `?limit=&offset=` server-side and an infinite-scroll loader here.

### Wiring after login
```dart
runApp(ProviderScope(
  overrides: [
    currentUserIdProvider.overrideWithValue(session.userId),
  ],
  child: const MyApp(),
));
```

---

## 7. Endpoint cheat-sheet

| Action | Method | Path |
| --- | --- | --- |
| List (All/Unread) | GET | `/data/ev/notifications/:userId?filter=all\|unread&type=` |
| Unread badge count | GET | `/data/ev/notifications/:userId/unread-count` |
| Mark all read | PUT | `/data/ev/notifications/:userId/read-all` |
| Mark one read | PUT | `/data/ev/notifications/item/:id/read` |
| Delete one | DELETE | `/data/ev/notifications/item/:id` |
| Create (trigger) | POST | `/data/ev/notifications` |
