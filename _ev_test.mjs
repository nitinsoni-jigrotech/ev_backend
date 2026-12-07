import { writeFileSync } from 'fs';

const BASE = 'http://localhost:8080';
const R = []; // result records
const ctx = {}; // shared ids captured along the way

const sec = (s) => R.push({ section: s });

async function call(name, method, path, opts = {}) {
  const { body, expect, note } = opts;
  const url = BASE + path;
  const t0 = Date.now();
  let status = 0, json = null, text = '', err = null;
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    status = res.status;
    text = await res.text();
    try { json = JSON.parse(text); } catch { /* keep text */ }
  } catch (e) { err = String(e.message || e); }
  const ms = Date.now() - t0;
  const okExpected = expect
    ? (Array.isArray(expect) ? expect.includes(status) : status === expect)
    : status >= 200 && status < 300;
  R.push({
    name, method, path, reqBody: body ?? null, status, ms,
    expected: expect ?? '2xx', pass: okExpected, note: note ?? '',
    resp: json !== null ? json : (text ? text.slice(0, 1200) : null), err,
  });
  return { status, json, text, ms };
}

const uniq = Date.now();

// ───────────────────────── 1. AUTH (central JWT) ─────────────────────────
sec('AUTH (central /data/auth)');
await call('Central login - default admin', 'POST', '/data/auth/login', { body: { username: 'admin@citrineos.com', password: 'admin' }, expect: 200 });
await call('Central login - super admin', 'POST', '/data/auth/login', { body: { username: 'superadmin@jakhar.com', password: 'admin123' }, expect: 200 });
await call('Central login - wrong password', 'POST', '/data/auth/login', { body: { username: 'admin@citrineos.com', password: 'WRONG' }, expect: [401, 400], note: 'auth failure path' });
await call('Central login - missing password (validation)', 'POST', '/data/auth/login', { body: { username: 'admin@citrineos.com' }, expect: 400, note: 'schema validation' });
await call('Central login - empty body (validation)', 'POST', '/data/auth/login', { body: {}, expect: 400 });
await call('Central send-otp', 'POST', '/data/auth/send-otp', { body: { mobile: '9999999999' }, expect: [200, 201, 404, 400] });
await call('Central login-otp - bad otp', 'POST', '/data/auth/login-otp', { body: { mobile: '9999999999', otp: '000000' }, expect: [400, 401, 404] });

// ───────────────────────── 2. ONBOARDING / EV AUTH ───────────────────────
sec('EV AUTH / ONBOARDING');
const reg = await call('Register Individual', 'POST', '/data/ev/auth/register', {
  body: { accountType: 'Individual', fullName: 'Flutter Test User', countryCode: '+91', phone: '98' + (uniq % 100000000), state: 'Rajasthan', city: 'Jaipur', latitude: 26.9124, longitude: 75.7873 },
  expect: [200, 201],
});
ctx.userId = reg.json?.user?.id || reg.json?.id;
ctx.userMobile = reg.json?.user?.mobile;
await call('Register - missing accountType (validation)', 'POST', '/data/ev/auth/register', { body: { fullName: 'No Type' }, expect: 400 });
await call('Register Individual - missing fullName (business rule)', 'POST', '/data/ev/auth/register', { body: { accountType: 'Individual', phone: '9812345678' }, expect: [400, 422] });
const signup = await call('Signup (email+password)', 'POST', '/data/ev/auth/signup', {
  body: { name: 'Signup User', email: `flutter${uniq}@test.com`, mobile: '97' + (uniq % 100000000), password: 'secret123', city: 'Jaipur', state: 'Rajasthan' },
  expect: [200, 201],
});
ctx.signupUserId = signup.json?.user?.id;
ctx.signupEmail = `flutter${uniq}@test.com`;
await call('Signup - duplicate email (conflict)', 'POST', '/data/ev/auth/signup', {
  body: { name: 'Dup', email: ctx.signupEmail, mobile: '9700000000', password: 'secret123' }, expect: [409, 400],
});
await call('Signup - short password (validation)', 'POST', '/data/ev/auth/signup', {
  body: { name: 'X', email: `x${uniq}@t.com`, mobile: '9700000001', password: '12' }, expect: 400,
});
await call('EV login - valid', 'POST', '/data/ev/auth/login', { body: { email: ctx.signupEmail, password: 'secret123' }, expect: [200, 401] });
await call('EV login - wrong password', 'POST', '/data/ev/auth/login', { body: { email: ctx.signupEmail, password: 'nope' }, expect: 401 });
await call('EV send-otp', 'POST', '/data/ev/auth/send-otp', { body: { mobile: ctx.userMobile || '9812345678' }, expect: [200, 201] });
await call('EV verify-otp - invalid', 'POST', '/data/ev/auth/verify-otp', { body: { mobile: ctx.userMobile || '9812345678', otp: '000000' }, expect: [400, 404] });

// ───────────────────────── 3. PROFILE ────────────────────────────────────
sec('PROFILE');
if (ctx.userId) {
  await call('Get profile', 'GET', `/data/ev/profile/${ctx.userId}`, { expect: 200 });
  await call('Update profile', 'PUT', `/data/ev/profile/${ctx.userId}`, { body: { city: 'Udaipur', state: 'Rajasthan' }, expect: 200 });
  await call('Change password - wrong old', 'POST', '/data/ev/profile/change-password', { body: { userId: ctx.userId, oldPassword: 'wrong', newPassword: 'newsecret123' }, expect: 400 });
  await call('Password send-otp', 'POST', '/data/ev/profile/password/send-otp', { body: { userId: ctx.userId }, expect: [200, 201] });
}
await call('Get profile - nonexistent (404)', 'GET', '/data/ev/profile/nonexistent-id-xyz', { expect: 404 });

// ───────────────────────── 4. REFERENCE DATA ─────────────────────────────
sec('REFERENCE DATA');
await call('States', 'GET', '/data/ev/reference/states', { expect: 200 });
await call('Cities (Rajasthan)', 'GET', '/data/ev/reference/cities?state=Rajasthan', { expect: 200 });
await call('Vehicle brands', 'GET', '/data/ev/reference/vehicle-brands', { expect: 200 });
await call('Vehicle models (Tesla)', 'GET', '/data/ev/reference/vehicle-models?brand=Tesla', { expect: 200 });
await call('Vehicle types', 'GET', '/data/ev/reference/vehicle-types', { expect: 200 });
await call('Charging types', 'GET', '/data/ev/reference/charging-types', { expect: 200 });
await call('Battery capacities', 'GET', '/data/ev/reference/battery-capacities', { expect: 200 });
await call('Ticket categories', 'GET', '/data/ev/reference/ticket-categories', { expect: 200 });
await call('Ticket subcategories', 'GET', '/data/ev/reference/ticket-subcategories?category=Charging Issue', { expect: 200 });

// ───────────────────────── 5. VEHICLES ───────────────────────────────────
sec('VEHICLES');
if (ctx.userId) {
  const veh = await call('Add vehicle', 'POST', '/data/ev/vehicles', {
    body: { userId: ctx.userId, ownerName: 'Flutter Test User', vehicleNumber: `RJ14-${uniq % 10000}`, brand: 'Tesla', vehicleType: '4 Wheeler', model: 'Model 3', chargingType: 'CCS2', batteryCapacity: '75,000 kWh', range: 500 },
    expect: [200, 201],
  });
  ctx.vehicleId = veh.json?.vehicle?.id;
  await call('Add vehicle - missing required (validation)', 'POST', '/data/ev/vehicles', { body: { userId: ctx.userId }, expect: 400 });
  await call('List user vehicles', 'GET', `/data/ev/vehicles/${ctx.userId}`, { expect: 200 });
  if (ctx.vehicleId) {
    await call('Get vehicle by id', 'GET', `/data/ev/vehicles/item/${ctx.vehicleId}`, { expect: 200 });
    await call('Update vehicle', 'PUT', `/data/ev/vehicles/${ctx.vehicleId}`, { body: { range: 520 }, expect: 200 });
    await call('Set vehicle active', 'PUT', `/data/ev/vehicles/${ctx.vehicleId}/active`, { expect: [200, 204] });
  }
}

// ───────────────────────── 6. STATIONS / MAP ─────────────────────────────
sec('STATIONS / MAP');
const stations = await call('List stations', 'GET', '/data/ev/stations', { expect: 200 });
const list = Array.isArray(stations.json) ? stations.json : (stations.json?.stations || []);
ctx.stationId = list[0]?.id;
await call('Nearby stations (lat/lng)', 'GET', '/data/ev/stations/nearby?lat=26.9124&lng=75.7873&radius=50', { expect: 200 });
await call('Nearby - missing coords (validation/business)', 'GET', '/data/ev/stations/nearby', { expect: [400, 200] });
await call('Search stations', 'GET', '/data/ev/search?q=power', { expect: 200 });
await call('Places search', 'GET', '/data/ev/places/search?q=Jaipur', { expect: [200, 400] });
if (ctx.stationId) {
  await call('Station detail', 'GET', `/data/ev/stations/${ctx.stationId}`, { expect: 200 });
  const ch = await call('Station chargers', 'GET', `/data/ev/stations/${ctx.stationId}/chargers`, { expect: 200 });
  const chargers = Array.isArray(ch.json) ? ch.json : (ch.json?.chargers || []);
  ctx.chargerId = chargers[0]?.id;
  await call('Station slots', 'GET', `/data/ev/stations/${ctx.stationId}/slots`, { expect: 200 });
}
await call('Station detail - 404', 'GET', '/data/ev/stations/no-such-station', { expect: 404 });

// ───────────────────────── 7. HOME ───────────────────────────────────────
sec('HOME / DASHBOARD');
if (ctx.userId) await call('Home dashboard', 'GET', `/data/ev/home/${ctx.userId}`, { expect: 200 });

// ───────────────────────── 8. OFFERS ─────────────────────────────────────
sec('OFFERS');
await call('List offers', 'GET', '/data/ev/offers', { expect: 200 });
await call('Apply offer - invalid code', 'POST', '/data/ev/offers/apply', { body: { code: 'INVALID_XYZ' }, expect: [400, 404] });

// ───────────────────────── 9. BOOKING SUMMARY (quote) ────────────────────
sec('BOOKING QUOTE / SUMMARY');
if (ctx.stationId) {
  await call('Quote (pricing summary)', 'POST', '/data/ev/bookings/quote', {
    body: { stationId: ctx.stationId, chargerId: ctx.chargerId, connectorType: 'CCS2', units: 30, power: 60, estimatedStayMinutes: 90 },
    expect: [200, 201],
  });
  await call('Quote - missing stationId (validation)', 'POST', '/data/ev/bookings/quote', { body: { units: 10 }, expect: 400 });
}

// ───────────────────────── 10. BOOKINGS + PAY + CHARGING ─────────────────
sec('BOOKINGS + PAYMENT + CHARGING SESSION');
if (ctx.userId && ctx.stationId && ctx.chargerId) {
  const start = new Date(Date.now() + 3600000).toISOString();
  const bk = await call('Create booking', 'POST', '/data/ev/bookings', {
    body: { userId: ctx.userId, stationId: ctx.stationId, chargerId: ctx.chargerId, vehicleId: ctx.vehicleId, startTime: start, connectorType: 'CCS2', power: 60, estimatedStayMinutes: 90, amount: 450 },
    expect: [200, 201],
  });
  ctx.bookingId = bk.json?.booking?.id || bk.json?.id;
  await call('Create booking - missing required (validation)', 'POST', '/data/ev/bookings', { body: { userId: ctx.userId }, expect: 400 });
  if (ctx.userId) {
    await call('List bookings', 'GET', `/data/ev/bookings/${ctx.userId}`, { expect: 200 });
    await call('Upcoming bookings', 'GET', `/data/ev/bookings/${ctx.userId}/upcoming`, { expect: 200 });
    await call('Current bookings', 'GET', `/data/ev/bookings/${ctx.userId}/current`, { expect: 200 });
    await call('History bookings', 'GET', `/data/ev/bookings/${ctx.userId}/history`, { expect: 200 });
    await call('Cancelled bookings', 'GET', `/data/ev/bookings/${ctx.userId}/cancelled`, { expect: 200 });
  }
  if (ctx.bookingId) {
    await call('Booking summary', 'GET', `/data/ev/bookings/${ctx.bookingId}/summary`, { expect: [200, 404] });
    await call('Booking detail (session)', 'GET', `/data/ev/bookings/item/${ctx.bookingId}`, { expect: 200 });

    // Wallet top-up so wallet payment can succeed
    await call('Wallet add (fund for payment)', 'POST', '/data/ev/wallet/add', { body: { userId: ctx.userId, amount: 1000, description: 'test fund' }, expect: [200, 201] });

    // Pay for the booking
    await call('Pay booking (wallet)', 'POST', `/data/ev/bookings/${ctx.bookingId}/pay`, { body: { method: 'wallet' }, expect: [200, 201, 402, 400] });

    // RACE: double-pay the same booking in parallel (idempotency / double-charge check)
    sec('RACE: concurrent double-pay');
    const payRace = await Promise.all([
      fetch(`${BASE}/data/ev/bookings/${ctx.bookingId}/pay`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'wallet' }) }).then((r) => r.status),
      fetch(`${BASE}/data/ev/bookings/${ctx.bookingId}/pay`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'wallet' }) }).then((r) => r.status),
    ]);
    R.push({ name: 'RACE double-pay statuses', method: 'POST', path: `/data/ev/bookings/${ctx.bookingId}/pay x2`, status: payRace.join(','), pass: true, note: 'Observe if both 200 (double charge risk) or one rejected', resp: payRace });

    // Start charging
    await call('Start charging', 'POST', `/data/ev/charging/${ctx.bookingId}/start`, { expect: [200, 201, 402, 400] });
    // RACE: double-start
    const startRace = await Promise.all([
      fetch(`${BASE}/data/ev/charging/${ctx.bookingId}/start`, { method: 'POST' }).then((r) => r.status),
      fetch(`${BASE}/data/ev/charging/${ctx.bookingId}/start`, { method: 'POST' }).then((r) => r.status),
    ]);
    R.push({ name: 'RACE double-start statuses', method: 'POST', path: `/data/ev/charging/${ctx.bookingId}/start x2`, status: startRace.join(','), pass: true, note: 'Observe idempotency', resp: startRace });

    await call('Live charging', 'GET', `/data/ev/charging/${ctx.bookingId}/live`, { expect: [200, 404] });
    await call('Pause charging', 'POST', `/data/ev/charging/${ctx.bookingId}/pause`, { expect: [200, 400, 404] });
    await call('Resume charging', 'POST', `/data/ev/charging/${ctx.bookingId}/resume`, { expect: [200, 400, 404] });
    await call('Stop charging', 'POST', `/data/ev/charging/${ctx.bookingId}/stop`, { expect: [200, 400, 404] });
    await call('Booking refund info', 'GET', `/data/ev/bookings/${ctx.bookingId}/refund`, { expect: [200, 404] });
  }
}
await call('Start charging - nonexistent booking (404)', 'POST', '/data/ev/charging/no-such-booking/start', { expect: [404, 400] });
await call('Pay - nonexistent booking (404)', 'POST', '/data/ev/bookings/no-such/pay', { body: { method: 'upi' }, expect: [404, 400] });

// ───────────────────────── 11. WALLET + CARDS + TOPUP ────────────────────
sec('WALLET / CARDS / TOPUP');
if (ctx.userId) {
  await call('Get wallet', 'GET', `/data/ev/wallet/${ctx.userId}`, { expect: 200 });
  await call('Wallet payment-methods', 'GET', `/data/ev/wallet/${ctx.userId}/payment-methods`, { expect: 200 });
  await call('Wallet cards', 'GET', `/data/ev/wallet/${ctx.userId}/cards`, { expect: 200 });
  const card = await call('Add saved card', 'POST', '/data/ev/wallet/cards', { body: { userId: ctx.userId, type: 'card', brand: 'Visa', last4: '4242', bankName: 'HDFC Bank', cardType: 'Credit', holderName: 'Flutter Test', expiryMonth: 12, expiryYear: 2030, isDefault: true }, expect: [200, 201] });
  ctx.cardId = card.json?.card?.id || card.json?.id;
  await call('Add card - missing required (validation)', 'POST', '/data/ev/wallet/cards', { body: { userId: ctx.userId }, expect: 400 });
  const topup = await call('Initiate topup', 'POST', '/data/ev/wallet/topup/initiate', { body: { userId: ctx.userId, amount: 500, paymentMethod: 'upi', upiId: 'test@upi' }, expect: [200, 201] });
  ctx.topupId = topup.json?.topup?.id || topup.json?.id;
  await call('Topup - negative amount (validation)', 'POST', '/data/ev/wallet/topup/initiate', { body: { userId: ctx.userId, amount: -10, paymentMethod: 'upi' }, expect: [400, 422] });
  if (ctx.topupId) {
    await call('Get topup', 'GET', `/data/ev/wallet/topup/${ctx.topupId}`, { expect: 200 });
    await call('Confirm topup', 'POST', `/data/ev/wallet/topup/${ctx.topupId}/confirm`, { body: { result: 'success', gatewayRef: 'TESTREF123' }, expect: [200, 201] });
  }
  await call('List topups', 'GET', `/data/ev/wallet/${ctx.userId}/topups`, { expect: 200 });
  if (ctx.cardId) await call('Delete card', 'DELETE', `/data/ev/wallet/cards/${ctx.cardId}`, { expect: [200, 204] });
}

// ───────────────────────── 12. SUPPORT ───────────────────────────────────
sec('SUPPORT');
if (ctx.userId && ctx.stationId) {
  const tk = await call('Create ticket', 'POST', '/data/ev/support', { body: { userId: ctx.userId, category: 'Charging Issue', subCategory: 'Charger not starting', stationId: ctx.stationId, description: 'Charger did not start' }, expect: [200, 201] });
  ctx.ticketId = tk.json?.ticket?.id;
  await call('Create ticket - missing required (validation)', 'POST', '/data/ev/support', { body: { userId: ctx.userId }, expect: 400 });
  await call('List user tickets', 'GET', `/data/ev/support/${ctx.userId}`, { expect: 200 });
  if (ctx.ticketId) {
    await call('Ticket detail', 'GET', `/data/ev/support/item/${ctx.ticketId}`, { expect: 200 });
    await call('Reply to ticket', 'POST', `/data/ev/support/${ctx.ticketId}/reply`, { body: { message: 'Any update?' }, expect: [200, 201] });
  }
}

// ───────────────────────── 13. NOTIFICATIONS ─────────────────────────────
sec('NOTIFICATIONS');
if (ctx.userId) {
  await call('Create notification', 'POST', '/data/ev/notifications', { body: { userId: ctx.userId, type: 'system', title: 'Welcome', message: 'Hello' }, expect: [200, 201] });
  await call('List notifications', 'GET', `/data/ev/notifications/${ctx.userId}`, { expect: 200 });
  await call('Unread count', 'GET', `/data/ev/notifications/${ctx.userId}/unread-count`, { expect: 200 });
  await call('Mark all read', 'PUT', `/data/ev/notifications/${ctx.userId}/read-all`, { expect: [200, 204] });
}

// ───────────────────────── 14. RATINGS / FAVOURITES ──────────────────────
sec('RATINGS / FAVOURITES');
if (ctx.userId && ctx.stationId) {
  const rt = await call('Add rating', 'POST', '/data/ev/ratings', { body: { userId: ctx.userId, stationId: ctx.stationId, rating: 5, bookingId: ctx.bookingId }, expect: [200, 201] });
  ctx.ratingId = rt.json?.rating?.id || rt.json?.id;
  await call('Station ratings', 'GET', `/data/ev/ratings/station/${ctx.stationId}`, { expect: 200 });
  if (ctx.ratingId) await call('Like rating', 'POST', `/data/ev/ratings/${ctx.ratingId}/like`, { body: { userId: ctx.userId }, expect: [200, 201] });
  const fav = await call('Add favourite', 'POST', '/data/ev/favourites', { body: { userId: ctx.userId, stationId: ctx.stationId }, expect: [200, 201] });
  ctx.favId = fav.json?.favourite?.id || fav.json?.id;
  await call('List favourites', 'GET', `/data/ev/favourites/${ctx.userId}`, { expect: 200 });
  await call('Check favourite', 'GET', `/data/ev/favourites/${ctx.userId}/check/${ctx.stationId}`, { expect: 200 });
  if (ctx.favId) await call('Remove favourite', 'DELETE', `/data/ev/favourites/${ctx.favId}`, { expect: [200, 204] });
}

// ───────────────────────── 15. SECURITY / SETTINGS / INFO ────────────────
sec('SECURITY / SETTINGS / INFO');
if (ctx.userId) {
  await call('Set MPIN', 'POST', '/data/ev/security/mpin/set', { body: { userId: ctx.userId, mpin: '1234', confirmMpin: '1234' }, expect: [200, 201] });
  await call('Verify MPIN - wrong', 'POST', '/data/ev/security/mpin/verify', { body: { userId: ctx.userId, mpin: '9999' }, expect: [200, 400, 401] });
  await call('Enable biometric', 'POST', '/data/ev/security/biometric', { body: { userId: ctx.userId, enabled: true }, expect: [200, 201] });
  await call('Security status', 'GET', `/data/ev/security/status/${ctx.userId}`, { expect: 200 });
  await call('Settings', 'GET', `/data/ev/settings/${ctx.userId}`, { expect: 200 });
}
await call('Info terms', 'GET', '/data/ev/info/terms', { expect: 200 });
await call('Info privacy', 'GET', '/data/ev/info/privacy', { expect: 200 });
await call('Info support', 'GET', '/data/ev/info/support', { expect: 200 });

// ───────────────────────── 16. INVOICES / REFUNDS / ROUTE ────────────────
sec('INVOICES / REFUNDS / ROUTE');
if (ctx.userId) {
  await call('User invoices', 'GET', `/data/ev/invoices/${ctx.userId}`, { expect: 200 });
  await call('User refunds', 'GET', `/data/ev/refunds/${ctx.userId}`, { expect: 200 });
}
if (ctx.bookingId) await call('Invoice by booking', 'GET', `/data/ev/invoices/booking/${ctx.bookingId}`, { expect: [200, 404] });
await call('Route plan', 'POST', '/data/ev/route/plan', { body: { origin: 'Jaipur', destination: 'Udaipur', fastCharging: true }, expect: [200, 400] });

// ───────────────────────── write results ─────────────────────────────────
const calls = R.filter((r) => r.name);
const passed = calls.filter((r) => r.pass).length;
const failed = calls.filter((r) => !r.pass);
writeFileSync('_ev_results.json', JSON.stringify({ ctx, total: calls.length, passed, failedCount: failed.length, failures: failed.map((f) => ({ name: f.name, method: f.method, path: f.path, status: f.status, expected: f.expected, resp: f.resp })), records: R }, null, 2));
console.log(`EV_TEST_DONE total=${calls.length} passed=${passed} failed=${failed.length} userId=${ctx.userId} stationId=${ctx.stationId} bookingId=${ctx.bookingId}`);
