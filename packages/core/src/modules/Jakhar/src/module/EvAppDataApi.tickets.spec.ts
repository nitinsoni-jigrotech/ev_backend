// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
//
// Aggressive integration tests for the "Raise a Ticket" support flow.
//
// These mount the REAL EvAppDataApi on a REAL Fastify instance with the REAL
// @AsDataEndpoint JSON schemas, so we exercise:
//   • Fastify schema validation (required / minLength / format) → 400s
//   • the real handler business rules (station/charger checks, subject
//     derivation, message seeding)
//   • the real AbstractModuleApi error wrapper (thrown err.statusCode → HTTP)
//   • concurrency / race conditions (concurrent submits, concurrent replies)
//
// The three models the ticket flow touches (SupportTicket, Station, Charger)
// are backed by a controlled in-memory store via vi.mock. findByPk/update use a
// real async gap so the concurrency tests would genuinely interleave (and lose
// data) if the handler didn't serialise — the mocked `sequelize.transaction`
// models Postgres row-lock serialisation.

import Fastify, { type FastifyInstance } from 'fastify';
import { Logger, type ILogObj } from 'tslog';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';

// ─── In-memory store + fake models (hoisted so vi.mock factories can see them) ─

const h = vi.hoisted(() => {
  const tick = () => new Promise((r) => setTimeout(r, 1));

  type Store = Map<string, Record<string, any>>;

  // Strip the non-enumerable `update` method, leaving plain serialisable data.
  const plain = (inst: any) => structuredClone({ ...inst });

  const makeInstance = (store: Store, data: Record<string, any>) => {
    const inst: any = { ...data };
    Object.defineProperty(inst, 'update', {
      enumerable: false,
      value: async (patch: Record<string, any>) => {
        await tick(); // async gap: exposes races if callers don't serialise
        Object.assign(inst, patch);
        store.set(inst.id, plain(inst));
        return inst;
      },
    });
    return inst;
  };

  const makeModel = (store: Store) => ({
    store,
    async create(data: Record<string, any>) {
      const row: any = { createdAt: new Date(), updatedAt: new Date(), ...data };
      store.set(row.id, structuredClone(row));
      return makeInstance(store, row);
    },
    async findByPk(id: string, _opts?: any) {
      await tick(); // async gap (read)
      const row = store.get(id);
      return row == null ? null : makeInstance(store, structuredClone(row));
    },
    async findOne(opts?: any) {
      const rows = [...store.values()];
      const where = opts?.where ?? {};
      const match = rows.find((r) =>
        Object.entries(where).every(([k, v]) => r[k] === v),
      );
      return match == null ? null : makeInstance(store, structuredClone(match));
    },
    async findAll(opts?: any) {
      let rows = [...store.values()];
      const where = opts?.where ?? {};
      rows = rows.filter((r) => Object.entries(where).every(([k, v]) => r[k] === v));
      return rows.map((r) => makeInstance(store, structuredClone(r)));
    },
    async count(opts?: any) {
      const where = opts?.where ?? {};
      return [...store.values()].filter((r) =>
        Object.entries(where).every(([k, v]) => r[k] === v),
      ).length;
    },
  });

  const ticketStore: Store = new Map();
  const stationStore: Store = new Map();
  const chargerStore: Store = new Map();

  const SupportTicket: any = makeModel(ticketStore);
  const Station: any = makeModel(stationStore);
  const Charger: any = makeModel(chargerStore);

  // Models a globally-serialising DB transaction (stand-in for SELECT … FOR
  // UPDATE row locking). All transactions run one-at-a-time.
  let txTail: Promise<unknown> = Promise.resolve();
  SupportTicket.sequelize = {
    transaction: (fn: (t: any) => Promise<any>) => {
      const result = txTail.then(() => fn({ LOCK: { UPDATE: 'UPDATE' } }));
      txTail = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
  };

  const reset = () => {
    ticketStore.clear();
    stationStore.clear();
    chargerStore.clear();
    txTail = Promise.resolve();
  };

  return {
    SupportTicket,
    Station,
    Charger,
    ticketStore,
    stationStore,
    chargerStore,
    reset,
  };
});

vi.mock('../../../../dal/layers/sequelize/model/SupportTicket.js', () => ({
  SupportTicket: h.SupportTicket,
}));
vi.mock('../../../../dal/layers/sequelize/model/Station.js', () => ({ Station: h.Station }));
vi.mock('../../../../dal/layers/sequelize/model/Charger.js', () => ({ Charger: h.Charger }));

// Imported AFTER the mocks above (vi.mock is hoisted regardless, but this keeps
// intent obvious). EvAppDataApi pulls in the mocked model modules.
import { EvAppDataApi } from './EvAppDataApi.js';

// ─── Harness ──────────────────────────────────────────────────────────────────

const BASE = '/data/ev';
let app: FastifyInstance;

const VALID = () => ({
  userId: 'user-1',
  category: 'Payment Issue',
  subCategory: 'Refund not received',
  stationId: 'st-1',
  description: 'I was charged 500 but my session was 420. When do I get the refund?',
});

const JWT_SECRET = 'citrineos-default-secret-key-change-me-in-production';

const post = (url: string, payload: unknown) => {
  const headers: Record<string, string> = {};
  if (payload && typeof payload === 'object' && 'userId' in payload) {
    const token = jwt.sign({ sub: (payload as any).userId }, JWT_SECRET);
    headers['Authorization'] = `Bearer ${token}`;
  }
  return app.inject({ method: 'POST', url, payload: payload as any, headers });
};

const getTicket = (res: any) => {
  const json = res.json();
  return json.data?.ticket || json.ticket || json;
};

const get = (url: string) => {
  let finalUrl = url;
  const headers: Record<string, string> = {};
  if (url.startsWith(`${BASE}/support/`)) {
    const suffix = url.substring(`${BASE}/support/`.length);
    if (!suffix.startsWith('item/')) {
      const userId = suffix;
      finalUrl = `${BASE}/support`;
      const token = jwt.sign({ sub: userId }, JWT_SECRET);
      headers['Authorization'] = `Bearer ${token}`;
    }
  }
  return app.inject({ method: 'GET', url: finalUrl, headers });
};

beforeAll(async () => {
  app = Fastify();
  // Fake module: EvAppDataApi only reads config.util.swagger?.exposeData during
  // route registration (falsy here → server.route is used directly).
  const fakeModule = { config: { util: {} } } as any;
  const silentLogger = new Logger<ILogObj>({ type: 'hidden' });
  // eslint-disable-next-line no-new
  new EvAppDataApi(fakeModule, app, silentLogger);
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  h.reset();
  // Seed: station st-1 (+ charger ch-1 on it) and station st-2 (+ charger ch-2).
  h.stationStore.set('st-1', {
    id: 'st-1',
    name: 'Green Park Hub',
    city: 'Bengaluru',
    state: 'Karnataka',
    status: 'approved',
  });
  h.stationStore.set('st-2', { id: 'st-2', name: 'MG Road Hub', status: 'approved' });
  h.chargerStore.set('ch-1', { id: 'ch-1', stationId: 'st-1', type: 'DC', power: 60, status: 'online' });
  h.chargerStore.set('ch-2', { id: 'ch-2', stationId: 'st-2', type: 'AC', power: 22, status: 'online' });
});

// ─── Reference dropdowns (Issue Category / Sub Category) ───────────────────────

describe('GET ticket reference dropdowns', () => {
  it('returns the Issue Category list', async () => {
    const res = await get(`${BASE}/reference/ticket-categories`);
    expect(res.statusCode).toBe(200);
    const body = res.json().data ?? res.json();
    expect(Array.isArray(body.categories)).toBe(true);
    expect(body.categories).toContain('Payment & Wallet');
    expect(body.categories).toContain('Charging Session Issue');
    expect(body.categories.length).toBeGreaterThanOrEqual(5);
  });

  it('returns sub categories for a given category', async () => {
    const res = await get(`${BASE}/reference/ticket-subcategories?category=Payment%20%26%20Wallet`);
    expect(res.statusCode).toBe(200);
    const body = res.json().data ?? res.json();
    expect(body.category).toBe('Payment & Wallet');
    expect(body.subCategories).toContain('Refund not received');
  });

  it('returns the flattened list of all sub categories when no category passed', async () => {
    const res = await get(`${BASE}/reference/ticket-subcategories`);
    expect(res.statusCode).toBe(200);
    const body = res.json().data ?? res.json();
    expect(Array.isArray(body.subCategories)).toBe(true);
    expect(body.subCategories.length).toBeGreaterThan(6);
  });

  it('returns an empty list for an unknown category (edge case, no crash)', async () => {
    const res = await get(`${BASE}/reference/ticket-subcategories?category=Does%20Not%20Exist`);
    expect(res.statusCode).toBe(200);
    const body = res.json().data ?? res.json();
    expect(body.subCategories || []).toEqual([]);
  });
});

// ─── createTicket: schema validation (Fastify → 400) ───────────────────────────

describe('POST /support — request validation', () => {
  it('rejects an empty body', async () => {
    const res = await post(`${BASE}/support`, {});
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/required/i);
  });

  it.each([
    ['category', { ...VALID(), category: undefined }],
    ['subCategory', { ...VALID(), subCategory: undefined }],
    ['description', { ...VALID(), description: undefined }],
  ])('rejects when required field "%s" is missing', async (field, payload) => {
    const res = await post(`${BASE}/support`, payload);
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(new RegExp(field, 'i'));
  });

  it('accepts ticket creation without stationId (station is optional)', async () => {
    const payload = { ...VALID(), stationId: undefined };
    const res = await post(`${BASE}/support`, payload);
    expect(res.statusCode).toBe(200);
    expect(getTicket(res).stationId).toBeNull();
  });

  it('rejects an empty description (minLength 1)', async () => {
    const res = await post(`${BASE}/support`, { ...VALID(), description: '' });
    expect(res.statusCode).toBe(400);
  });

  it('rejects an empty category (minLength 1)', async () => {
    const res = await post(`${BASE}/support`, { ...VALID(), category: '' });
    expect(res.statusCode).toBe(400);
  });

  it('rejects a non-string description (object cannot be coerced)', async () => {
    const res = await post(`${BASE}/support`, { ...VALID(), description: { hack: 1 } });
    expect(res.statusCode).toBe(400);
  });
});

// ─── createTicket: business rules / edge cases ─────────────────────────────────

describe('POST /support — business rules', () => {
  it('creates a ticket with the full UI payload and derives the subject', async () => {
    const res = await post(`${BASE}/support`, VALID());
    expect(res.statusCode).toBe(200);
    const ticket = getTicket(res);
    expect(ticket.id).toMatch(/[0-9a-f-]{36}/);
    expect(ticket.subject).toBe('Payment Issue - Refund not received');
    expect(ticket.category).toBe('Payment Issue');
    expect(ticket.subCategory).toBe('Refund not received');
    expect(ticket.stationId).toBe('st-1');
    expect(ticket.status).toBe('open');
    expect(ticket.priority).toBe('medium');
    // first message seeded from description
    expect(ticket.messages).toHaveLength(1);
    expect(ticket.messages[0].sender).toBe('user');
    expect(ticket.messages[0].text).toBe(VALID().description);
    // omitted optionals normalised to null
    expect(ticket.chargerId).toBeNull();
    expect(ticket.transactionId).toBeNull();
    expect(ticket.attachment).toBeNull();
    expect(ticket.contactEmail).toBeNull();
    expect(ticket.contactPhone).toBeNull();
    // persisted
    expect(h.ticketStore.size).toBe(1);
  });

  it('rejects when the selected station does not exist', async () => {
    const res = await post(`${BASE}/support`, { ...VALID(), stationId: 'ghost' });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('Station not found');
    expect(h.ticketStore.size).toBe(0);
  });

  it('rejects when the charger does not exist', async () => {
    const res = await post(`${BASE}/support`, { ...VALID(), chargerId: 'ghost' });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/charger does not belong/i);
  });

  it('rejects when the charger belongs to a different station', async () => {
    // ch-2 belongs to st-2, but we select st-1
    const res = await post(`${BASE}/support`, { ...VALID(), chargerId: 'ch-2' });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/charger does not belong/i);
  });

  it('accepts a charger that belongs to the selected station', async () => {
    const res = await post(`${BASE}/support`, { ...VALID(), chargerId: 'ch-1' });
    expect(res.statusCode).toBe(200);
    expect(getTicket(res).chargerId).toBe('ch-1');
  });

  it('persists all optional fields when provided', async () => {
    const res = await post(`${BASE}/support`, {
      ...VALID(),
      chargerId: 'ch-1',
      transactionId: 'TXN1234567890',
      attachment: 'https://cdn.example.com/invoice.png',
      contactEmail: 'support@example.com',
      contactPhone: '+919876543210',
    });
    expect(res.statusCode).toBe(200);
    const ticket = getTicket(res);
    expect(ticket.transactionId).toBe('TXN1234567890');
    expect(ticket.attachment).toBe('https://cdn.example.com/invoice.png');
    expect(ticket.contactEmail).toBe('support@example.com');
    expect(ticket.contactPhone).toBe('+919876543210');
  });

  it('uses an explicit subject as-is when supplied', async () => {
    const res = await post(`${BASE}/support`, { ...VALID(), subject: 'Custom subject line' });
    expect(res.statusCode).toBe(200);
    expect(getTicket(res).subject).toBe('Custom subject line');
  });
});

// ─── read endpoints ────────────────────────────────────────────────────────────

describe('GET /support/:userId and /support/item/:id', () => {
  it('lists a user\'s tickets', async () => {
    await post(`${BASE}/support`, VALID());
    await post(`${BASE}/support`, { ...VALID(), subCategory: 'Double charged' });
    const res = await get(`${BASE}/support/user-1`);
    expect(res.statusCode).toBe(200);
    const data = res.json().data ?? res.json();
    expect(data).toHaveLength(2);
  });

  it('returns an empty array for a user with no tickets', async () => {
    const res = await get(`${BASE}/support/nobody`);
    expect(res.statusCode).toBe(200);
    const data = res.json().data ?? res.json();
    expect(data).toEqual([]);
  });

  it('fetches a single ticket by id', async () => {
    const created = getTicket(await post(`${BASE}/support`, VALID()));
    const res = await get(`${BASE}/support/item/${created.id}`);
    expect(res.statusCode).toBe(200);
    const data = res.json().data ?? res.json();
    expect(data.id).toBe(created.id);
  });

  it('returns 404 for an unknown ticket id', async () => {
    const res = await get(`${BASE}/support/item/ghost-id`);
    expect(res.statusCode).toBe(404);
    expect(res.json().message).toBe('Ticket not found');
  });
});

// ─── replyToTicket ──────────────────────────────────────────────────────────────

describe('POST /support/:id/reply', () => {
  it('appends a reply and defaults the sender to "user"', async () => {
    const created = getTicket(await post(`${BASE}/support`, VALID()));
    const res = await post(`${BASE}/support/${created.id}/reply`, { message: 'Any update?' });
    expect(res.statusCode).toBe(200);
    const ticket = getTicket(res);
    expect(ticket.messages).toHaveLength(2);
    expect(ticket.messages[1].sender).toBe('user');
    expect(ticket.messages[1].text).toBe('Any update?');
  });

  it('keeps an explicit sender', async () => {
    const created = getTicket(await post(`${BASE}/support`, VALID()));
    const res = await post(`${BASE}/support/${created.id}/reply`, {
      message: 'Looking into it',
      sender: 'agent',
    });
    expect(getTicket(res).messages[1].sender).toBe('agent');
  });

  it('rejects a missing message', async () => {
    const created = getTicket(await post(`${BASE}/support`, VALID()));
    const res = await post(`${BASE}/support/${created.id}/reply`, {});
    expect(res.statusCode).toBe(400);
  });

  it('rejects an empty message (minLength 1)', async () => {
    const created = getTicket(await post(`${BASE}/support`, VALID()));
    const res = await post(`${BASE}/support/${created.id}/reply`, { message: '' });
    expect(res.statusCode).toBe(400);
  });

  it('returns 404 when replying to an unknown ticket', async () => {
    const res = await post(`${BASE}/support/ghost/reply`, { message: 'hello' });
    expect(res.statusCode).toBe(404);
    expect(res.json().message).toBe('Ticket not found');
  });
});

// ─── status update & resolve endpoints ──────────────────────────────────────────

describe('PUT /support/:id/status and /support/:id/resolve', () => {
  it('updates ticket status to in_progress with note', async () => {
    const created = getTicket(await post(`${BASE}/support`, VALID()));
    const res = await app.inject({
      method: 'PUT',
      url: `${BASE}/support/${created.id}/status`,
      payload: { status: 'in_progress', note: 'Assigned support agent' },
    });
    expect(res.statusCode).toBe(200);
    expect(getTicket(res).status).toBe('in_progress');
  });

  it('marks ticket as resolved via resolve endpoint', async () => {
    const created = getTicket(await post(`${BASE}/support`, VALID()));
    const res = await app.inject({
      method: 'PUT',
      url: `${BASE}/support/${created.id}/resolve`,
      payload: { resolutionNote: 'Issue fixed by support' },
    });
    expect(res.statusCode).toBe(200);
    expect(getTicket(res).status).toBe('resolved');
  });
});

// ─── concurrency & race conditions ──────────────────────────────────────────────

describe('concurrency & race conditions', () => {
  it('handles 50 simultaneous submits — all succeed with unique ids, no corruption', async () => {
    const N = 50;
    const results = await Promise.all(
      Array.from({ length: N }, (_, i) =>
        post(`${BASE}/support`, { ...VALID(), description: `concurrent ticket #${i}` }),
      ),
    );
    expect(results.every((r) => r.statusCode === 200)).toBe(true);
    const ids = results.map((r) => getTicket(r).id);
    expect(new Set(ids).size).toBe(N); // all unique
    expect(h.ticketStore.size).toBe(N); // all persisted
  });

  it('does not lose messages when replies to the same ticket race', async () => {
    const created = getTicket(await post(`${BASE}/support`, VALID()));
    const N = 8;
    const results = await Promise.all(
      Array.from({ length: N }, (_, i) =>
        post(`${BASE}/support/${created.id}/reply`, { message: `reply #${i}`, sender: 'user' }),
      ),
    );
    expect(results.every((r) => r.statusCode === 200)).toBe(true);

    // Row-locked transaction must serialise the read-modify-write so every reply
    // survives: 1 seeded message + N replies.
    const finalMessages = h.ticketStore.get(created.id)!.messages as any[];
    expect(finalMessages).toHaveLength(1 + N);
    const texts = finalMessages.map((m) => m.text);
    for (let i = 0; i < N; i++) {
      expect(texts).toContain(`reply #${i}`);
    }
  });

  it('isolates valid and invalid submits fired together', async () => {
    const calls = [
      post(`${BASE}/support`, VALID()), // ok
      post(`${BASE}/support`, { ...VALID(), stationId: 'ghost' }), // 400 business
      post(`${BASE}/support`, { ...VALID(), description: '' }), // 400 schema
      post(`${BASE}/support`, { ...VALID(), chargerId: 'ch-1' }), // ok
    ];
    const [a, b, c, d] = await Promise.all(calls);
    expect(a.statusCode).toBe(200);
    expect(b.statusCode).toBe(400);
    expect(c.statusCode).toBe(400);
    expect(d.statusCode).toBe(200);
    expect(h.ticketStore.size).toBe(2); // only the two valid ones persisted
  });
});
