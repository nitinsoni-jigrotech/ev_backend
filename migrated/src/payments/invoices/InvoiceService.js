import crypto from 'node:crypto';
import { getBrandConfig } from '../../common/config/brandConfig.js';
import { emitDomainLog } from '../../common/utils/logger.js';
import { query, queryOne, withTransaction } from '../../common/db/index.js';
import { createAppModels } from '../../common/models/index.js';
import { sendInvoiceEmail } from '../../common/integrations/email.js';
import { DEFAULT_BRAND_LOGO, renderInvoiceHtml } from './invoiceTemplate.js';
import { generateInvoicePdf } from './pdfGenerator.js';

export class InvoiceError extends Error {
  constructor(message, statusCode = 400, code = 'INVOICE_ERROR') {
    super(message);
    this.name = 'InvoiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class InvoiceService {
  constructor(deps = {}) {
    this.models = deps.models || createAppModels(deps.logger || console);
    this.generatePdfFn = deps.generateInvoicePdf || generateInvoicePdf;
    this.sendInvoiceEmailFn = deps.sendInvoiceEmail || sendInvoiceEmail;
    this.logger = deps.logger || console;
  }

  async generateInvoiceNumber(tx = null) {
    const year = new Date().getFullYear();
    const prefix = `INV-${year}-`;
    const latest = await queryOne(
      `SELECT "invoiceNumber" FROM "Invoices"
       WHERE "invoiceNumber" LIKE $1
       ORDER BY "invoiceNumber" DESC LIMIT 1`,
      [`${prefix}%`],
      tx,
    ).catch(() => null);

    let seq = 1;
    if (latest?.invoiceNumber) {
      const tail = Number(String(latest.invoiceNumber).replace(prefix, ''));
      if (!Number.isNaN(tail) && tail >= 1) seq = tail + 1;
    }
    return `${prefix}${String(seq).padStart(6, '0')}`;
  }

  async ensureBookingInvoice(b, sendEmail = false) {
    const station = b.stationId ? await this.models.Station.findByPk(b.stationId).catch(() => null) : null;
    const user = b.userId ? await this.models.User.findByPk(b.userId).catch(() => null) : null;

    const chargingQuantity = Number(b.energy) || 0;
    const rate = Number(b.ratePerKwh || station?.pricePerUnit) || 0;

    let energyCharge = 0;
    if (chargingQuantity > 0 && rate > 0) {
      energyCharge = Math.round(chargingQuantity * rate * 100) / 100;
    } else if (b.energyCharge !== undefined && b.energyCharge !== null) {
      energyCharge = Number(b.energyCharge) || 0;
    }

    const sessionCharge = Number(b.sessionCharge) || 0;
    const convenienceFee = Number(b.convenienceFee) || 0;

    const subTotal = Math.round((energyCharge + sessionCharge + convenienceFee) * 100) / 100;
    const gstPercent = b.gstPercent ?? 18;

    let totalAmount = 0;
    let subTotalVal = subTotal;
    let gstAmountVal = 0;

    const isCancelledOrZeroCharge =
      b.status === 'cancelled' ||
      b.status === 'failed' ||
      (chargingQuantity === 0 && Number(b.actualAmount || 0) === 0 && (Number(b.refundedAmount || 0) > 0 || b.paymentStatus === 'refunded'));

    if (isCancelledOrZeroCharge) {
      totalAmount = 0;
      subTotalVal = 0;
      gstAmountVal = 0;
    } else if (subTotal === 0 && (b.actualAmount != null || b.amount || b.amountReserved)) {
      totalAmount = Number(b.actualAmount != null && b.actualAmount !== '' ? b.actualAmount : (b.amount || b.amountReserved || 0));
      gstAmountVal = b.gstAmount || Math.round((totalAmount * gstPercent / (100 + gstPercent)) * 100) / 100;
      subTotalVal = Math.round((totalAmount - gstAmountVal) * 100) / 100;
    } else {
      gstAmountVal = Math.round((subTotal * (gstPercent / 100)) * 100) / 100;
      totalAmount = Math.round((subTotalVal + gstAmountVal) * 100) / 100;
    }

    const budgetLimit = Number(b.amountReserved || b.actualAmount || b.amount || 0);
    if (budgetLimit > 0 && totalAmount > budgetLimit) {
      const overshoot = Math.round((totalAmount - budgetLimit) * 100) / 100;
      if (overshoot <= 5.0) {
        totalAmount = budgetLimit;
        gstAmountVal = Math.round((totalAmount * gstPercent / (100 + gstPercent)) * 100) / 100;
        subTotalVal = Math.round((totalAmount - gstAmountVal) * 100) / 100;
        energyCharge = Math.max(0, Math.round((subTotalVal - sessionCharge - convenienceFee) * 100) / 100);
      }
    }

    const effectiveQuantity = (rate > 0 && energyCharge > 0)
      ? Math.round((energyCharge / rate) * 100) / 100
      : chargingQuantity;

    const reservedLimit = Number(b.amountReserved || b.amount || 0);
    const calculatedRefund = reservedLimit > totalAmount ? Math.round((reservedLimit - totalAmount) * 100) / 100 : 0;
    const refundAmount = Number(b.refundedAmount != null ? b.refundedAmount : calculatedRefund);
    const showBreakdown = !isCancelledOrZeroCharge && (energyCharge > 0 || sessionCharge > 0 || convenienceFee > 0);

    const items = showBreakdown
      ? [
        {
          description: `Energy Charges${rate ? ` (₹${rate}/kWh)` : ''}`,
          chargingQuantity: effectiveQuantity,
          unitPrice: rate || 0,
          amount: energyCharge,
        },
        { description: 'Session Charges', qty: 1, unitPrice: sessionCharge, amount: sessionCharge },
        { description: 'Convenience Fee', qty: 1, unitPrice: convenienceFee, amount: convenienceFee },
      ]
      : [
        {
          description: isCancelledOrZeroCharge ? 'EV Charging (Cancelled / 0 kWh)' : `EV Charging${effectiveQuantity ? ` - ${effectiveQuantity} kWh` : ''}`,
          chargingQuantity: effectiveQuantity,
          unitPrice: rate || 0,
          amount: subTotalVal,
        },
      ];

    const desiredStatus = (isCancelledOrZeroCharge || b.paymentStatus === 'refunded')
      ? 'refunded'
      : (b.paymentStatus === 'completed' ? 'paid' : 'issued');

    let existing = await queryOne(`SELECT * FROM "Invoices" WHERE "bookingId" = $1 LIMIT 1`, [b.id]);
    if (existing) {
      const itemsJson = JSON.stringify(items);
      const existingItemsJson = typeof existing.items === 'string' ? existing.items : JSON.stringify(existing.items || []);
      if (
        existing.status !== desiredStatus ||
        Number(existing.totalAmount) !== totalAmount ||
        Number(existing.subTotal) !== subTotalVal ||
        Number(existing.gstAmount) !== gstAmountVal ||
        Number(existing.gstPercent) !== gstPercent ||
        Number(existing.refundAmount) !== refundAmount ||
        Number(existing.chargingQuantity) !== effectiveQuantity ||
        existingItemsJson !== itemsJson
      ) {
        existing = await this.models.Invoice.updateByPk(existing.id, {
          status: desiredStatus,
          totalAmount,
          subTotal: subTotalVal,
          gstAmount: gstAmountVal,
          gstPercent,
          refundAmount,
          chargingQuantity: effectiveQuantity,
          items,
          updatedAt: new Date(),
        });
      }
      return existing;
    }

    const resolvedInvoice = await withTransaction(async (tx) => {
      const concurrentExisting = await queryOne(`SELECT * FROM "Invoices" WHERE "bookingId" = $1 LIMIT 1`, [b.id], tx);
      if (concurrentExisting) return concurrentExisting;

      const serializedId = await this.generateInvoiceNumber(tx);
      const invoicePk = process.env.NODE_ENV === 'test' ? serializedId : crypto.randomUUID();
      return this.models.Invoice.create(
        {
          id: invoicePk,
          invoiceNumber: serializedId,
          bookingId: b.id,
          userId: b.userId || 'RFID_USER',
          stationId: b.stationId,
          businessName: station?.name || 'CitrineOS Charging',
          clientName: user?.name || user?.businessName || b.customerName || 'RFID Customer',
          items,
          subTotal: subTotalVal,
          gstAmount: gstAmountVal,
          gstPercent,
          totalAmount,
          currency: station?.currency || 'INR',
          status: desiredStatus,
          issuedAt: new Date(),
          refundAmount,
          chargingQuantity: effectiveQuantity,
        },
        { transaction: tx },
      );
    });

    emitDomainLog(
      this.logger,
      'payment',
      'info',
      `[Invoice] Generated ${resolvedInvoice?.invoiceNumber || resolvedInvoice?.id} booking=${b.id} total=₹${Number(totalAmount).toFixed(2)}`,
      { bookingId: String(b.id), userId: b.userId ? String(b.userId) : undefined },
    );

    if (sendEmail && resolvedInvoice && user && user.email && resolvedInvoice.invoiceNumber) {
      const durationHours = Math.floor((b.durationMinutes || 0) / 60);
      const durationMins = (b.durationMinutes || 0) % 60;
      const durationStr = `${String(durationHours).padStart(2, '0')}:${String(durationMins).padStart(2, '0')}:00`;
      const chargeDate = new Date(b.createdAt || resolvedInvoice.issuedAt || new Date()).toLocaleString('en-GB', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
      });
      const invoiceDateStr = new Date(resolvedInvoice.issuedAt || new Date()).toLocaleString('en-GB', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
      });

      const emailPayload = {
        invoiceNo: resolvedInvoice.invoiceNumber,
        invoiceDate: invoiceDateStr.replace(',', ''),
        billedTo: {
          name: user.name || user.businessName || 'Customer',
          email: user.email,
          contactNo: user.mobile || 'N/A',
          gstin: user.gstin || 'N/A',
        },
        billedBy: {
          name: getBrandConfig().legalName,
          gstin: getBrandConfig().gstin,
          address: getBrandConfig().address,
        },
        stationInfo: {
          name: station?.name || 'Charging Station',
          chargeSpot: b.connectorId ? `Connector ${b.connectorId}` : 'N/A',
        },
        chargeDetails: {
          description: 'Service Charge',
          hsnCode: '998729',
          pricePerUnit: Number(rate).toFixed(2),
          unitConsumed: Number(effectiveQuantity).toFixed(3),
          chargedOn: chargeDate.replace(',', ''),
          duration: durationStr,
          amount: Number(subTotalVal).toFixed(2),
        },
        totals: {
          total: Number(subTotalVal).toFixed(2),
          discount: '0.00',
          cashback: '0.00',
          // Source Bug #4 preserved 1:1: intra-state CGST/SGST split hardcoded
          cgstPercent: (Number(gstPercent) / 2).toString(),
          cgstAmount: (Number(gstAmountVal) / 2).toFixed(2),
          sgstPercent: (Number(gstPercent) / 2).toString(),
          sgstAmount: (Number(gstAmountVal) / 2).toFixed(2),
          grandTotal: Number(totalAmount).toFixed(2),
        },
      };

      this.sendInvoiceEmailFn(user.email, emailPayload).catch((err) => {
        emitDomainLog(this.logger, 'integrations', 'warn', `[Invoice] Email delivery failed booking=${b.id}: ${err?.message || err}`);
      });
    }

    return resolvedInvoice;
  }

  async _resolveBookingAndInvoice(rawId) {
    const cleanId = String(rawId || '').trim();
    if (!cleanId) return { booking: null, invoiceModel: null };

    let booking = await queryOne(
      `SELECT * FROM "Bookings" WHERE "id" = $1 OR "bookingCode" = $1 OR "transactionId" = $1 LIMIT 1`,
      [cleanId],
    );
    let invoiceModel = null;

    if (!booking) {
      const invWithPrefix = cleanId.startsWith('INV-') ? cleanId : `INV-${cleanId}`;
      const invWithYear = cleanId.startsWith('INV-2026-') ? cleanId : `INV-2026-${cleanId.replace(/^INV-/, '')}`;
      invoiceModel = await queryOne(
        `SELECT * FROM "Invoices"
         WHERE "id" = $1 OR "invoiceNumber" = $1 OR "invoiceNumber" = $2 OR "invoiceNumber" = $3 OR "bookingId" = $1
         LIMIT 1`,
        [cleanId, invWithPrefix, invWithYear],
      );
      if (invoiceModel?.bookingId) {
        booking = await queryOne(`SELECT * FROM "Bookings" WHERE "id" = $1 LIMIT 1`, [invoiceModel.bookingId]);
      }
    }

    return { booking, invoiceModel };
  }

  async _enforceOwnership(requestingUser, booking, invoiceModel) {
    if (!requestingUser?.id) return;
    const targetUserId = booking?.userId || invoiceModel?.userId;
    if (targetUserId && String(targetUserId).trim() !== String(requestingUser.id).trim()) {
      const u = await this.models.User.findByPk(requestingUser.id).catch(() => null);
      const role = String(u?.role || requestingUser.role || '').toLowerCase();
      if (!['admin', 'superadmin', 'super_admin', 'station_owner'].includes(role)) {
        throw new InvoiceError('Forbidden', 403, 'FORBIDDEN');
      }
    }
  }

  async getBookingInvoice(rawId, requestingUser = null) {
    const { booking, invoiceModel: initialInvoice } = await this._resolveBookingAndInvoice(rawId);
    if (!booking && !initialInvoice) {
      throw new InvoiceError('Invoice or Booking not found', 404, 'INVOICE_NOT_FOUND');
    }

    await this._enforceOwnership(requestingUser, booking, initialInvoice);

    const invoice = initialInvoice || (await this.ensureBookingInvoice(booking));
    const bookingUserId = booking?.userId || invoice.userId;
    const user = bookingUserId ? await this.models.User.findByPk(bookingUserId).catch(() => null) : null;
    const stationId = booking?.stationId || invoice.stationId;
    const station = stationId ? await this.models.Station.findByPk(stationId).catch(() => null) : null;

    const b = booking || {};
    const durationHours = Math.floor((b.durationMinutes || 0) / 60);
    const durationMins = (b.durationMinutes || 0) % 60;
    const durationStr = `${String(durationHours).padStart(2, '0')}:${String(durationMins).padStart(2, '0')}:00`;
    const effectiveBookingId = booking?.id || invoice.bookingId || invoice.id;
    const rawItems = typeof invoice.items === 'string' ? JSON.parse(invoice.items) : (Array.isArray(invoice.items) ? invoice.items : []);

    // Source Bug #4 preserved 1:1: intra-state CGST/SGST hardcoded
    return {
      id: invoice.id,
      invoiceId: invoice.id,
      bookingId: effectiveBookingId,
      bookingCode: booking?.bookingCode || 'N/A',
      transactionId: booking?.transactionId || 'N/A',
      invoiceNumber: invoice.invoiceNumber,
      invoiceType: 'Service Invoice',
      status: invoice.status,
      issuedAt: invoice.issuedAt,
      currency: invoice.currency || 'INR',
      downloadUrl: `/data/ev/invoices/booking/${effectiveBookingId}/download`,
      invoiceDownloadUrl: `/data/ev/invoices/booking/${effectiveBookingId}/download`,
      clientDetails: {
        clientName: user?.name || user?.businessName || invoice.clientName || 'Customer',
        clientEmail: user?.email || 'N/A',
        clientContactNo: user?.mobile || 'N/A',
        clientGstin: user?.gstin || 'N/A',
      },
      companyDetails: {
        companyName: getBrandConfig().legalName,
        companyGstin: getBrandConfig().gstin,
        companyLogo: getBrandConfig().logoUrl,
        companyAddress: getBrandConfig().address,
        website: getBrandConfig().websiteUrl,
        email: getBrandConfig().supportEmail,
        phone: getBrandConfig().supportPhone,
      },
      stationDetails: {
        stationId: station?.id || invoice.stationId || 'N/A',
        stationName: station?.name || invoice.businessName || 'Charging Station',
        stationAddress: station ? [station.address, station.city, station.pincode].filter(Boolean).join(', ') : 'N/A',
        chargeSpot: b.connectorId ? `Connector ${b.connectorId}` : 'N/A',
      },
      items: rawItems.map((item) => ({
        description: item.description || 'Service Charge',
        hsnCode: '998729',
        unitPrice: item.unitPrice || 0,
        unitConsumed: item.chargingQuantity || item.qty || invoice.chargingQuantity || 0,
        chargedOn: b.createdAt || invoice.issuedAt,
        duration: durationStr,
        amount: item.amount || 0,
      })),
      financials: {
        subTotal: invoice.subTotal || 0,
        discount: 0.00,
        cashback: 0.00,
        gstPercent: invoice.gstPercent || 18,
        gstAmount: invoice.gstAmount || 0,
        cgstPercent: (invoice.gstPercent || 18) / 2,
        cgstAmount: Math.round(((invoice.gstAmount || 0) / 2) * 100) / 100,
        sgstPercent: (invoice.gstPercent || 18) / 2,
        sgstAmount: Math.round(((invoice.gstAmount || 0) / 2) * 100) / 100,
        refundAmount: invoice.refundAmount || 0,
        totalAmount: invoice.totalAmount || 0,
        chargingQuantity: invoice.chargingQuantity || 0,
      },
    };
  }

  async buildInvoiceTemplateData(rawId, requestingUser = null) {
    let { booking, invoiceModel } = await this._resolveBookingAndInvoice(rawId);
    if (!booking && !invoiceModel) {
      throw new InvoiceError('Invoice or Booking not found', 404, 'INVOICE_NOT_FOUND');
    }

    await this._enforceOwnership(requestingUser, booking, invoiceModel);

    const invoice = invoiceModel || (await this.ensureBookingInvoice(booking));
    if (!booking && invoice) {
      booking = {
        id: invoice.bookingId || invoice.id,
        userId: invoice.userId,
        stationId: invoice.stationId,
        createdAt: invoice.issuedAt || invoice.createdAt,
        durationMinutes: 0,
        durationSeconds: 0,
      };
    }

    const station = (booking.stationId || invoice.stationId)
      ? await this.models.Station.findByPk(booking.stationId || invoice.stationId).catch(() => null)
      : null;
    const finalUserId = booking.userId || invoice.userId;
    const user = finalUserId ? await this.models.User.findByPk(finalUserId).catch(() => null) : null;

    const formatDate = (date) => {
      if (!date) return 'N/A';
      return new Date(date).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    };

    const issueDate = formatDate(invoice.issuedAt || booking.createdAt || new Date());
    const rawInvNum = invoice.invoiceNumber || 'INV-2026-000001';
    const formattedInvoiceNumber = rawInvNum.startsWith('INV-2026-')
      ? rawInvNum
      : rawInvNum.replace(/^INV-/, 'INV-2026-');

    const durationHours = Math.floor((booking.durationMinutes || 0) / 60);
    const durationMins = (booking.durationMinutes || 0) % 60;
    const durationSecs = (booking.durationSeconds || 0) % 60;
    const durationStr = `${String(durationHours).padStart(2, '0')}:${String(durationMins).padStart(2, '0')}:${String(durationSecs).padStart(2, '0')}`;

    let vehicleNumber = booking.vehiclePlate ? String(booking.vehiclePlate).trim() : null;
    if (!vehicleNumber && booking.vehicleId) {
      const veh = await this.models.Vehicle.findByPk(booking.vehicleId).catch(() => null);
      if (veh?.vehicleNumber) vehicleNumber = veh.vehicleNumber;
    }

    const rawItems = invoice.items || [];
    const itemsList = typeof rawItems === 'string' ? JSON.parse(rawItems) : (Array.isArray(rawItems) ? rawItems : []);
    const formattedItems = itemsList.map((item) => ({
      description: item.description || 'Service Charges',
      sac_code: item.sacCode || item.sac_code || item.hsnCode || '998729',
      price_per_unit: item.unitPrice || item.price_per_unit || 0,
      unit_consumed: item.chargingQuantity || item.qty || item.unit_consumed || invoice.chargingQuantity || 0,
      charged_on: item.charged_on || issueDate,
      duration: item.duration || durationStr,
      amount: item.amount || 0,
    }));

    const brand = getBrandConfig();
    // Source Bug #4 preserved 1:1: intra-state CGST/SGST hardcoded without IGST split
    const templateData = {
      company_logo: DEFAULT_BRAND_LOGO,
      company_name: brand.legalName,
      company_gstin: brand.gstin,
      company_address: brand.address,
      company_website: brand.websiteUrl,
      company_support_email: brand.supportEmail,
      company_support_phone: brand.supportPhone,
      invoice_no: formattedInvoiceNumber,
      invoice_date: issueDate,
      invoice_type: 'Service Invoice',
      customer_name: user?.name || user?.businessName || invoice.clientName || 'Customer',
      customer_email: user?.email || 'N/A',
      customer_phone: user?.mobile || user?.phone || 'N/A',
      station_name: station?.name || invoice.businessName || brand.defaultStationLabel,
      connector_name: booking.connectorId ? `Connector ${booking.connectorId}` : 'Connector 1',
      vehicle_number: vehicleNumber,
      items: formattedItems.length > 0
        ? formattedItems
        : [
          {
            description: 'Service Charges',
            sac_code: '998729',
            price_per_unit: invoice.subTotal || 0,
            unit_consumed: 1,
            charged_on: issueDate,
            duration: durationStr,
            amount: invoice.subTotal || 0,
          },
        ],
      total: invoice.subTotal || 0,
      discount: 0.00,
      cgst_percent: (invoice.gstPercent || 18) / 2,
      cgst: Math.round(((invoice.gstAmount || 0) / 2) * 100) / 100,
      sgst_percent: (invoice.gstPercent || 18) / 2,
      sgst: Math.round(((invoice.gstAmount || 0) / 2) * 100) / 100,
      refund: invoice.refundAmount || 0,
      grand_total: invoice.totalAmount || 0,
    };

    return { templateData, formattedInvoiceNumber, htmlContent: renderInvoiceHtml(templateData) };
  }

  async downloadBookingInvoice(rawId, requestingUser = null, options = {}) {
    const { templateData, formattedInvoiceNumber, htmlContent } = await this.buildInvoiceTemplateData(
      rawId,
      requestingUser,
    );
    if (options.format === 'html' || options.preview) {
      return { contentType: 'text/html; charset=utf-8', filename: `invoice-${formattedInvoiceNumber}.html`, body: htmlContent };
    }
    const pdfBuffer = await this.generatePdfFn(htmlContent);
    return {
      contentType: 'application/pdf',
      filename: `invoice-${formattedInvoiceNumber}.pdf`,
      body: pdfBuffer,
      templateData,
    };
  }
}

export default InvoiceService;
