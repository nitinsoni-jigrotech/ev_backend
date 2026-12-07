// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


interface ColumnDef {
  type: any;
  allowNull?: boolean;
  defaultValue?: any;
}

export default {
  up: async (queryInterface: QueryInterface) => {
    console.log('Running comprehensive live schema check to ensure all model columns exist...');

    const schemaUpdates: Record<string, Record<string, ColumnDef>> = {
      Invoices: {
        refundAmount: { type: DataTypes.DOUBLE, defaultValue: 0 },
        chargingQuantity: { type: DataTypes.DOUBLE, defaultValue: 0 },
        tenantId: { type: DataTypes.STRING, allowNull: true },
        businessName: { type: DataTypes.STRING, allowNull: true },
        clientName: { type: DataTypes.STRING, allowNull: true },
        companyLogo: { type: DataTypes.STRING, allowNull: true },
        items: { type: DataTypes.JSON, allowNull: true },
        subTotal: { type: DataTypes.DOUBLE, defaultValue: 0 },
        gstAmount: { type: DataTypes.DOUBLE, defaultValue: 0 },
        gstPercent: { type: DataTypes.INTEGER, defaultValue: 18 },
        totalAmount: { type: DataTypes.DOUBLE, defaultValue: 0 },
        currency: { type: DataTypes.STRING, defaultValue: 'INR' },
        status: { type: DataTypes.STRING, defaultValue: 'issued' },
        issuedAt: { type: DataTypes.DATE, allowNull: true },
      },
      Users: {
        fcmToken: { type: DataTypes.STRING, allowNull: true },
        mobile: { type: DataTypes.STRING, allowNull: true },
        password: { type: DataTypes.STRING, allowNull: true },
        avatar: { type: DataTypes.STRING, allowNull: true },
        status: { type: DataTypes.STRING, defaultValue: 'Active' },
        walletBalance: { type: DataTypes.DOUBLE, defaultValue: 0 },
        address: { type: DataTypes.TEXT, allowNull: true },
        city: { type: DataTypes.STRING, allowNull: true },
        state: { type: DataTypes.STRING, allowNull: true },
        businessName: { type: DataTypes.STRING, allowNull: true },
        vehicles: { type: DataTypes.INTEGER, defaultValue: 0 },
        tenantId: { type: DataTypes.INTEGER, allowNull: true },
        otp: { type: DataTypes.STRING, allowNull: true },
        otpExpiresAt: { type: DataTypes.DATE, allowNull: true },
        accountType: { type: DataTypes.STRING, allowNull: true },
        countryCode: { type: DataTypes.STRING, allowNull: true },
        referralCode: { type: DataTypes.STRING, allowNull: true },
        latitude: { type: DataTypes.DOUBLE, allowNull: true },
        longitude: { type: DataTypes.DOUBLE, allowNull: true },
        mpin: { type: DataTypes.STRING, allowNull: true },
        biometricEnabled: { type: DataTypes.BOOLEAN, defaultValue: false },
      },
      Stations: {
        pincode: { type: DataTypes.STRING, allowNull: true },
        rating: { type: DataTypes.DOUBLE, defaultValue: 0 },
        reviewCount: { type: DataTypes.INTEGER, defaultValue: 0 },
        pricePerUnit: { type: DataTypes.DOUBLE, defaultValue: 0 },
        currency: { type: DataTypes.STRING, defaultValue: 'INR' },
        connectorTypes: { type: DataTypes.JSONB, allowNull: true },
        maxPower: { type: DataTypes.DOUBLE, defaultValue: 0 },
        image: { type: DataTypes.TEXT, allowNull: true },
        isFastCharging: { type: DataTypes.BOOLEAN, defaultValue: false },
        totalChargers: { type: DataTypes.INTEGER, defaultValue: 0 },
        uptime: { type: DataTypes.DOUBLE, defaultValue: 0 },
        revenue: { type: DataTypes.DOUBLE, defaultValue: 0 },
        rejectionReason: { type: DataTypes.TEXT, allowNull: true },
        changeRequestNote: { type: DataTypes.TEXT, allowNull: true },
        sector: { type: DataTypes.STRING, allowNull: true },
        contactNumber: { type: DataTypes.STRING, allowNull: true },
        priceDC: { type: DataTypes.DOUBLE, defaultValue: 18 },
        priceAC: { type: DataTypes.DOUBLE, defaultValue: 12 },
        parkingFeePerHour: { type: DataTypes.DOUBLE, defaultValue: 20 },
        sessionFee: { type: DataTypes.DOUBLE, defaultValue: 20 },
        convenienceFee: { type: DataTypes.DOUBLE, defaultValue: 15 },
        gstPercent: { type: DataTypes.INTEGER, defaultValue: 18 },
        isOpen: { type: DataTypes.BOOLEAN, defaultValue: true },
        openTime: { type: DataTypes.STRING, allowNull: true },
        closeTime: { type: DataTypes.STRING, allowNull: true },
        totalSlots: { type: DataTypes.INTEGER, defaultValue: 20 },
        availableSlots: { type: DataTypes.INTEGER, defaultValue: 0 },
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
      Chargers: {
        connectorType: { type: DataTypes.JSONB, allowNull: true },
        name: { type: DataTypes.STRING, allowNull: true },
        pricePerUnit: { type: DataTypes.DOUBLE, defaultValue: 0 },
        totalSlots: { type: DataTypes.INTEGER, defaultValue: 1 },
        availableSlots: { type: DataTypes.INTEGER, defaultValue: 1 },
        powerLabel: { type: DataTypes.STRING, allowNull: true },
        image: { type: DataTypes.TEXT, allowNull: true },
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
      Bookings: {
        vehicleId: { type: DataTypes.STRING, allowNull: true },
        bookingCode: { type: DataTypes.STRING, allowNull: true },
        energyCharge: { type: DataTypes.DOUBLE, defaultValue: 0 },
        sessionCharge: { type: DataTypes.DOUBLE, defaultValue: 0 },
        convenienceFee: { type: DataTypes.DOUBLE, defaultValue: 0 },
        ratePerKwh: { type: DataTypes.DOUBLE, defaultValue: 0 },
        reservedUntil: { type: DataTypes.DATE, allowNull: true },
        currentCost: { type: DataTypes.DOUBLE, defaultValue: 0 },
        connectorId: { type: DataTypes.STRING, allowNull: true },
        connectorType: { type: DataTypes.JSONB, allowNull: true },
        connectorName: { type: DataTypes.STRING, allowNull: true },
        power: { type: DataTypes.DOUBLE, allowNull: true },
        chargePercent: { type: DataTypes.INTEGER, defaultValue: 0 },
        isLive: { type: DataTypes.BOOLEAN, defaultValue: false },
        isPaused: { type: DataTypes.BOOLEAN, defaultValue: false },
        initialBattery: { type: DataTypes.INTEGER, allowNull: true },
        finalBattery: { type: DataTypes.INTEGER, allowNull: true },
        avgPower: { type: DataTypes.DOUBLE, allowNull: true },
        maxPower: { type: DataTypes.DOUBLE, allowNull: true },
        durationMinutes: { type: DataTypes.INTEGER, allowNull: true },
        efficiency: { type: DataTypes.INTEGER, allowNull: true },
        amountReserved: { type: DataTypes.DOUBLE, defaultValue: 0 },
        actualAmount: { type: DataTypes.DOUBLE, defaultValue: 0 },
        refundedAmount: { type: DataTypes.DOUBLE, defaultValue: 0 },
        gstAmount: { type: DataTypes.DOUBLE, defaultValue: 0 },
        gstPercent: { type: DataTypes.INTEGER, defaultValue: 18 },
        paidFrom: { type: DataTypes.STRING, defaultValue: 'wallet' },
        paymentStatus: { type: DataTypes.STRING, defaultValue: 'pending' },
        estimatedStayMinutes: { type: DataTypes.INTEGER, allowNull: true },
        confirmedAt: { type: DataTypes.DATE, allowNull: true },
        rating: { type: DataTypes.INTEGER, allowNull: true },
        limitAmount: { type: DataTypes.DOUBLE, allowNull: true },
        limitKwh: { type: DataTypes.DOUBLE, allowNull: true },
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
      StationOwnerUsers: {
        userId: { type: DataTypes.STRING, allowNull: true },
        otp: { type: DataTypes.STRING, allowNull: true },
        otpExpiresAt: { type: DataTypes.DATE, allowNull: true },
        fcmToken: { type: DataTypes.STRING, allowNull: true },
        phone: { type: DataTypes.STRING, allowNull: true },
        company: { type: DataTypes.STRING, allowNull: true },
        status: { type: DataTypes.STRING, defaultValue: 'Active' },
        businessName: { type: DataTypes.STRING, allowNull: true },
        gstin: { type: DataTypes.STRING, allowNull: true },
        pan: { type: DataTypes.STRING, allowNull: true },
        registeredAddress: { type: DataTypes.STRING, allowNull: true },
        accountHolder: { type: DataTypes.STRING, allowNull: true },
        bankName: { type: DataTypes.STRING, allowNull: true },
        accountNumber: { type: DataTypes.STRING, allowNull: true },
        ifsc: { type: DataTypes.STRING, allowNull: true },
        avatar: { type: DataTypes.STRING, allowNull: true },
        bookingEvents: { type: DataTypes.BOOLEAN, defaultValue: true },
        chargingEvents: { type: DataTypes.BOOLEAN, defaultValue: true },
        settlementUpdates: { type: DataTypes.BOOLEAN, defaultValue: true },
        chargerFaults: { type: DataTypes.BOOLEAN, defaultValue: true },
        customerReviews: { type: DataTypes.BOOLEAN, defaultValue: true },
      },
      TechnicianUsers: {
        otp: { type: DataTypes.STRING, allowNull: true },
        otpExpiresAt: { type: DataTypes.DATE, allowNull: true },
        fcmToken: { type: DataTypes.STRING, allowNull: true },
        avatar: { type: DataTypes.STRING, allowNull: true },
      },
      Ratings: {
        bookingId: { type: DataTypes.STRING, allowNull: true },
        comment: { type: DataTypes.TEXT, allowNull: true },
        userName: { type: DataTypes.STRING, allowNull: true },
        userAvatar: { type: DataTypes.STRING, allowNull: true },
        likes: { type: DataTypes.INTEGER, defaultValue: 0 },
        dislikes: { type: DataTypes.INTEGER, defaultValue: 0 },
        verified: { type: DataTypes.BOOLEAN, defaultValue: true },
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
      Favourites: {
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
      Vehicles: {
        brand: { type: DataTypes.STRING, allowNull: true },
        vehicleType: { type: DataTypes.STRING, allowNull: true },
        model: { type: DataTypes.STRING, allowNull: true },
        chargingType: { type: DataTypes.STRING, allowNull: true },
        batteryCapacity: { type: DataTypes.STRING, allowNull: true },
        range: { type: DataTypes.DOUBLE, defaultValue: 0 },
        image: { type: DataTypes.TEXT, allowNull: true },
        description: { type: DataTypes.STRING, allowNull: true },
        status: { type: DataTypes.STRING, defaultValue: 'Active' },
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
      SupportTickets: {
        subject: { type: DataTypes.STRING, allowNull: true },
        category: { type: DataTypes.STRING, allowNull: true },
        subCategory: { type: DataTypes.STRING, allowNull: true },
        stationId: { type: DataTypes.STRING, allowNull: true },
        chargerId: { type: DataTypes.STRING, allowNull: true },
        transactionId: { type: DataTypes.STRING, allowNull: true },
        description: { type: DataTypes.TEXT, allowNull: true },
        attachment: { type: DataTypes.STRING, allowNull: true },
        contactEmail: { type: DataTypes.STRING, allowNull: true },
        contactPhone: { type: DataTypes.STRING, allowNull: true },
        status: { type: DataTypes.STRING, defaultValue: 'open' },
        priority: { type: DataTypes.STRING, defaultValue: 'medium' },
        assignedTo: { type: DataTypes.STRING, allowNull: true },
        messages: { type: DataTypes.JSONB, defaultValue: [] },
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
      WalletTopUps: {
        paymentMethodId: { type: DataTypes.STRING, allowNull: true },
        paymentMethodLabel: { type: DataTypes.STRING, allowNull: true },
        upiId: { type: DataTypes.STRING, allowNull: true },
        gatewayRef: { type: DataTypes.STRING, allowNull: true },
        failureReason: { type: DataTypes.STRING, allowNull: true },
        walletTransactionId: { type: DataTypes.STRING, allowNull: true },
        completedAt: { type: DataTypes.DATE, allowNull: true },
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
      WalletTransactions: {
        title: { type: DataTypes.STRING, allowNull: true },
        category: { type: DataTypes.STRING, defaultValue: 'topup' },
        status: { type: DataTypes.STRING, defaultValue: 'Success' },
        description: { type: DataTypes.STRING, allowNull: true },
        reference: { type: DataTypes.STRING, allowNull: true },
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
      SavedCards: {
        type: { type: DataTypes.STRING, allowNull: true },
        brand: { type: DataTypes.STRING, allowNull: true },
        last4: { type: DataTypes.STRING, allowNull: true },
        bankName: { type: DataTypes.STRING, allowNull: true },
        cardType: { type: DataTypes.STRING, allowNull: true },
        holderName: { type: DataTypes.STRING, allowNull: true },
        expiryMonth: { type: DataTypes.STRING, allowNull: true },
        expiryYear: { type: DataTypes.STRING, allowNull: true },
        token: { type: DataTypes.STRING, allowNull: true },
        upiId: { type: DataTypes.STRING, allowNull: true },
        isDefault: { type: DataTypes.BOOLEAN, defaultValue: false },
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
      Refunds: {
        status: { type: DataTypes.STRING, defaultValue: 'pending' },
        notes: { type: DataTypes.TEXT, allowNull: true },
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
      Offers: {
        maxUses: { type: DataTypes.INTEGER, defaultValue: 0 },
        usedCount: { type: DataTypes.INTEGER, defaultValue: 0 },
        status: { type: DataTypes.STRING, defaultValue: 'active' },
        tenantId: { type: DataTypes.STRING, allowNull: true },
      },
    };

    for (const [tableName, cols] of Object.entries(schemaUpdates)) {
      try {
        const existingColumns = await queryInterface.describeTable(tableName);
        for (const [colName, colDef] of Object.entries(cols)) {
          if (!existingColumns[colName]) {
            console.log(`Adding missing column "${colName}" to table "${tableName}"...`);
            await _safeAdd(queryInterface, tableName, colName, colDef);
          }
        }
      } catch (err: any) {
        console.warn(`Table "${tableName}" could not be described or updated (may not exist yet):`, err.message);
      }
    }

    console.log('Comprehensive live schema check completed successfully.');
  },

  down: async (queryInterface: QueryInterface) => {
    // No-op down migration to preserve live data safety
  },
};
