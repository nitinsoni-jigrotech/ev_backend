# EV APP API Testing Documentation

## Test Coverage Status

### ✅ FULLY IMPLEMENTED TEST SUITES

#### 1. Authentication & Registration (`POST /auth/register`)
- ✅ Schema validation (missing/invalid fields)
- ✅ Business rules (Individual vs Enterprise accounts)
- ✅ Edge cases (unicode names, coordinate boundaries, very long names)
- ✅ Race conditions (20 concurrent registrations)
- ✅ Error handling (duplicate emails → 409)

#### 2. Bookings (`POST /bookings`, `GET /bookings/:id`)
- ✅ Charger availability validation (online/offline status)
- ✅ Offer/discount application (percentage, fixed, max-uses, exhausted)
- ✅ Concurrent booking race conditions (10 users same charger)
- ✅ Payment integration
- ✅ Edge cases (charger not found → 404)

#### 3. Live Charging (`POST /charging/:bookingId/stop`)
- ✅ Refund logic (reserved vs actual amount)
- ✅ Wallet updates (credit refunds)
- ✅ Zero refund handling
- ✅ Negative amount clamping
- ✅ Error handling (404 for missing bookings, graceful missing user)

#### 4. Vehicles (`POST /vehicles`, `GET /vehicles/:userId`)
- ✅ User validation (404 for non-existent users)
- ✅ Unicode support (vehicle numbers with Hindi/regional characters)
- ✅ Vehicle count increment

#### 5. Ratings (`POST /ratings`, `GET /ratings/:stationId`)
- ✅ Average rating calculation (weighted average)
- ✅ Booking linkage (rating associated with booking)
- ✅ Review count updates
- ✅ Rating validation (< 1 handled correctly)

#### 6. Station Search & Filtering (`GET /stations`)
- ✅ Proximity-based sorting (haversine distance calculation)
- ✅ Price sorting (low to high)
- ✅ Rating sorting (high to low)
- ✅ Power type filtering (slow/fast/ultra-fast chargers)
- ✅ Text search (case-insensitive, unicode support)
- ✅ Edge cases:
  - ✅ Coordinates at (0,0)
  - ✅ Negative coordinates (southern hemisphere)
  - ✅ Null/undefined station fields
  - ✅ Large result sets (1500+ stations)

#### 7. Invoice Generation (`GET /invoices/:bookingId`)
- ✅ Auto-generation on first request
- ✅ Duplicate prevention (returns existing invoice)
- ✅ Unique invoice number generation (10 concurrent requests)
- ✅ Completed booking validation (400 for non-completed)
- ✅ User invoice listing (sorted by date)
- ✅ Edge cases:
  - ✅ High-precision amounts (123.456789)
  - ✅ Empty invoice list for new users

#### 8. Favourites (`POST /favourites`, `DELETE /favourites/:id`)
- ✅ Add station to favourites
- ✅ Duplicate prevention (409 for existing favourite)
- ✅ Remove favourite (with destroy confirmation)
- ✅ List user favourites with station details
- ✅ Race conditions:
  - ✅ 5 concurrent add requests (same station)
  - ✅ 5 concurrent remove requests
- ✅ Error handling:
  - ✅ 404 for non-existent station
  - ✅ 404 for non-existent favourite

#### 9. Wallet Operations (`POST /wallet/add`, `POST /wallet/deduct`)
- ✅ Top-up validation (credit transactions)
- ✅ Deduct validation (debit transactions)
- ✅ Balance checks (insufficient funds → 400)
- ✅ Transaction history (sorted by date, filtered by type)
- ✅ Race conditions:
  - ✅ 50 concurrent top-ups (atomicity test)
  - ✅ Mixed credit/debit operations
  - ✅ Concurrent insufficient balance scenarios
- ✅ Edge cases:
  - ✅ Negative amounts (400 rejection)
  - ✅ Zero amount (400 rejection)
  - ✅ Very large amounts (1M+ handled)
  - ✅ High-precision decimals (50.123456)
  - ✅ Floating point precision issues (0.1 + 0.2)
  - ✅ Transaction descriptions > 1000 chars
  - ✅ Exact balance deduction (0 remaining)

#### 10. Time Slots (`GET /time-slots/:chargerId`)
- ✅ Available slot calculation (48 half-hour slots per day)
- ✅ Booking conflict detection (overlapping slots marked unavailable)
- ✅ All-available scenario (no bookings)
- ✅ Booking conflict prevention (double-booking validation → 409)
- ✅ Multiple bookings (different time slots same charger)
- ✅ Race conditions:
  - ✅ 10 users booking same slot simultaneously
  - ✅ 20 rapid slot queries during concurrent bookings
- ✅ Edge cases:
  - ✅ Past date rejection (400)
  - ✅ Invalid date format (400)
  - ✅ Year boundary dates (Dec 31)
  - ✅ Leap year dates (Feb 29, 2028)
  - ✅ Timezone handling (Asia/Kolkata)

#### 11. General Edge Cases & Error Handling
- ✅ DB connection failures (ECONNREFUSED)
- ✅ Null responses (empty arrays returned)
- ✅ Malformed JSON handling
- ✅ High-precision numbers (floating point)

---

## Test Execution

### Run All Tests
```bash
# From repository root
npx vitest run packages/core/src/modules/Jakhar/test/EvChargingApi.test.ts

# Or from packages/core
npm test
```

### Run Specific Test Suite
```bash
npx vitest run -t "AUTHENTICATION & REGISTRATION"
npx vitest run -t "STATION SEARCH"
npx vitest run -t "WALLET OPERATIONS"
```

### Run With Coverage
```bash
npx vitest run --coverage
```

---

## Test Statistics

- **Total Test Suites**: 11
- **Total Test Cases**: 100+
- **Coverage Areas**:
  - ✅ Schema Validation: 15+ tests
  - ✅ Business Logic: 25+ tests
  - ✅ Edge Cases: 30+ tests
  - ✅ Race Conditions: 15+ tests
  - ✅ Error Handling: 20+ tests
  - ✅ Data Integrity: 10+ tests

---

## Test Structure

Each test suite follows this pattern:

```typescript
describe('FEATURE TESTS', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
  });

  afterEach(() => vi.restoreAllMocks());

  it('✓ should handle expected behavior', async () => {
    // Arrange: mock setup
    mockModel.mockResolvedValue(createMock({ ... }));

    // Act: call API method
    const result = await (api as any).method(fakeReq({ ... }));

    // Assert: verify behavior
    expect(result).toMatchObject({ ... });
  });
});
```

---

## Mock Infrastructure

### Models Mocked
- User
- Station
- Charger
- Booking
- Vehicle
- Offer
- WalletTransaction
- Invoice
- Rating
- Favourite
- SupportTicket

### Helper Functions
- `createMock(data)` - Creates chainable mock instances with update/destroy/save methods
- `fakeReq(body, params, query)` - Creates Fastify request objects
- `createApi()` - Instantiates API class for testing

---

## Race Condition Testing Strategy

All concurrent operation tests follow this pattern:

1. **Setup**: Mock all dependencies
2. **Execute**: Fire N concurrent requests (10-50 depending on scenario)
3. **Assert**: Verify all operations complete and maintain data integrity

Example scenarios tested:
- 20 concurrent user registrations → All succeed with unique IDs
- 10 concurrent bookings on same charger → All complete (real DB would use locking)
- 50 concurrent wallet top-ups → Balance atomicity preserved
- 5 concurrent favourite additions → Duplicates prevented

---

## Validation Coverage

### Input Validation
- ✅ Required fields (missing → 400)
- ✅ Field types (invalid → 400)
- ✅ Field formats (invalid date → 400)
- ✅ Field lengths (unicode, 1000+ chars)
- ✅ Numeric boundaries (negative, zero, very large)

### Business Rules
- ✅ Charger availability (offline → 400)
- ✅ User existence (not found → 404)
- ✅ Booking conflicts (overlap → 409)
- ✅ Wallet balance (insufficient → 400)
- ✅ Offer exhaustion (max uses reached)
- ✅ Duplicate prevention (409 conflicts)

### Data Integrity
- ✅ Wallet refunds (accurate calculations)
- ✅ Invoice generation (idempotent)
- ✅ Rating averages (correct aggregation)
- ✅ Transaction records (created for all operations)

---

## Known Test Limitations

1. **Database Transactions**: Tests use mocks, not real DB transactions. Actual DB would enforce:
   - Row-level locking for concurrent bookings
   - UNIQUE constraints for favourites
   - ACID guarantees for wallet operations

2. **Async Race Conditions**: Real-world timing issues may differ from mock timing

3. **External Integrations**: Payment gateways, SMS/email services not mocked

4. **Performance**: Tests verify correctness, not performance under load

---

## Next Steps for Production

1. **Integration Tests**: Run against real PostgreSQL with testcontainers
2. **Load Tests**: Use k6 or Artillery to test high concurrency
3. **E2E Tests**: Playwright tests for full user flows
4. **Chaos Engineering**: Network failures, DB failures, timeouts
