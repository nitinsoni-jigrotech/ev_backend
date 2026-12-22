import crypto from 'node:crypto';
import { isElevatedRole, isOwnershipChecksEnabled } from '../../common/config/index.js';
import { Op, query, queryAll, queryOne } from '../../common/db/index.js';
import { getBrandConfig } from '../../common/config/brandConfig.js';
import { createAppModels } from '../../common/models/index.js';
import { sendEmailCustom } from '../../common/integrations/email.js';
import { escapeHtml } from '../../common/utils/escape.js';
import { sendPushNotification } from '../../common/integrations/firebase.js';
import { GlobalResponse } from '../../common/utils/validation.js';
import {
  buildRatingDistribution,
  resolveImageUrl,
  toStationCard,
} from '../stations/EvStationService.js';
import {
  BATTERY_CAPACITIES,
  EV_CATEGORY_BRAND_MODEL_MAP,
  STATE_CITY_MAP,
  TICKET_CATEGORY_MAP,
  VEHICLE_CHARGING_SUPPORT,
} from '../reference/referenceData.js';

export class EvConsumerError extends Error {
  constructor(message, statusCode = 400, code = 'EV_CONSUMER_ERROR') {
    super(message);
    this.name = 'EvConsumerError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function timeAgo(date) {
  if (!date) return null;
  const then = new Date(date).getTime();
  if (Number.isNaN(then)) return null;
  const min = Math.floor((Date.now() - then) / 60000);
  if (min < 1) return 'Just Now';
  if (min < 60) return `${min} Minute${min === 1 ? '' : 's'} Ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} Hour${hr === 1 ? '' : 's'} Ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day} Day${day === 1 ? '' : 's'} Ago`;
  const mon = Math.floor(day / 30);
  if (mon < 12) return `${mon} Month${mon === 1 ? '' : 's'} Ago`;
  return `${Math.floor(mon / 12)} Year${Math.floor(mon / 12) === 1 ? '' : 's'} Ago`;
}

export function toReviewCard(r) {
  return {
    id: r.id,
    userId: r.userId,
    userName: r.userName || 'EV Driver',
    userAvatar: r.userAvatar || null,
    rating: r.rating || 0,
    comment: r.comment || '',
    likes: r.likes || 0,
    dislikes: r.dislikes || 0,
    verified: r.verified ?? true,
    createdAt: r.createdAt,
    timeAgo: timeAgo(r.createdAt),
  };
}

export const SUPPORT_CONTACT = {
  email: getBrandConfig().evSupportEmail,
  phone: getBrandConfig().evSupportPhone,
  hours: getBrandConfig().supportHours,
};

export const TERMS_CONTENT = {
  title: 'Terms of Service',
  version: '1.0',
  lastUpdated: '2026-01-01',
  sections: [
    {
      heading: 'Acceptance of Terms',
      body: 'By creating an account and using the app you agree to these terms and to our charging-network usage policy.',
    },
    {
      heading: 'Use of Charging Stations',
      body: 'You are responsible for using chargers safely and for any fees incurred during a charging session booked through the app.',
    },
    {
      heading: 'Payments & Wallet',
      body: 'Wallet top-ups and session charges are processed through our payment partners. Refunds for unused reservations are credited back to your wallet.',
    },
    {
      heading: 'Account Security',
      body: 'Keep your password, M-PIN and device biometrics confidential. You are responsible for activity carried out under your account.',
    },
  ],
};

export const PRIVACY_CONTENT = {
  title: 'Privacy Policy',
  version: '1.0',
  lastUpdated: '2026-01-01',
  sections: [
    {
      heading: 'Information We Collect',
      body: 'We collect your profile details, vehicle information and approximate location to help you find and book nearby charging stations.',
    },
    {
      heading: 'How We Use Your Data',
      body: 'Your data is used to operate the charging service, process payments and improve recommendations. We do not sell your personal data.',
    },
    {
      heading: 'Location Data',
      body: 'Location is used only to show nearby stations and plan routes. You can disable location access from your device settings.',
    },
    {
      heading: 'Contact',
      body: `For privacy questions contact ${getBrandConfig().evSupportEmail}.`,
    },
  ],
};

export class EvConsumerService {
  constructor(deps = {}) {
    this.models = deps.models || createAppModels(deps.logger || console);
    this.sendEmailCustomFn = deps.sendEmailCustom || sendEmailCustom;
    this.sendPushNotificationFn = deps.sendPushNotification || sendPushNotification;
    this.logger = deps.logger || console;
    this.SUPPORT_CONTACT = SUPPORT_CONTACT;
    this.TERMS_CONTENT = TERMS_CONTENT;
    this.PRIVACY_CONTENT = PRIVACY_CONTENT;
  }

  // ── Offers ────────────────────────────────────────────────────────────────
  async getActiveOffers() {
    return this.models.Offer.findAll({
      where: { status: 'active' },
      orderBy: [['createdAt', 'DESC']],
    });
  }

  async applyOffer(code) {
    const offer = await this.models.Offer.findOne({ where: { code, status: 'active' } });
    if (!offer) throw new EvConsumerError('Invalid or expired offer code', 400, 'INVALID_OFFER');
    if (offer.maxUses > 0 && offer.usedCount >= offer.maxUses) {
      throw new EvConsumerError('Offer usage limit reached', 400, 'OFFER_LIMIT_REACHED');
    }
    return {
      valid: true,
      offer: { id: offer.id, title: offer.title, discountType: offer.discountType, value: offer.value },
    };
  }

  // ── Support Tickets ───────────────────────────────────────────────────────
  async getUserTickets(userId) {
    return this.models.SupportTicket.findAll({
      where: { userId },
      orderBy: [['createdAt', 'DESC']],
    });
  }

  async createTicket(userId, body = {}) {
    if (!userId) throw new EvConsumerError('userId is required', 400, 'MISSING_USER');
    const {
      category, subCategory, stationId, chargerId, transactionId,
      description, attachment, contactEmail, contactPhone, subject,
    } = body;

    if (stationId && String(stationId).trim() !== '') {
      const station = await this.models.Station.findByPk(stationId);
      if (!station) throw new EvConsumerError('Station not found', 400, 'STATION_NOT_FOUND');
    }

    if (chargerId) {
      if (!stationId) throw new EvConsumerError('Station ID is required when Charger ID is provided', 400);
      const charger = await this.models.Charger.findByPk(chargerId);
      if (!charger || charger.stationId !== stationId) {
        throw new EvConsumerError('Charger does not belong to the selected station', 400);
      }
    }

    const derivedSubject = subject || [category, subCategory].filter(Boolean).join(' - ') || 'Support Request';
    const ticket = await this.models.SupportTicket.create({
      id: crypto.randomUUID(),
      userId,
      subject: derivedSubject,
      category,
      subCategory,
      stationId: stationId && String(stationId).trim() !== '' ? stationId : null,
      chargerId: chargerId || null,
      transactionId: transactionId || null,
      description,
      attachment: attachment || null,
      contactEmail: contactEmail || null,
      contactPhone: contactPhone || null,
      status: 'open',
      priority: 'medium',
      messages: description ? [{ sender: 'user', text: description, timestamp: new Date().toISOString() }] : [],
    });

    const user = await this.models.User.findByPk(userId).catch(() => null);
    if (user?.email) {
      const emailHtml = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;"><h2>Support Ticket Raised</h2><p>Dear ${escapeHtml(user.firstName || user.name || 'User')},</p><p>Ticket ID: <strong>${escapeHtml(ticket.id)}</strong><br/>Subject: ${escapeHtml(derivedSubject)}</p></div>`;
      this.sendEmailCustomFn(user.email, `Support Ticket Created: ${derivedSubject}`, emailHtml).catch(() => {});
    }

    return GlobalResponse.success('Support ticket created', { ticket });
  }

  async replyTicket(id, userId, body = {}, req = null) {
    const ticket = await this.models.SupportTicket.findByPk(id);
    if (!ticket) throw new EvConsumerError('Ticket not found', 404, 'TICKET_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      userId &&
      ticket.userId &&
      String(ticket.userId) !== String(userId) &&
      !isElevatedRole(req)
    ) {
      throw new EvConsumerError('Forbidden', 403, 'FORBIDDEN');
    }
    const messages = Array.isArray(ticket.messages) ? [...ticket.messages] : [];
    messages.push({
      sender: body.sender || 'user',
      text: body.message || body.text || '',
      timestamp: new Date().toISOString(),
    });
    const updated = await this.models.SupportTicket.updateByPk(id, { messages, updatedAt: new Date() });
    return GlobalResponse.success('Reply added', { ticket: updated });
  }

  async getTicketById(id, requestingUserId = null, req = null) {
    const ticket = await this.models.SupportTicket.findByPk(id);
    if (!ticket) throw new EvConsumerError('Ticket not found', 404, 'TICKET_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      ticket.userId &&
      String(ticket.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvConsumerError('Forbidden', 403, 'FORBIDDEN');
    }
    return ticket;
  }

  async updateTicketStatus(id, status, requestingUserId = null, req = null) {
    const validStatuses = ['open', 'in_progress', 'resolved', 'closed'];
    if (!status || !validStatuses.includes(String(status).toLowerCase())) {
      throw new EvConsumerError(`Invalid status. Must be one of: ${validStatuses.join(', ')}`, 400, 'INVALID_STATUS');
    }
    const ticket = await this.models.SupportTicket.findByPk(id);
    if (!ticket) throw new EvConsumerError('Ticket not found', 404, 'TICKET_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      ticket.userId &&
      String(ticket.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvConsumerError('Forbidden', 403, 'FORBIDDEN');
    }
    const newStatus = String(status).toLowerCase();
    const updated = await this.models.SupportTicket.updateByPk(id, { status: newStatus, updatedAt: new Date() });

    if (newStatus === 'resolved' || newStatus === 'in_progress' || newStatus === 'closed') {
      const isTech = String(ticket.id || '').startsWith('TECH-') || String(ticket.subCategory || '').toLowerCase().includes('technician');
      const targetIds = [ticket.userId, ticket.contactEmail, ticket.assignedTo].filter(Boolean);
      for (const tId of targetIds) {
        await this.models.EvNotification.create({
          id: `NOTIF-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
          userId: String(tId),
          type: 'SUPPORT_TICKET',
          title: newStatus === 'resolved' ? (isTech ? 'Technician Support Ticket Resolved' : 'Support Ticket Resolved') : `Support Ticket ${newStatus}`,
          message: isTech
            ? `Your support ticket #${ticket.id} (${ticket.subject || 'Support Request'}) has been updated to ${newStatus}.`
            : `Support ticket #${ticket.id} (${ticket.subject || 'Support Request'}) has been updated to ${newStatus}.`,
          actionLabel: 'View Ticket',
          actionRef: isTech ? '/support' : '/help-support',
          isRead: false,
          createdAt: new Date(),
        }).catch(() => {});
      }
    }
    return updated;
  }

  async resolveTicket(id, requestingUserId = null, req = null) {
    return this.updateTicketStatus(id, 'resolved', requestingUserId, req);
  }

  // ── Vehicles ──────────────────────────────────────────────────────────────
  async saveVehicle(userId, body = {}) {
    const user = await this.models.User.findByPk(userId);
    if (!user) throw new EvConsumerError('User not found', 404, 'USER_NOT_FOUND');
    if (!body.vehicleNumber) throw new EvConsumerError('vehicleNumber is required', 400, 'MISSING_VEHICLE_NUMBER');

    const formattedNum = String(body.vehicleNumber).trim().toUpperCase();
    const existing = await queryOne(
      `SELECT "id" FROM "Vehicles" WHERE UPPER("vehicleNumber") = $1 LIMIT 1`,
      [formattedNum],
    );
    if (existing) {
      throw new EvConsumerError('Vehicle with this number already exists', 409, 'VEHICLE_EXISTS');
    }

    const vehicle = await this.models.Vehicle.create({
      id: crypto.randomUUID(),
      userId,
      vehicleNumber: formattedNum,
      brand: body.brand,
      vehicleType: body.vehicleType,
      model: body.model,
      image: body.image || null,
      status: 'Active',
    });

    await query(
      `UPDATE "Users" SET "vehicles" = COALESCE("vehicles", 0) + 1, "updatedAt" = NOW() WHERE "id" = $1`,
      [userId],
    ).catch(() => {});

    return GlobalResponse.success('Vehicle Saved Successfully', { vehicle });
  }

  async getVehicles(userId, req = null) {
    if (!userId) throw new EvConsumerError('Unauthorized', 401, 'UNAUTHORIZED');
    const vehicles = await this.models.Vehicle.findAll({
      where: { userId },
      orderBy: [['createdAt', 'DESC']],
    });
    return vehicles.map((v) => ({ ...v, ...(v.image ? { image: resolveImageUrl(v.image, req) } : {}) }));
  }

  async getVehicleById(id, req = null, requestingUserId = null) {
    const v = await this.models.Vehicle.findByPk(id);
    if (!v) throw new EvConsumerError('Vehicle not found', 404, 'VEHICLE_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      v.userId &&
      String(v.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvConsumerError('Forbidden', 403, 'FORBIDDEN');
    }
    return { ...v, ...(v.image ? { image: resolveImageUrl(v.image, req) } : {}) };
  }

  async updateVehicle(id, updates = {}, requestingUserId = null, req = null) {
    const vehicle = await this.models.Vehicle.findByPk(id);
    if (!vehicle) throw new EvConsumerError('Vehicle not found', 404, 'VEHICLE_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      vehicle.userId &&
      String(vehicle.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvConsumerError('Forbidden', 403, 'FORBIDDEN');
    }

    const patch = { ...updates, updatedAt: new Date() };
    Object.keys(patch).forEach((k) => patch[k] === undefined && delete patch[k]);

    if (patch.vehicleNumber) {
      const formattedNum = String(patch.vehicleNumber).trim().toUpperCase();
      const dup = await queryOne(
        `SELECT "id" FROM "Vehicles" WHERE UPPER("vehicleNumber") = $1 AND "id" != $2 LIMIT 1`,
        [formattedNum, id],
      );
      if (dup) throw new EvConsumerError('Vehicle with this number already exists', 409, 'VEHICLE_EXISTS');
      patch.vehicleNumber = formattedNum;
    }

    return this.models.Vehicle.updateByPk(id, patch);
  }

  async deleteVehicle(id, requestingUserId = null, req = null) {
    const vehicle = await this.models.Vehicle.findByPk(id);
    if (!vehicle) throw new EvConsumerError('Vehicle not found', 404, 'VEHICLE_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      vehicle.userId &&
      String(vehicle.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvConsumerError('Forbidden', 403, 'FORBIDDEN');
    }

    const activeBooking = await queryOne(
      `SELECT "id" FROM "Bookings"
       WHERE ("vehicleId" = $1 OR ($2::text IS NOT NULL AND UPPER("vehiclePlate") = UPPER($2)))
         AND ("isLive" = true OR "status" IN ('active', 'charging', 'Charging', 'in_progress', 'in-progress'))
       LIMIT 1`,
      [vehicle.id, vehicle.vehicleNumber || null],
    ).catch(() => null);

    if (activeBooking) {
      throw new EvConsumerError('Cannot delete vehicle while an active charging session is in progress', 400);
    }

    await this.models.Vehicle.deleteAll({ id });
    await query(
      `UPDATE "Users" SET "vehicles" = GREATEST(COALESCE("vehicles", 0) - 1, 0), "updatedAt" = NOW() WHERE "id" = $1`,
      [vehicle.userId],
    ).catch(() => {});

    return GlobalResponse.success('Vehicle deleted successfully');
  }

  async setActiveVehicle(id, requestingUserId = null, req = null) {
    const vehicle = await this.models.Vehicle.findByPk(id);
    if (!vehicle) throw new EvConsumerError('Vehicle not found', 404, 'VEHICLE_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      vehicle.userId &&
      String(vehicle.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvConsumerError('Forbidden', 403, 'FORBIDDEN');
    }
    await query(`UPDATE "Vehicles" SET "status" = 'Inactive', "updatedAt" = NOW() WHERE "userId" = $1`, [vehicle.userId]);
    const updated = await this.models.Vehicle.updateByPk(id, { status: 'Active', updatedAt: new Date() });
    return { vehicle: updated };
  }

  // ── Reference Data ────────────────────────────────────────────────────────
  getStates() {
    return { states: Object.keys(STATE_CITY_MAP) };
  }

  getCities(state) {
    if (state) return { state, cities: STATE_CITY_MAP[state] || [] };
    return { cities: Object.values(STATE_CITY_MAP).flat() };
  }

  getVehicleBrands(vehicleType) {
    if (vehicleType && EV_CATEGORY_BRAND_MODEL_MAP[vehicleType]) {
      return { vehicleType, brands: Object.keys(EV_CATEGORY_BRAND_MODEL_MAP[vehicleType]) };
    }
    const all = new Set();
    for (const cat of Object.values(EV_CATEGORY_BRAND_MODEL_MAP)) {
      for (const b of Object.keys(cat)) all.add(b);
    }
    return { brands: Array.from(all) };
  }

  getVehicleModels(brand, vehicleType) {
    if (brand && vehicleType) {
      const cat = EV_CATEGORY_BRAND_MODEL_MAP[vehicleType];
      return { brand, vehicleType, models: cat ? (cat[brand] || []) : [] };
    }
    if (brand) {
      const models = new Set();
      for (const cat of Object.values(EV_CATEGORY_BRAND_MODEL_MAP)) {
        if (cat[brand]) cat[brand].forEach((m) => models.add(m));
      }
      return { brand, models: Array.from(models) };
    }
    const all = new Set();
    for (const cat of Object.values(EV_CATEGORY_BRAND_MODEL_MAP)) {
      for (const mList of Object.values(cat)) mList.forEach((m) => all.add(m));
    }
    return { models: Array.from(all) };
  }

  getVehicleTypes() {
    return { vehicleTypes: Object.keys(EV_CATEGORY_BRAND_MODEL_MAP) };
  }

  getChargingTypes(vehicleType) {
    if (vehicleType && VEHICLE_CHARGING_SUPPORT[vehicleType]) {
      return { vehicleType, chargingTypes: VEHICLE_CHARGING_SUPPORT[vehicleType] };
    }
    const all = new Set();
    for (const list of Object.values(VEHICLE_CHARGING_SUPPORT)) list.forEach((c) => all.add(c));
    return { chargingTypes: Array.from(all) };
  }

  getBatteryCapacities(vehicleType) {
    if (vehicleType && BATTERY_CAPACITIES[vehicleType]) {
      return { vehicleType, batteryCapacities: BATTERY_CAPACITIES[vehicleType] };
    }
    const all = new Set();
    for (const list of Object.values(BATTERY_CAPACITIES)) list.forEach((b) => all.add(b));
    return { batteryCapacities: Array.from(all) };
  }

  getTicketCategories() {
    return { categories: Object.keys(TICKET_CATEGORY_MAP) };
  }

  getTicketSubCategories(category) {
    if (category) return { category, subCategories: TICKET_CATEGORY_MAP[category] || [] };
    return { subCategories: Object.values(TICKET_CATEGORY_MAP).flat() };
  }

  // ── Ratings ───────────────────────────────────────────────────────────────
  async rateStation(userId, body = {}) {
    const { stationId, bookingId, rating, comment } = body;
    const station = await this.models.Station.findByPk(stationId);
    if (!station) throw new EvConsumerError('Station not found', 404, 'STATION_NOT_FOUND');
    const user = await this.models.User.findByPk(userId);
    if (!user) throw new EvConsumerError('User not found', 404, 'USER_NOT_FOUND');
    if (rating < 1 || rating > 5) throw new EvConsumerError('Rating must be between 1 and 5', 400);

    const existingRating = bookingId
      ? await this.models.Rating.findOne({ where: { bookingId, userId } }).catch(() => null)
      : null;
    if (existingRating) throw new EvConsumerError('You have already rated this booking', 409);

    const created = await this.models.Rating.create({
      id: crypto.randomUUID(),
      userId,
      stationId,
      bookingId: bookingId || null,
      rating,
      comment: comment || '',
      userName: user.name || user.businessName || 'EV Driver',
      userAvatar: user.avatar || null,
      verified: true,
      likes: 0,
      dislikes: 0,
    });

    const all = await this.models.Rating.findAll({ where: { stationId } }).catch(() => [created]);
    const avg = Math.round((all.reduce((sum, r) => sum + (r.rating || 0), 0) / (all.length || 1)) * 10) / 10;
    await this.models.Station.updateByPk(stationId, { rating: avg, reviewCount: all.length, updatedAt: new Date() });

    if (bookingId) {
      await this.models.Booking.updateByPk(bookingId, { rating, updatedAt: new Date() }).catch(() => {});
    }

    if (station.ownerId) {
      await this.models.EvNotification.create({
        id: crypto.randomUUID(),
        userId: String(station.ownerId),
        title: 'New Review',
        message: `${user.name || 'A customer'} gave a ${rating}-star review for ${station.name || 'your station'}.`,
        type: 'review',
      }).catch(() => {});
    }

    return GlobalResponse.success('Thanks for rating', { rating: created, stationRating: avg });
  }

  async getStationRatings(stationId, q = {}) {
    const filter = String(q.filter || 'all').toLowerCase();
    const limit = q.limit ? Number(q.limit) : 10;
    const page = q.page ? Number(q.page) : 1;
    const offset = q.offset !== undefined ? Number(q.offset) : (page - 1) * limit;

    const all = await this.models.Rating.findAll({ where: { stationId }, orderBy: [['createdAt', 'DESC']] });
    const avg = all.reduce((sum, r) => sum + (r.rating || 0), 0) / (all.length || 1);

    let filtered = all;
    if (filter === 'new') {
      const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      filtered = all.filter((r) => new Date(r.createdAt).getTime() >= cutoff);
    }

    const totalItems = filtered.length;
    const paginated = filtered.slice(offset, offset + limit);

    return {
      stationId,
      filter,
      average: all.length ? Math.round(avg * 10) / 10 : 0,
      count: all.length,
      distribution: buildRatingDistribution(all),
      reviews: paginated.map(toReviewCard),
      ratings: paginated,
      pagination: { totalItems, totalPages: limit ? Math.ceil(totalItems / limit) : 1, currentPage: page, pageSize: limit },
    };
  }

  async likeReview(id) {
    const res = await query(
      `UPDATE "Ratings" SET "likes" = COALESCE("likes", 0) + 1, "updatedAt" = NOW() WHERE "id" = $1 RETURNING "id", "likes"`,
      [id],
    );
    if (res.rowCount === 0) throw new EvConsumerError('Review not found', 404, 'REVIEW_NOT_FOUND');
    return res.rows[0];
  }

  async dislikeReview(id) {
    const res = await query(
      `UPDATE "Ratings" SET "dislikes" = COALESCE("dislikes", 0) + 1, "updatedAt" = NOW() WHERE "id" = $1 RETURNING "id", "dislikes"`,
      [id],
    );
    if (res.rowCount === 0) throw new EvConsumerError('Review not found', 404, 'REVIEW_NOT_FOUND');
    return res.rows[0];
  }

  // ── Favourites / Bookmarks ────────────────────────────────────────────────
  async getFavourites(userId, q = {}, req = null) {
    const favs = await this.models.Favourite.findAll({ where: { userId }, orderBy: [['createdAt', 'DESC']] });
    const stationIds = favs.map((f) => f.stationId);
    if (stationIds.length === 0) return [];

    const [stations, chargers] = await Promise.all([
      this.models.Station.findAll({ where: { id: { [Op.in]: stationIds } } }),
      this.models.Charger.findAll().catch(() => []),
    ]);

    const favIdByStation = new Map(favs.map((f) => [f.stationId, f.id]));
    let origin = q.lat !== undefined && q.lat !== '' && q.lng !== undefined && q.lng !== ''
      ? { lat: Number(q.lat), lng: Number(q.lng) }
      : undefined;
    if (!origin) {
      const user = await this.models.User.findByPk(userId).catch(() => null);
      if (user?.latitude != null && user?.longitude != null) {
        origin = { lat: Number(user.latitude), lng: Number(user.longitude) };
      }
    }

    return stations.map((s) => {
      const card = toStationCard(s, chargers, origin, undefined, req);
      return {
        ...card,
        favouriteId: favIdByStation.get(s.id),
        isFavourite: true,
        getDirectionUrl: card.lat != null && card.lng != null ? `https://www.google.com/maps/dir/?api=1&destination=${card.lat},${card.lng}` : null,
      };
    });
  }

  async checkFavourite(userId, stationId) {
    const fav = await this.models.Favourite.findOne({ where: { userId, stationId } });
    return { isFavourite: !!fav, favouriteId: fav ? fav.id : null };
  }

  async addFavourite(userId, body = {}) {
    const { stationId, isFavourite } = body;
    const station = await this.models.Station.findByPk(stationId);
    if (!station) throw new EvConsumerError('Station not found', 404, 'STATION_NOT_FOUND');

    const existing = await this.models.Favourite.findOne({ where: { userId, stationId } });
    const isFav = isFavourite === undefined ? true : isFavourite;

    if (!isFav || existing) {
      if (existing) {
        await this.models.Favourite.deleteAll({ id: existing.id });
        return GlobalResponse.success('Removed from favourites', { isFavourite: false });
      }
      return GlobalResponse.success('Not in favourites', { isFavourite: false });
    }

    const favourite = await this.models.Favourite.create({
      id: crypto.randomUUID(),
      userId,
      stationId,
    });
    return GlobalResponse.success('Added to favourites', { favourite, isFavourite: true });
  }

  async removeFavourite(id) {
    const fav = await this.models.Favourite.findByPk(id);
    if (!fav) throw new EvConsumerError('Favourite not found', 404, 'FAVOURITE_NOT_FOUND');
    await this.models.Favourite.deleteAll({ id });
    return GlobalResponse.success('Removed from favourites');
  }

  // ── Policy & Static Info ──────────────────────────────────────────────────
  async getPublicPolicy(key) {
    if (!key) throw new EvConsumerError('Key parameter is required', 400);
    let info = await this.models.WebsiteContactInfo.findByPk('1').catch(() => null);
    if (!info) {
      info = await this.models.WebsiteContactInfo.create({
        id: '1', phone: '', email: '', location: '', termsConditions: [], privacyPolicy: [], refundPolicy: [],
      }).catch(() => ({}));
    }
    const clean = (p) => (!p || (Array.isArray(p) && p.length === 0) ? {} : p);
    if (key === 'terms-conditions') return clean(info.termsConditions);
    if (key === 'privacy-policy') return clean(info.privacyPolicy);
    if (key === 'refund-policy') return clean(info.refundPolicy);
    throw new EvConsumerError('Invalid key', 400);
  }

  async updatePublicPolicy(key, data) {
    if (!key || !data) throw new EvConsumerError('Key and data parameters are required', 400);
    const colMap = {
      'terms-conditions': 'termsConditions',
      'privacy-policy': 'privacyPolicy',
      'refund-policy': 'refundPolicy',
    };
    const field = colMap[key];
    if (!field) throw new EvConsumerError('Invalid key', 400);

    const existing = await this.models.WebsiteContactInfo.findByPk('1').catch(() => null);
    if (!existing) {
      await this.models.WebsiteContactInfo.create({
        id: '1', phone: '', email: '', location: '', termsConditions: [], privacyPolicy: [], refundPolicy: [], [field]: data,
      });
    } else {
      await this.models.WebsiteContactInfo.updateByPk('1', { [field]: data, updatedAt: new Date() });
    }
    return { success: true, message: 'Policy updated successfully' };
  }
}

export default EvConsumerService;
