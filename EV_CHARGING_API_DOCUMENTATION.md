# EV Charging Flow - Complete API Documentation for Frontend

**Version:** 2.0  
**Base URL:** `https://your-domain.com/data/ev`  
**Authentication:** Bearer Token (JWT) in `Authorization` header  
**Content-Type:** `application/json`

---

## Table of Contents

1. [Quick Start Guide](#quick-start-guide)
2. [Complete User Journey](#complete-user-journey)
3. [API Endpoints](#api-endpoints)
4. [Error Handling](#error-handling)
5. [Rate Limiting & Best Practices](#rate-limiting--best-practices)
6. [Frontend Implementation Examples](#frontend-implementation-examples)

---

## Quick Start Guide

### Authentication

All API requests require authentication via JWT token:

```http
Authorization: Bearer <your-jwt-token>
```

### Error Response Format

```json
{
  "statusCode": 400,
  "message": "Descriptive error message",
  "error": "Bad Request"
}
```

### Success Response Format

All successful responses return HTTP 200 with JSON data specific to the endpoint.

---

## Complete User Journey

### Flow Overview
```http
GET /data/ev/charging/durations
Authorization: Bearer <token>
```

**Response Example:**
```json
{
  "durations": [
    {
      "value": "30-60",
      "label": "30 Min - 1 Hour",
      "minutes": 60
    },
    {
      "value": "60-90",
      "label": "01 Hour - 1.5 Hour",
      "minutes": 90
    },
    {
      "value": "90-120",
      "label": "1.5 Hour - 2 Hour",
      "minutes": 120
    },
    {
      "value": "120-180",
      "label": "2 Hour - 3 Hour",
      "minutes": 180
    }
  ]
}
```

---

### 4. Get Charging Estimate (Booking Summary Preview)

**Endpoint:** `POST /charging/estimate`

**Purpose:** Calculate pricing preview before creating booking

**Request Body:**
```json
{
  "stationId": "station-001",
  "chargerId": "charger-001",
  "connectorType": "CCS2",
  "durationMinutes": 90,
  "durationValue": "60-90",
  "vehicleId": "vehicle-001",
  "offerCode": "FIRST50",
  "startTime": "2026-06-18T10:00:00Z"
}
```

**Field Descriptions:**
- `stationId` (required): Target station
- `chargerId` (optional): Specific charger; if omitted, cheapest available is chosen
- `connectorType` (optional): Filter by connector type
- `durationMinutes` (optional): Explicit duration in minutes
- `durationValue` (optional): Duration dropdown value (alternative to durationMinutes)
- `vehicleId` (optional): User's vehicle
- `offerCode` (optional): Promo code for discount
- `startTime` (optional): Planned start time (defaults to now)

**Response Example:**
```json
{
  "station": {
    "id": "station-001",
    "name": "Jakhar's Power Point",
    "address": "Sector 62, Noida, Uttar Pradesh",
    "image": "https://example.com/station.jpg",
    "lat": 28.5355,
    "lng": 77.391,
    "rating": 4.8
  },
  "chargingDetails": {
    "dateTime": "18 Jun 2026, Thursday 10:00 AM",
    "startTime": "2026-06-18T10:00:00Z",
    "connectorType": "CCS2",
    "connectorName": "A1",
    "chargerId": "charger-001",
    "chargingType": "CCS2 Charging",
    "power": 50,
    "powerLabel": "50 kW",
    "estimatedDuration": "01 Hour - 1.5 Hour",
    "estimatedDurationMinutes": 90
  },
  "vehicle": {
    "id": "vehicle-001",
    "name": "Tesla Model 3",
    "vehicleNumber": "DL01AB1234"
  },
  "pricingSummary": {
    "items": [
      {
        "key": "energy",
        "label": "Energy Charge",
        "amount": 75,
        "amountLabel": "₹75.00"
      },
      {
        "key": "session",
        "label": "Session Charges",
        "amount": 20,
        "amountLabel": "₹20.00"
      },
      {
        "key": "convenience",
        "label": "Convenience Cost",
        "amount": 10,
        "amountLabel": "₹10.00"
      },
      {
        "key": "discount",
        "label": "Discount",
        "amount": -50,
        "amountLabel": "- ₹50.00"
      },
      {
        "key": "gst",
        "label": "GST (18%)",
        "amount": 9.9,
        "amountLabel": "₹9.90"
      }
    ],
    "total": 64.9,
    "totalLabel": "₹64.90",
    "currency": "INR",
    "estimatedUnits": 3.75,
    "estimatedUnitsLabel": "3.75 kWh"
  },
  "totalAmount": 64.9,
  "totalAmountLabel": "₹64.90"
}
```

**Error Scenarios:**
- `400`: Missing stationId or invalid duration
- `404`: Station or charger not found

**Frontend Implementation Notes:**
- Call this endpoint whenever user changes connector, duration, or offer code
- Use for real-time pricing preview
- No database record is created

---

### 5. Create Booking ("Proceed to Pay")

**Endpoint:** `POST /charging/book`

**Purpose:** Persist the booking with confirmed pricing

**Request Body:**
```json
{
  "userId": "user-001",
  "stationId": "station-001",
  "chargerId": "charger-001",
  "vehicleId": "vehicle-001",
  "durationMinutes": 90,
  "offerCode": "FIRST50",
  "startTime": "2026-06-18T10:00:00Z"
}
```

**Response Example:**
```json
{
  "message": "Booking created",
  "summary": {
    "bookingId": "booking-001",
    "chargingId": "booking-001",
    "status": "confirmed",
    "paymentStatus": "pending",
    "station": { /* station details */ },
    "chargingDetails": { /* same as estimate */ },
    "vehicle": { /* vehicle details */ },
    "pricingSummary": { /* same as estimate */ },
    "totalAmount": 64.9,
    "totalAmountLabel": "₹64.90"
  }
}
```

**Error Scenarios:**
- `400`: Connector unavailable, invalid user
- `404`: Station, charger, or user not found

**Frontend Implementation Notes:**
- Store `bookingId` for subsequent payment and charging operations
- Booking is created with status `confirmed` and `paymentStatus: pending`
- User must complete payment before starting charging

---

### 6. Get Payment Context ("Select Payment Method" Screen)

**Endpoint:** `GET /charging/:bookingId/payment-context`

**Purpose:** Fetch available payment methods, saved cards, and wallet balance

**Path Parameters:**
- `bookingId` (required): Booking ID from previous step

**Request Example:**
```http
GET /data/ev/charging/booking-001/payment-context
Authorization: Bearer <token>
```

**Response Example:**
```json
{
  "bookingId": "booking-001",
  "amount": 64.9,
  "amountLabel": "₹64.90",
  "currency": "INR",
  "alreadyPaid": false,
  "savedCards": [
    {
      "id": "card-001",
      "brand": "Visa",
      "last4": "4242",
      "bankName": "HDFC Bank",
      "cardType": "Credit Card",
      "isDefault": true,
      "label": "Visa •••• 4242"
    }
  ],
  "paymentOptions": [
    {
      "method": "upi",
      "title": "UPI",
      "subtitle": "Pay using your UPI app",
      "group": "upi"
    },
    {
      "method": "card",
      "title": "Saved Cards",
      "subtitle": "Visa, Mastercard & more",
      "group": "cards"
    },
    {
      "method": "netbanking",
      "title": "Net Banking",
      "subtitle": "Pay using your bank account",
      "group": "more"
    },
    {
      "method": "other_upi",
      "title": "Other UPI Apps",
      "subtitle": "PhonePe, Paytm & more",
      "group": "more"
    },
    {
      "method": "wallet",
      "title": "Wallet",
      "subtitle": "Pay using your wallet balance",
      "group": "more"
    }
  ],
  "wallet": {
    "balance": 500,
    "balanceLabel": "₹500.00",
    "sufficient": true
  }
}
```

**Error Scenarios:**
- `404`: Booking not found

**Frontend Implementation Notes:**
- Display saved cards if available
- Show wallet balance and indicate if sufficient
- Group payment options by `group` field for UI organization
- Check `alreadyPaid` flag to prevent double payment

---

### 7. Process Payment

**Endpoint:** `POST /charging/:bookingId/pay`

**Purpose:** Execute payment and update booking status

**Path Parameters:**
- `bookingId` (required): Booking ID

**Request Body:**
```json
{
  "method": "wallet",
  "paymentMethodId": "card-001",
  "upiId": "user@okhdfc",
  "outcome": "success"
}
```

**Field Descriptions:**
- `method` (required): Payment method (`upi`, `card`, `netbanking`, `other_upi`, `wallet`)
- `paymentMethodId` (required for `card`): Saved card ID
- `upiId` (optional for `upi`/`other_upi`): UPI handle
- `outcome` (optional, testing only): Simulate gateway result (`success`, `pending`, `failed`)

**Response Example (Success):**
```json
{
  "message": "Payment successful",
  "paymentStatus": "completed",
  "paymentId": "payment-001",
  "walletBalance": 435.1,
  "invoice": {
    "id": "invoice-001",
    "invoiceNumber": "INV-2026-123456",
    "amount": 64.9,
    "pdfUrl": "/invoices/invoice-001/pdf"
  }
}
```

**Response Example (Failed):**
```json
{
  "message": "Payment failed",
  "paymentStatus": "failed",
  "paymentId": "payment-002",
  "failureReason": "Insufficient funds",
  "retryAllowed": true
}
```

**Error Scenarios:**
- `400`: Insufficient wallet balance, missing paymentMethodId for card, booking already paid
- `404`: Booking or saved card not found
- `500`: Payment gateway error

**Frontend Implementation Notes:**
- For wallet payment: Balance is instantly debited, response is immediate
- For card/UPI/netbanking: May require polling or webhook for async gateway response
- Store `paymentId` for tracking
- Show "Payment Successful" screen on `completed` status
- Show "Payment Failed" screen on `failed` status with `failureReason`
- Allow retry if `retryAllowed: true`

---

### 8. Start Charging ("I've Plugged In")

**Endpoint:** `POST /charging/:bookingId/start`

**Purpose:** Mark charging session as started (after vehicle is connected)

**Path Parameters:**
- `bookingId` (required): Booking ID

**Request Body:**
```json
{
  "initialBattery": 50
}
```

**Field Descriptions:**
- `initialBattery` (optional): Initial battery percentage (0-100)

**Response Example:**
```json
{
  "message": "Charging started successfully",
  "chargingSessionId": "session-001",
  "status": "active",
  "startTime": "2026-06-18T10:00:00Z"
}
```

**Error Scenarios:**
- `400`: Payment not completed, booking already started
- `404`: Booking not found

**Prerequisites:**
- Booking must have `paymentStatus: "completed"`
- Booking `status` must be `"confirmed"`

**Frontend Implementation Notes:**
- Call this endpoint when user confirms they've plugged in the vehicle
- Booking status changes from `confirmed` to `active`
- Navigate to live charging screen

---

### 9. Get Booking Summary (Re-fetch)

**Endpoint:** `GET /charging/:bookingId/summary`

**Purpose:** Retrieve booking summary for any screen (Payment Success, Connect Screen)

**Path Parameters:**
- `bookingId` (required): Booking ID

**Response:** Same structure as `POST /charging/book` response

---

### 10. Get Live Charging Status

**Endpoint:** `GET /charging/:bookingId/live`

**Purpose:** Get real-time charging metrics for live monitoring screen

**Path Parameters:**
- `bookingId` (required): Booking ID

**Request Example:**
```http
GET /data/ev/charging/booking-001/live
Authorization: Bearer <token>
```

**Response Example:**
```json
{
  "bookingId": "booking-001",
  "status": "active",
  "isLive": true,
  "isPaused": false,
  "startTime": "2026-06-18T10:00:00Z",
  "elapsedMinutes": 45,
  "remainingMinutes": 45,
  "energyDelivered": 18.5,
  "energyDeliveredLabel": "18.5 kWh",
  "currentPower": 48.2,
  "currentPowerLabel": "48.2 kW",
  "batteryLevel": 75,
  "batteryLabel": "75%",
  "estimatedTimeToFull": "45 min",
  "costAccrued": 370,
  "costAccruedLabel": "₹370.00",
  "station": { /* station details */ },
  "charger": { /* charger details */ },
  "actions": {
    "canPause": true,
    "canResume": false,
    "canStop": true
  }
}
```

**Frontend Implementation Notes:**
- Poll this endpoint every 5-10 seconds for real-time updates
- Display progress ring based on `batteryLevel` or `elapsedMinutes/remainingMinutes`
- Show cost accumulation in real-time

---

### 11. Pause Charging

**Endpoint:** `POST /charging/:bookingId/pause`

**Purpose:** Temporarily pause an active charging session

**Response:**
```json
{
  "message": "Charging paused",
  "isPaused": true
}
```

---

### 12. Resume Charging

**Endpoint:** `POST /charging/:bookingId/resume`

**Purpose:** Resume a paused charging session

**Response:**
```json
{
  "message": "Charging resumed",
  "isPaused": false
}
```

---

### 13. Stop Charging

**Endpoint:** `POST /charging/:bookingId/stop`

**Purpose:** End charging session and complete booking

**Response:**
```json
{
  "message": "Charging stopped successfully",
  "status": "completed",
  "finalEnergy": 25.5,
  "finalCost": 450,
  "sessionDuration": 90,
  "invoice": {
    "id": "invoice-001",
    "invoiceNumber": "INV-2026-123456"
  }
}
```

**Frontend Implementation Notes:**
- Booking status changes to `completed`
- Navigate to session summary / download invoice screen

---

## Error Handling

### HTTP Status Codes

| Code | Meaning | Common Scenarios |
|------|---------|------------------|
| `200` | Success | Request processed successfully |
| `400` | Bad Request | Invalid input, missing required fields, business rule violation |
| `401` | Unauthorized | Missing or invalid authentication token |
| `403` | Forbidden | User doesn't have permission for this resource |
| `404` | Not Found | Resource doesn't exist (station, charger, booking) |
| `409` | Conflict | Race condition (charger already booked, double payment) |
| `429` | Too Many Requests | Rate limit exceeded |
| `500` | Server Error | Internal server error, database issue |
| `503` | Service Unavailable | Payment gateway down, OCPP connection lost |

### Error Response Structure

```json
{
  "statusCode": 400,
  "message": "Insufficient wallet balance. Current balance: ₹100.00, required: ₹450.00",
  "error": "Bad Request",
  "details": {
    "field": "walletBalance",
    "currentBalance": 100,
    "requiredAmount": 450
  }
}
```

### Common Error Messages

#### Authentication Errors
- `"Authentication token is missing"`
- `"Invalid or expired token"`
- `"Unauthorized access to this resource"`

#### Validation Errors
- `"stationId is required"`
- `"Invalid duration value, must be between 1 and 480 minutes"`
- `"paymentMethodId is required when method is 'card'"`

#### Business Logic Errors
- `"Station not found"`
- `"Charger not available"`
- `"Insufficient wallet balance"`
- `"Booking already paid"`
- `"Please complete the payment before starting charging"`
- `"Connector is already in use"`

#### Race Condition Errors
- `"This booking has already been paid"`
- `"Connector was just booked by another user, please select a different one"`

### Frontend Error Handling Strategy

```typescript
async function callAPI(endpoint: string, options: RequestInit) {
  try {
    const response = await fetch(endpoint, {
      ...options,
      headers: {
        'Authorization': `Bearer ${getToken()}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      const error = await response.json();
      
      switch (response.status) {
        case 400:
          // Show user-friendly validation error
          showToast(error.message, 'error');
          break;
        case 401:
          // Redirect to login
          redirectToLogin();
          break;
        case 404:
          // Resource not found
          showToast('Resource not found', 'error');
          break;
        case 409:
          // Race condition - retry or show alternative
          showToast(error.message, 'warning');
          break;
        case 500:
          // Server error - show generic message
          showToast('Something went wrong, please try again', 'error');
          break;
        default:
          showToast(error.message || 'An error occurred', 'error');
      }
      
      throw error;
    }

    return await response.json();
  } catch (error) {
    // Network error
    if (error instanceof TypeError) {
      showToast('Network error, please check your connection', 'error');
    }
    throw error;
  }
}
```

---

## Rate Limiting & Best Practices

### Rate Limits

| Endpoint Type | Limit | Window |
|--------------|-------|--------|
| Authentication | 5 requests | 1 minute |
| Read operations (GET) | 100 requests | 1 minute |
| Write operations (POST/PUT) | 30 requests | 1 minute |
| Payment operations | 5 requests | 1 minute |

### Rate Limit Headers

```http
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 95
X-RateLimit-Reset: 1656489600
```

### Best Practices

#### 1. Caching Strategy
```typescript
// Cache station and connector data
const stationCache = new Map();

async function getStation(stationId: string) {
  if (stationCache.has(stationId)) {
    return stationCache.get(stationId);
  }
  
  const data = await fetch(`/data/ev/stations/${stationId}`).then(r => r.json());
  stationCache.set(stationId, data);
  
  // Cache for 5 minutes
  setTimeout(() => stationCache.delete(stationId), 5 * 60 * 1000);
  
  return data;
}
```

#### 2. Debouncing Estimate Calls
```typescript
import { debounce } from 'lodash';

const fetchEstimate = debounce(async (params) => {
  const estimate = await fetch('/data/ev/charging/estimate', {
    method: 'POST',
    body: JSON.stringify(params),
  }).then(r => r.json());
  
  setEstimate(estimate);
}, 500); // Wait 500ms after user stops typing/changing
```

#### 3. Optimistic UI Updates
```typescript
async function payForBooking(bookingId: string, paymentMethod: string) {
  // Optimistically update UI
  setPaymentStatus('processing');
  
  try {
    const result = await fetch(`/data/ev/charging/${bookingId}/pay`, {
      method: 'POST',
      body: JSON.stringify({ method: paymentMethod }),
    }).then(r => r.json());
    
    setPaymentStatus(result.paymentStatus);
  } catch (error) {
    // Revert on error
    setPaymentStatus('pending');
    throw error;
  }
}
```

#### 4. Retry Logic for Network Errors
```typescript
async function fetchWithRetry(url: string, options: RequestInit, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fetch(url, options);
    } catch (error) {
      if (i === maxRetries - 1) throw error;
      
      // Exponential backoff
      await new Promise(resolve => setTimeout(resolve, Math.pow(2, i) * 1000));
    }
  }
}
```

#### 5. Handle Race Conditions
```typescript
let pendingPayment: Promise<any> | null = null;

async function initiatePayment(bookingId: string, method: string) {
  // Prevent duplicate payment requests
  if (pendingPayment) {
    console.warn('Payment already in progress');
    return pendingPayment;
  }
  
  pendingPayment = fetch(`/data/ev/charging/${bookingId}/pay`, {
    method: 'POST',
    body: JSON.stringify({ method }),
  })
    .then(r => r.json())
    .finally(() => {
      pendingPayment = null;
    });
  
  return pendingPayment;
}
```

---

## Frontend Implementation Examples

### React/TypeScript Example: Complete Flow

```typescript
import { useState, useEffect } from 'react';

interface BookingFlow {
  station: any;
  charger: any;
  estimate: any;
  booking: any;
  payment: any;
}

function ChargingFlow() {
  const [flow, setFlow] = useState<BookingFlow>({} as any);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Scan QR Code
  async function scanCharger(code: string) {
    setLoading(true);
    setError(null);
    
    try {
      const data = await fetch(`/data/ev/chargers/scan?code=${code}`, {
        headers: { 'Authorization': `Bearer ${getToken()}` },
      }).then(r => r.json());
      
      setFlow(prev => ({
        ...prev,
        station: data.station,
        charger: data.charger,
      }));
      
      // Navigate to connector selection
      navigate('/select-connector');
    } catch (err: any) {
      setError(err.message || 'Failed to scan charger');
    } finally {
      setLoading(false);
    }
  }

  // Step 2: Get Estimate
  async function getEstimate(params: any) {
    setLoading(true);
    
    try {
      const estimate = await fetch('/data/ev/charging/estimate', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${getToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          stationId: flow.station.id,
          chargerId: flow.charger.id,
          ...params,
        }),
      }).then(r => r.json());
      
      setFlow(prev => ({ ...prev, estimate }));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Step 3: Create Booking
  async function createBooking(params: any) {
    setLoading(true);
    
    try {
      const result = await fetch('/data/ev/charging/book', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${getToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: getCurrentUserId(),
          stationId: flow.station.id,
          chargerId: flow.charger.id,
          ...params,
        }),
      }).then(r => r.json());
      
      setFlow(prev => ({ ...prev, booking: result.summary }));
      
      // Navigate to payment selection
      navigate('/select-payment');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Step 4: Process Payment
  async function processPayment(method: string, methodId?: string) {
    setLoading(true);
    
    try {
      const result = await fetch(
        `/data/ev/charging/${flow.booking.bookingId}/pay`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${getToken()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            method,
            paymentMethodId: methodId,
          }),
        }
      ).then(r => r.json());
      
      if (result.paymentStatus === 'completed') {
        setFlow(prev => ({ ...prev, payment: result }));
        
        // Navigate to success screen
        navigate('/payment-success');
      } else {
        setError(result.failureReason || 'Payment failed');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Step 5: Start Charging
  async function startCharging() {
    setLoading(true);
    
    try {
      await fetch(`/data/ev/charging/${flow.booking.bookingId}/start`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${getToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ initialBattery: 50 }),
      }).then(r => r.json());
      
      // Navigate to live charging screen
      navigate('/live-charging');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Step 6: Monitor Live Charging
  useEffect(() => {
    if (!flow.booking?.bookingId) return;
    
    const interval = setInterval(async () => {
      try {
        const live = await fetch(
          `/data/ev/charging/${flow.booking.bookingId}/live`,
          {
            headers: { 'Authorization': `Bearer ${getToken()}` },
          }
        ).then(r => r.json());
        
        setFlow(prev => ({ ...prev, live }));
      } catch (err) {
        console.error('Failed to fetch live data:', err);
      }
    }, 5000); // Poll every 5 seconds
    
    return () => clearInterval(interval);
  }, [flow.booking?.bookingId]);

  return (
    <div>
      {loading && <Spinner />}
      {error && <ErrorBanner message={error} />}
      
      {/* Render appropriate screen based on flow state */}
    </div>
  );
}
```

### Flutter/Dart Example: API Service

```dart
import 'package:http/http.dart' as http;
import 'dart:convert';

class ChargingApiService {
  final String baseUrl = 'https://your-domain.com/data/ev';
  final String token;

  ChargingApiService(this.token);

  Map<String, String> get headers => {
    'Authorization': 'Bearer $token',
    'Content-Type': 'application/json',
  };

  // Scan charger
  Future<Map<String, dynamic>> scanCharger(String code, {String? stationId}) async {
    final query = stationId != null
        ? '?code=$code&stationId=$stationId'
        : '?code=$code';
    
    final response = await http.get(
      Uri.parse('$baseUrl/chargers/scan$query'),
      headers: headers,
    );

    if (response.statusCode == 200) {
      return json.decode(response.body);
    } else {
      throw Exception(json.decode(response.body)['message']);
    }
  }

  // Get estimate
  Future<Map<String, dynamic>> getEstimate({
    required String stationId,
    required String chargerId,
    required int durationMinutes,
    String? vehicleId,
    String? offerCode,
  }) async {
    final response = await http.post(
      Uri.parse('$baseUrl/charging/estimate'),
      headers: headers,
      body: json.encode({
        'stationId': stationId,
        'chargerId': chargerId,
        'durationMinutes': durationMinutes,
        if (vehicleId != null) 'vehicleId': vehicleId,
        if (offerCode != null) 'offerCode': offerCode,
      }),
    );

    if (response.statusCode == 200) {
      return json.decode(response.body);
    } else {
      throw Exception(json.decode(response.body)['message']);
    }
  }

  // Create booking
  Future<Map<String, dynamic>> createBooking({
    required String userId,
    required String stationId,
    required String chargerId,
    required int durationMinutes,
    String? vehicleId,
    String? offerCode,
  }) async {
    final response = await http.post(
      Uri.parse('$baseUrl/charging/book'),
      headers: headers,
      body: json.encode({
        'userId': userId,
        'stationId': stationId,
        'chargerId': chargerId,
        'durationMinutes': durationMinutes,
        if (vehicleId != null) 'vehicleId': vehicleId,
        if (offerCode != null) 'offerCode': offerCode,
      }),
    );

    if (response.statusCode == 200) {
      return json.decode(response.body);
    } else {
      throw Exception(json.decode(response.body)['message']);
    }
  }

  // Process payment
  Future<Map<String, dynamic>> processPayment({
    required String bookingId,
    required String method,
    String? paymentMethodId,
    String? upiId,
  }) async {
    final response = await http.post(
      Uri.parse('$baseUrl/charging/$bookingId/pay'),
      headers: headers,
      body: json.encode({
        'method': method,
        if (paymentMethodId != null) 'paymentMethodId': paymentMethodId,
        if (upiId != null) 'upiId': upiId,
      }),
    );

    if (response.statusCode == 200) {
      return json.decode(response.body);
    } else {
      throw Exception(json.decode(response.body)['message']);
    }
  }

  // Start charging
  Future<Map<String, dynamic>> startCharging(
    String bookingId, {
    int? initialBattery,
  }) async {
    final response = await http.post(
      Uri.parse('$baseUrl/charging/$bookingId/start'),
      headers: headers,
      body: json.encode({
        if (initialBattery != null) 'initialBattery': initialBattery,
      }),
    );

    if (response.statusCode == 200) {
      return json.decode(response.body);
    } else {
      throw Exception(json.decode(response.body)['message']);
    }
  }

  // Get live charging status
  Future<Map<String, dynamic>> getLiveStatus(String bookingId) async {
    final response = await http.get(
      Uri.parse('$baseUrl/charging/$bookingId/live'),
      headers: headers,
    );

    if (response.statusCode == 200) {
      return json.decode(response.body);
    } else {
      throw Exception(json.decode(response.body)['message']);
    }
  }

  // Stop charging
  Future<Map<String, dynamic>> stopCharging(String bookingId) async {
    final response = await http.post(
      Uri.parse('$baseUrl/charging/$bookingId/stop'),
      headers: headers,
    );

    if (response.statusCode == 200) {
      return json.decode(response.body);
    } else {
      throw Exception(json.decode(response.body)['message']);
    }
  }
}
```

---

## Testing & Debugging

### Test Users & Data

Use these test credentials in development/staging environments:

```json
{
  "testUser": {
    "email": "test@example.com",
    "password": "Test@123",
    "userId": "test-user-001",
    "walletBalance": 1000
  },
  "testStation": {
    "id": "test-station-001",
    "name": "Test EV Station",
    "code": "TEST-QR-001"
  },
  "testOffer": {
    "code": "FIRST50",
    "discount": 50
  }
}
```

### Debugging Tips

1. **Check Request Headers:** Ensure Authorization token is included
2. **Validate JSON:** Use tools like JSONLint to validate request bodies
3. **Monitor Network:** Use browser DevTools Network tab
4. **Log Responses:** Always log error responses for debugging
5. **Test Edge Cases:** Test with insufficient balance, unavailable chargers, etc.

### Postman Collection

Import this collection for quick API testing:

```json
{
  "info": {
    "name": "EV Charging API",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "item": [
    {
      "name": "1. Scan Charger",
      "request": {
        "method": "GET",
        "header": [
          {
            "key": "Authorization",
            "value": "Bearer {{token}}"
          }
        ],
        "url": {
          "raw": "{{baseUrl}}/chargers/scan?code=A1",
          "host": ["{{baseUrl}}"],
          "path": ["chargers", "scan"],
          "query": [
            {
              "key": "code",
              "value": "A1"
            }
          ]
        }
      }
    }
  ]
}
```

---

## Support & Contact

For API issues or questions:
- **Email:** api-support@citrineos.com
- **Documentation:** https://docs.citrineos.com
- **Status Page:** https://status.citrineos.com

---

## Changelog

### Version 2.0 (June 2026)
- Added comprehensive payment flow
- Added live charging monitoring
- Enhanced error handling
- Added race condition protection

### Version 1.0 (May 2026)
- Initial release
- Basic booking flow
- Station and charger management

---

**End of Documentation**
