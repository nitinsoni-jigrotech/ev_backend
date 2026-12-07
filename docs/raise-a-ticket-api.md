# Raise a Ticket — Frontend API Integration Guide

This guide documents every API the **Raise a Ticket** screen (and the related
ticket history / detail screens) needs, in the order the UI uses them.

All behaviour below is covered by the integration suite at
`packages/core/src/modules/Jakhar/src/module/EvAppDataApi.tickets.spec.ts`
(33 tests: validation, edge cases, error handling, race conditions).

---

## Conventions

| | |
|---|---|
| Base URL | `http://localhost:8080` |
| Path prefix | `/data/ev` |
| Content type | `application/json` (request and response) |
| Success status | **`200 OK`** (note: not `201`) |
| Auth | These EV-app endpoints are currently **public** — no `Authorization` header is required. See [Security note](#security-note). |

Read the HTTP **status code** first, then the JSON `message` field. Every error
response carries a human-readable `message`.

---

## Screen → API map

| UI element | Method & endpoint | Purpose |
|---|---|---|
| "Issue Category" dropdown | `GET /reference/ticket-categories` | top-level categories |
| "Sub Category" dropdown | `GET /reference/ticket-subcategories?category=…` | sub-categories for the chosen category |
| "Location / Station" dropdown | `GET /stations` | approved stations |
| "Charger (Optional)" dropdown | `GET /stations/{stationId}/chargers` | online chargers at the chosen station |
| "Submit Ticket" button | `POST /support` | create the ticket |
| Ticket history list | `GET /support/{userId}` | a user's tickets |
| Ticket detail | `GET /support/item/{id}` | single ticket + messages |
| Reply on detail | `POST /support/{id}/reply` | append a message |

---

## 1. Populate the dropdowns

### 1.1 Issue Category

```
GET /data/ev/reference/ticket-categories
```

**200**
```json
{
  "categories": [
    "Payment Issue",
    "Charging Issue",
    "Booking Issue",
    "App / Technical Issue",
    "Account Issue",
    "Other"
  ]
}
```

### 1.2 Sub Category (depends on the selected category)

```
GET /data/ev/reference/ticket-subcategories?category=Payment%20Issue
```

**200**
```json
{
  "category": "Payment Issue",
  "subCategories": [
    "Refund not received",
    "Double charged",
    "Amount deducted but session failed",
    "Incorrect amount charged",
    "Wallet not updated"
  ]
}
```

Notes:
- URL-encode the category (`Payment Issue` → `Payment%20Issue`).
- An unknown category returns `200` with `"subCategories": []` (no error) — clear the dependent dropdown when this happens.
- Calling it **without** `category` returns every sub-category flattened (`{ "subCategories": [...] }`). Prefer fetching per selected category.

### 1.3 Location / Station

```
GET /data/ev/stations
```

**200** — array of approved stations. Relevant fields for the dropdown:

| Field | Type | Use |
|---|---|---|
| `id` | string | send as `stationId` |
| `name` | string | label |
| `city` | string | label |
| `state` | string | label |
| `availableChargers` | number | optional badge |

Build the label the UI shows as `` `${name}, ${city}, ${state}` `` → e.g. `Green Park Hub, Bengaluru, Karnataka`.

### 1.4 Charger (optional, depends on the selected station)

```
GET /data/ev/stations/{stationId}/chargers
```

Returns the **online** chargers at that station. Relevant fields:

| Field | Type | Use |
|---|---|---|
| `id` | string | send as `chargerId` |
| `type` | string | label (`AC` / `DC`) |
| `power` | number | label (kW) |

Build the label like `` `${type} fast Charger ${power}kW - ${id}` `` → e.g. `DC fast Charger 60kW - CHG1007`.

> Re-fetch this list whenever the station changes, and reset the charger field. The server rejects a charger that doesn't belong to the selected station (see errors below).

---

## 2. Submit the ticket

```
POST /data/ev/support
Content-Type: application/json
```

### Request body

| Field | Type | Required | UI label | Notes |
|---|---|:---:|---|---|
| `userId` | string | ✅ | (from session) | the logged-in EV user id |
| `category` | string | ✅ | Issue Category | must be non-empty |
| `subCategory` | string | ✅ | Sub Category | must be non-empty |
| `stationId` | string | ✅ | Location / Station | must reference an existing station |
| `description` | string | ✅ | Description | must be non-empty |
| `chargerId` | string | ⬜ | Charger | if sent, must belong to `stationId` |
| `transactionId` | string | ⬜ | Transaction Id | free text, e.g. `TXN1234567890` |
| `attachment` | string | ⬜ | Attachment | a URL/path — see [Attachments](#3-attachment-handling) |
| `contactEmail` | string (email) | ⬜ | Preferred Contact → Email | must be a valid email if sent |
| `contactPhone` | string | ⬜ | Preferred Contact → Phone | free text |
| `subject` | string | ⬜ | — | auto-derived as `"{category} - {subCategory}"` when omitted |

### Example request

```json
{
  "userId": "user-123",
  "category": "Payment Issue",
  "subCategory": "Refund not received",
  "stationId": "st-1",
  "chargerId": "ch-1",
  "transactionId": "TXN1234567890",
  "description": "I was charged ₹500 but my session amount shows ₹420. When will I receive my refund?",
  "attachment": "https://cdn.example.com/uploads/invoice-9f2.png",
  "contactEmail": "support@example.com",
  "contactPhone": "+919876543210"
}
```

### Success — `200 OK`

```json
{
  "message": "Support ticket created",
  "ticket": {
    "id": "0d6f1e2c-7b3a-4f9d-9c1e-2a5b8c4d6e7f",
    "userId": "user-123",
    "subject": "Payment Issue - Refund not received",
    "category": "Payment Issue",
    "subCategory": "Refund not received",
    "stationId": "st-1",
    "chargerId": "ch-1",
    "transactionId": "TXN1234567890",
    "description": "I was charged ₹500 but my session amount shows ₹420. When will I receive my refund?",
    "attachment": "https://cdn.example.com/uploads/invoice-9f2.png",
    "contactEmail": "support@example.com",
    "contactPhone": "+919876543210",
    "status": "open",
    "priority": "medium",
    "messages": [
      { "sender": "user", "text": "I was charged ₹500 …", "timestamp": "2026-06-18T10:00:00.000Z" }
    ],
    "createdAt": "2026-06-18T10:00:00.000Z",
    "updatedAt": "2026-06-18T10:00:00.000Z"
  }
}
```

Behaviour to rely on:
- `status` starts at `"open"`, `priority` at `"medium"`.
- The `description` is seeded as the first entry in `messages` (sender `"user"`).
- Omitted optional fields come back as `null`.

### Validation rules (enforced server-side)

- Missing any required field → `400`.
- `category` / `subCategory` / `description` cannot be empty strings → `400`.
- `contactEmail`, when provided, must be a valid email → `400`.
- A non-string `description` (e.g. an object) → `400`.
- Unknown `stationId` → `400` `"Station not found"`.
- `chargerId` that doesn't exist or belongs to a different station → `400` `"Charger does not belong to the selected station"`.

Mirror these in the form so the user gets inline feedback before submitting.

### Error responses

| HTTP | When | `message` (example) |
|---|---|---|
| `400` | schema validation failed | `body must have required property 'category'` |
| `400` | invalid email | `body/contactEmail must match format "email"` |
| `400` | station doesn't exist | `Station not found` |
| `400` | charger not on this station | `Charger does not belong to the selected station` |
| `500` | unexpected server error | (generic) |

Error body shape (read `message`; `statusCode` is also present):
```json
{ "statusCode": 400, "error": "Bad Request", "message": "Station not found" }
```

---

## 3. Attachment handling

The API stores `attachment` as a **string URL/path**, not a file upload. The UI
hint "Add Screenshot or invoice — JPG/PNG/PDF up to 5MB" maps to this flow:

1. Upload the file to your storage/CDN (or an upload endpoint) → get back a URL.
2. Put that URL in the `attachment` field of the `POST /support` body.

Enforce the file-type/size limits (JPG/PNG/PDF, ≤ 5MB) **client-side** before
uploading. If you don't have an upload destination yet, send the ticket without
`attachment` (it's optional).

---

## 4. Ticket history & detail

### List a user's tickets

```
GET /data/ev/support/{userId}
```
**200** — array of tickets (newest first). Returns `[]` if the user has none.

### Get one ticket

```
GET /data/ev/support/item/{id}
```
- **200** — the ticket object (same shape as above, including `messages`).
- **404** — `{ "message": "Ticket not found" }`.

> Use `/support/item/{id}` for a single ticket — **not** `/support/{id}`, which is the per-user list route.

### Reply to a ticket

```
POST /data/ev/support/{id}/reply
Content-Type: application/json
```

| Field | Type | Required | Notes |
|---|---|:---:|---|
| `message` | string | ✅ | non-empty |
| `sender` | string | ⬜ | defaults to `"user"`; use `"agent"` for support replies |

- **200** → `{ "message": "Reply added", "ticket": { …, "messages": [ …, newMessage ] } }`
- **400** → missing/empty `message`
- **404** → `Ticket not found`

Concurrent replies to the same ticket are serialised server-side (row-locked
transaction), so rapid double-taps won't drop messages.

---

## 5. Error-handling guide (status → UI)

| Status | Suggested UI behaviour |
|---|---|
| `200` | proceed; on create, navigate to the ticket detail / show success toast |
| `400` (validation) | highlight the offending field using `message`; keep the form open |
| `400` (`Station not found`) | the station list is stale — re-fetch `GET /stations` and ask the user to re-select |
| `400` (`Charger does not belong…`) | reset the charger dropdown and re-fetch chargers for the station |
| `404` | the ticket no longer exists — return to the list and refresh |
| `5xx` / network | show a retry affordance; the create call is safe to retry (see below) |

---

## 6. Frontend best practices

- **Prevent double submit:** disable the "Submit Ticket" button while the request is in flight. Each accepted submit creates a new ticket (there is no client idempotency key), so a double-tap would create two tickets.
- **Dependent dropdowns:** when `category` changes, reset `subCategory` and re-fetch 1.2; when `stationId` changes, reset `chargerId` and re-fetch 1.4.
- **Optimistic replies:** you may render the reply immediately and reconcile with the `ticket.messages` array from the response.
- **Trim inputs:** trim `description` before sending so a whitespace-only value doesn't pass as non-empty on the client.

---

## 7. Example: full submit flow (TypeScript / fetch)

```ts
const BASE = "http://localhost:8080/data/ev";

async function loadCategories() {
  const r = await fetch(`${BASE}/reference/ticket-categories`);
  return (await r.json()).categories as string[];
}

async function loadSubCategories(category: string) {
  const r = await fetch(
    `${BASE}/reference/ticket-subcategories?category=${encodeURIComponent(category)}`,
  );
  return (await r.json()).subCategories as string[];
}

async function loadStations() {
  const r = await fetch(`${BASE}/stations`);
  return await r.json(); // [{ id, name, city, state, ... }]
}

async function loadChargers(stationId: string) {
  const r = await fetch(`${BASE}/stations/${stationId}/chargers`);
  return await r.json(); // [{ id, type, power, ... }]
}

async function raiseTicket(form: {
  userId: string;
  category: string;
  subCategory: string;
  stationId: string;
  description: string;
  chargerId?: string;
  transactionId?: string;
  attachment?: string;
  contactEmail?: string;
  contactPhone?: string;
}) {
  const res = await fetch(`${BASE}/support`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(form),
  });

  const data = await res.json();
  if (!res.ok) {
    // data.message is safe to surface to the user
    throw new Error(data.message ?? "Failed to create ticket");
  }
  return data.ticket;
}
```

### curl

```bash
curl -X POST http://localhost:8080/data/ev/support \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "user-123",
    "category": "Payment Issue",
    "subCategory": "Refund not received",
    "stationId": "st-1",
    "description": "Charged 500 but session was 420."
  }'
```

---

## Security note

The EV-app ticket endpoints do not currently require an `Authorization` header,
and `userId` is taken from the request body. Before production, gate these
behind the app's auth and derive `userId` from the authenticated session so a
client can't create or read tickets on behalf of another user.
