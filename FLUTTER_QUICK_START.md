# Flutter Quick Start Guide - EV Charging APIs

## 🚀 Quick Setup (5 Minutes)

### Step 1: Add Dependencies

```yaml
# pubspec.yaml
dependencies:
  dio: ^5.4.0
  provider: ^6.1.1
  json_annotation: ^4.8.1
  flutter_secure_storage: ^9.0.0
  mobile_scanner: ^3.5.5
  logger: ^2.0.2

dev_dependencies:
  build_runner: ^2.4.7
  json_serializable: ^6.7.1
```

Run:
```bash
flutter pub get
```

### Step 2: Initialize API Client

**File:** `lib/main.dart`

```dart
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'core/api/api_client.dart';
import 'features/charging/data/services/charging_api_service.dart';
import 'features/charging/presentation/providers/charging_provider.dart';

void main() {
  runApp(const MyApp());
}

class MyApp extends StatelessWidget {
  const MyApp({Key? key}) : super(key: key);

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        // API Client
        Provider<ApiClient>(
          create: (_) => ApiClient(),
        ),
        // Charging Service
        ProxyProvider<ApiClient, ChargingApiService>(
          update: (_, apiClient, __) => ChargingApiService(apiClient),
        ),
        // Charging Provider
        ChangeNotifierProxyProvider<ChargingApiService, ChargingProvider>(
          create: (_) => ChargingProvider(ChargingApiService(ApiClient())),
          update: (_, service, provider) =>
              provider ?? ChargingProvider(service),
        ),
      ],
      child: MaterialApp(
        title: 'EV Charging App',
        theme: ThemeData(
          primarySwatch: Colors.green,
          useMaterial3: true,
        ),
        home: const ScanChargerScreen(),
      ),
    );
  }
}
```

### Step 3: Store Auth Token

```dart
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class AuthService {
  final _storage = const FlutterSecureStorage();
  
  Future<void> saveToken(String token) async {
    await _storage.write(key: 'auth_token', value: token);
  }
  
  Future<String?> getToken() async {
    return await _storage.read(key: 'auth_token');
  }
  
  Future<void> clearToken() async {
    await _storage.delete(key: 'auth_token');
  }
}
```

---

## 📱 Complete User Flow Implementation

### Flow 1: Scan → Estimate → Book → Pay

```dart
class ChargingFlowExample extends StatefulWidget {
  @override
  State<ChargingFlowExample> createState() => _ChargingFlowExampleState();
}

class _ChargingFlowExampleState extends State<ChargingFlowExample> {
  String? bookingId;
  
  @override
  Widget build(BuildContext context) {
    return Consumer<ChargingProvider>(
      builder: (context, provider, _) {
        return Scaffold(
          body: Column(
            children: [
              // Step 1: Scan Button
              ElevatedButton(
                onPressed: () async {
                  final result = await provider.scanCharger('TEST-QR-001');
                  if (result != null) {
                    _showMessage('Charger found: ${result.charger.name}');
                    _proceedToEstimate(provider);
                  }
                },
                child: const Text('1. Scan Charger'),
              ),
              
              // Step 2: Get Estimate Button
              ElevatedButton(
                onPressed: () => _proceedToEstimate(provider),
                child: const Text('2. Get Estimate'),
              ),
              
              // Step 3: Create Booking Button
              ElevatedButton(
                onPressed: () => _createBooking(provider),
                child: const Text('3. Create Booking'),
              ),
              
              // Step 4: Pay Button
              ElevatedButton(
                onPressed: () => _processPayment(provider),
                child: const Text('4. Process Payment'),
              ),
              
              // Step 5: Start Charging Button
              ElevatedButton(
                onPressed: () => _startCharging(provider),
                child: const Text('5. Start Charging'),
              ),
              
              // Loading indicator
              if (provider.isLoading)
                const CircularProgressIndicator(),
              
              // Error message
              if (provider.error != null)
                Text(
                  provider.error!,
                  style: const TextStyle(color: Colors.red),
                ),
            ],
          ),
        );
      },
    );
  }
  
  Future<void> _proceedToEstimate(ChargingProvider provider) async {
    final estimate = await provider.getEstimate(
      stationId: provider.station!.id,
      chargerId: provider.selectedCharger!.id,
      durationMinutes: 90,
    );
    
    if (estimate != null) {
      _showMessage('Total: ${estimate.totalAmountLabel}');
    }
  }
  
  Future<void> _createBooking(ChargingProvider provider) async {
    final success = await provider.createBooking(
      userId: 'user-001', // Get from auth
      stationId: provider.station!.id,
      chargerId: provider.selectedCharger!.id,
      durationMinutes: 90,
    );
    
    if (success) {
      bookingId = provider.booking!.bookingId;
      _showMessage('Booking created: $bookingId');
    }
  }
  
  Future<void> _processPayment(ChargingProvider provider) async {
    if (bookingId == null) return;
    
    await provider.loadPaymentContext(bookingId!);
    
    final result = await provider.processPayment(
      bookingId: bookingId!,
      method: 'wallet',
    );
    
    if (result?.isSuccess == true) {
      _showMessage('Payment successful!');
    } else {
      _showMessage('Payment failed: ${result?.failureReason}');
    }
  }
  
  Future<void> _startCharging(ChargingProvider provider) async {
    if (bookingId == null) return;
    
    final success = await provider.startCharging(
      bookingId!,
      initialBattery: 50,
    );
    
    if (success) {
      _showMessage('Charging started!');
      // Navigate to live charging screen
    }
  }
  
  void _showMessage(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }
}
```

---

## 🎨 Ready-to-Use Widgets

### 1. Connector Card

```dart
class ConnectorCard extends StatelessWidget {
  final Charger charger;
  final VoidCallback? onTap;
  final bool isSelected;

  const ConnectorCard({
    Key? key,
    required this.charger,
    this.onTap,
    this.isSelected = false,
  }) : super(key: key);

  @override
  Widget build(BuildContext context) {
    return Card(
      elevation: isSelected ? 4 : 1,
      color: isSelected ? Colors.green[50] : null,
      child: InkWell(
        onTap: charger.available ? onTap : null,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              // Connector icon
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: charger.available ? Colors.green : Colors.grey,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Icon(
                  charger.kind == 'DC' ? Icons.bolt : Icons.electrical_services,
                  color: Colors.white,
                ),
              ),
              const SizedBox(width: 12),
              
              // Connector info
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      charger.displayName,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${charger.powerLabel} • ${charger.priceLabel}',
                      style: TextStyle(color: Colors.grey[600]),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      charger.availabilityLabel,
                      style: TextStyle(
                        color: charger.available ? Colors.green : Colors.red,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ],
                ),
              ),
              
              // Selection indicator
              if (isSelected)
                const Icon(Icons.check_circle, color: Colors.green),
            ],
          ),
        ),
      ),
    );
  }
}
```

### 2. Payment Method Tile

```dart
class PaymentMethodTile extends StatelessWidget {
  final PaymentOption option;
  final bool isSelected;
  final VoidCallback onTap;

  const PaymentMethodTile({
    Key? key,
    required this.option,
    required this.isSelected,
    required this.onTap,
  }) : super(key: key);

  @override
  Widget build(BuildContext context) {
    return Card(
      elevation: isSelected ? 4 : 1,
      color: isSelected ? Colors.blue[50] : null,
      child: ListTile(
        leading: Icon(
          _getIcon(),
          color: isSelected ? Colors.blue : Colors.grey[600],
        ),
        title: Text(
          option.title,
          style: TextStyle(
            fontWeight: isSelected ? FontWeight.w600 : FontWeight.normal,
          ),
        ),
        subtitle: Text(option.subtitle),
        trailing: isSelected
            ? const Icon(Icons.check_circle, color: Colors.blue)
            : null,
        onTap: onTap,
      ),
    );
  }

  IconData _getIcon() {
    switch (option.method) {
      case 'upi':
        return Icons.account_balance;
      case 'card':
        return Icons.credit_card;
      case 'netbanking':
        return Icons.account_balance_wallet;
      case 'wallet':
        return Icons.wallet;
      default:
        return Icons.payment;
    }
  }
}
```

### 3. Live Charging Progress

```dart
class LiveChargingProgress extends StatelessWidget {
  final LiveChargingStatus status;

  const LiveChargingProgress({
    Key? key,
    required this.status,
  }) : super(key: key);

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          children: [
            // Circular progress
            Stack(
              alignment: Alignment.center,
              children: [
                SizedBox(
                  width: 200,
                  height: 200,
                  child: CircularProgressIndicator(
                    value: status.batteryLevel / 100,
                    strokeWidth: 12,
                    backgroundColor: Colors.grey[200],
                    valueColor: AlwaysStoppedAnimation<Color>(
                      _getBatteryColor(status.batteryLevel),
                    ),
                  ),
                ),
                Column(
                  children: [
                    Text(
                      '${status.batteryLevel}%',
                      style: const TextStyle(
                        fontSize: 48,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    Text(
                      status.batteryLabel,
                      style: TextStyle(
                        color: Colors.grey[600],
                      ),
                    ),
                  ],
                ),
              ],
            ),
            
            const SizedBox(height: 24),
            
            // Stats row
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceAround,
              children: [
                _buildStat(
                  'Energy',
                  status.energyDeliveredLabel,
                  Icons.bolt,
                ),
                _buildStat(
                  'Power',
                  status.currentPowerLabel,
                  Icons.flash_on,
                ),
                _buildStat(
                  'Cost',
                  status.costAccruedLabel,
                  Icons.currency_rupee,
                ),
              ],
            ),
            
            const SizedBox(height: 16),
            
            // Time remaining
            if (status.estimatedTimeToFull != null)
              Text(
                'Est. time to full: ${status.estimatedTimeToFull}',
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w500,
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildStat(String label, String value, IconData icon) {
    return Column(
      children: [
        Icon(icon, color: Colors.blue),
        const SizedBox(height: 4),
        Text(
          label,
          style: TextStyle(
            color: Colors.grey[600],
            fontSize: 12,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          style: const TextStyle(
            fontSize: 16,
            fontWeight: FontWeight.w600,
          ),
        ),
      ],
    );
  }

  Color _getBatteryColor(int level) {
    if (level < 20) return Colors.red;
    if (level < 50) return Colors.orange;
    if (level < 80) return Colors.yellow[700]!;
    return Colors.green;
  }
}
```

---

## 🔄 Live Charging Polling

```dart
class LiveChargingScreen extends StatefulWidget {
  final String bookingId;

  const LiveChargingScreen({
    Key? key,
    required this.bookingId,
  }) : super(key: key);

  @override
  State<LiveChargingScreen> createState() => _LiveChargingScreenState();
}

class _LiveChargingScreenState extends State<LiveChargingScreen> {
  Timer? _pollingTimer;

  @override
  void initState() {
    super.initState();
    _startPolling();
  }

  @override
  void dispose() {
    _stopPolling();
    super.dispose();
  }

  void _startPolling() {
    // Fetch immediately
    _fetchLiveStatus();
    
    // Poll every 5 seconds
    _pollingTimer = Timer.periodic(
      const Duration(seconds: 5),
      (_) => _fetchLiveStatus(),
    );
  }

  void _stopPolling() {
    _pollingTimer?.cancel();
    _pollingTimer = null;
  }

  Future<void> _fetchLiveStatus() async {
    final provider = context.read<ChargingProvider>();
    await provider.fetchLiveStatus(widget.bookingId);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Charging'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: _fetchLiveStatus,
          ),
        ],
      ),
      body: Consumer<ChargingProvider>(
        builder: (context, provider, _) {
          final status = provider.liveStatus;
          
          if (status == null) {
            return const Center(child: CircularProgressIndicator());
          }
          
          return SingleChildScrollView(
            child: Column(
              children: [
                LiveChargingProgress(status: status),
                
                const SizedBox(height: 20),
                
                // Control buttons
                _buildControlButtons(provider, status),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _buildControlButtons(
    ChargingProvider provider,
    LiveChargingStatus status,
  ) {
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Row(
        children: [
          // Pause/Resume button
          if (status.actions.canPause || status.actions.canResume)
            Expanded(
              child: ElevatedButton.icon(
                onPressed: () async {
                  if (status.isPaused) {
                    await provider.resumeCharging(widget.bookingId);
                  } else {
                    await provider.pauseCharging(widget.bookingId);
                  }
                },
                icon: Icon(status.isPaused ? Icons.play_arrow : Icons.pause),
                label: Text(status.isPaused ? 'Resume' : 'Pause'),
              ),
            ),
          
          const SizedBox(width: 12),
          
          // Stop button
          if (status.actions.canStop)
            Expanded(
              child: ElevatedButton.icon(
                onPressed: () => _confirmStop(provider),
                icon: const Icon(Icons.stop),
                label: const Text('Stop'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: Colors.red,
                ),
              ),
            ),
        ],
      ),
    );
  }

  Future<void> _confirmStop(ChargingProvider provider) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Stop Charging?'),
        content: const Text(
          'Are you sure you want to stop charging? '
          'You will be charged for the energy consumed.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(context, true),
            style: ElevatedButton.styleFrom(
              backgroundColor: Colors.red,
            ),
            child: const Text('Stop'),
          ),
        ],
      ),
    );

    if (confirm == true) {
      final result = await provider.stopCharging(widget.bookingId);
      
      if (result != null && mounted) {
        // Navigate to session summary
        Navigator.pushReplacementNamed(
          context,
          '/session-summary',
          arguments: result,
        );
      }
    }
  }
}
```

---

## 🧪 Testing Example

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/mockito.dart';
import 'package:mockito/annotations.dart';

@GenerateMocks([ChargingApiService])
void main() {
  group('ChargingProvider Tests', () {
    late ChargingProvider provider;
    late MockChargingApiService mockService;

    setUp(() {
      mockService = MockChargingApiService();
      provider = ChargingProvider(mockService);
    });

    test('scanCharger updates state on success', () async {
      // Arrange
      final scanResult = ScanResult(
        message: 'Charger found',
        charger: mockCharger,
        station: mockStation,
        // ...
      );
      
      when(mockService.scanCharger(code: 'TEST'))
          .thenAnswer((_) async => scanResult);

      // Act
      final result = await provider.scanCharger('TEST');

      // Assert
      expect(result, isNotNull);
      expect(provider.station, equals(mockStation));
      expect(provider.selectedCharger, equals(mockCharger));
      expect(provider.isLoading, isFalse);
    });

    test('scanCharger sets error on failure', () async {
      // Arrange
      when(mockService.scanCharger(code: 'INVALID'))
          .thenThrow(ApiException(message: 'Charger not found'));

      // Act
      final result = await provider.scanCharger('INVALID');

      // Assert
      expect(result, isNull);
      expect(provider.error, equals('Charger not found'));
      expect(provider.isLoading, isFalse);
    });
  });
}
```

---

## 📦 Generate JSON Serialization

After creating models, run:

```bash
flutter pub run build_runner build --delete-conflicting-outputs
```

This generates `.g.dart` files for JSON serialization.

---

## 🔑 Environment Configuration

**File:** `lib/core/constants/api_constants.dart`

```dart
class ApiConstants {
  // Environment-based URLs
  static const String devBaseUrl = 'https://dev-api.yourdomain.com/data/ev';
  static const String stagingBaseUrl = 'https://staging-api.yourdomain.com/data/ev';
  static const String prodBaseUrl = 'https://api.yourdomain.com/data/ev';
  
  // Current environment
  static const String environment = String.fromEnvironment(
    'ENV',
    defaultValue: 'dev',
  );
  
  static String get baseUrl {
    switch (environment) {
      case 'prod':
        return prodBaseUrl;
      case 'staging':
        return stagingBaseUrl;
      default:
        return devBaseUrl;
    }
  }
  
  // Timeouts
  static const Duration connectTimeout = Duration(seconds: 30);
  static const Duration receiveTimeout = Duration(seconds: 30);
  
  // Polling interval for live charging
  static const Duration liveStatusPollInterval = Duration(seconds: 5);
}
```

Run with environment:
```bash
flutter run --dart-define=ENV=prod
```

---

## 📝 Complete Example App

See `FLUTTER_IMPLEMENTATION_GUIDE.md` for:
- ✅ Complete screen implementations
- ✅ All 13 API integrations
- ✅ State management patterns
- ✅ Error handling
- ✅ Testing strategies
- ✅ Production best practices

---

## 🆘 Common Issues & Solutions

### Issue 1: "No host specified in URI" error
**Solution:** Check baseUrl is set correctly in ApiClient

### Issue 2: JSON serialization not working
**Solution:** Run build_runner: `flutter pub run build_runner build`

### Issue 3: Token not persisting
**Solution:** Ensure flutter_secure_storage is properly configured

### Issue 4: Polling not stopping
**Solution:** Always dispose Timer in widget dispose() method

---

**🎯 You're Ready to Build!**

Start with `FLUTTER_IMPLEMENTATION_GUIDE.md` for the complete guide!
