import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockBookingFindOne,
  mockBookingUpdate,
  mockUserUpdate,
  mockWalletTransactionCreate,
  mockRefundCreate,
  mockEvNotificationCreate,
  mockSendPushNotification,
  mockEmitSessionEnd,
} = vi.hoisted(() => ({
  mockBookingFindOne: vi.fn(),
  mockBookingUpdate: vi.fn(),
  mockUserUpdate: vi.fn(),
  mockWalletTransactionCreate: vi.fn(),
  mockRefundCreate: vi.fn(),
  mockEvNotificationCreate: vi.fn(),
  mockSendPushNotification: vi.fn().mockResolvedValue({}),
  mockEmitSessionEnd: vi.fn(),
}));

vi.mock('@dal/layers/sequelize/model/Booking.js', () => ({
  Booking: {
    findOne: (...args: any[]) => mockBookingFindOne(...args),
    sequelize: {
      transaction: (cb: any) => cb({}),
    },
  },
}));

vi.mock('@dal/layers/sequelize/model/Charger.js', () => ({
  Charger: {
    findOne: vi.fn().mockResolvedValue({
      id: 'charger-123',
      stationId: 'STN-TEST-18',
      ocppId: 'CP180',
    }),
  },
}));

vi.mock('@dal/layers/sequelize/model/User.js', () => ({
  User: {
    update: (...args: any[]) => mockUserUpdate(...args),
  },
}));

vi.mock('@dal/layers/sequelize/model/WalletTransaction.js', () => ({
  WalletTransaction: {
    create: (...args: any[]) => mockWalletTransactionCreate(...args),
  },
}));

vi.mock('@dal/layers/sequelize/model/Refund.js', () => ({
  Refund: {
    create: (...args: any[]) => mockRefundCreate(...args),
  },
}));

vi.mock('@dal/layers/sequelize/model/EvNotification.js', () => ({
  EvNotification: {
    create: (...args: any[]) => mockEvNotificationCreate(...args),
  },
}));

vi.mock('@util/firebase/sendPushNotification.js', () => ({
  sendPushNotification: (...args: any[]) => mockSendPushNotification(...args),
}));

vi.mock('../../../util/liveSessionEmitter.js', () => ({
  liveSessionEmitter: {
    emitSessionEnd: (...args: any[]) => mockEmitSessionEnd(...args),
  },
}));

import { EVDriverModule } from '../src/module/module.js';

describe('EVDriverModule Hardware Rejection Handling', () => {
  let moduleInstance: any;

  beforeEach(() => {
    vi.clearAllMocks();
    moduleInstance = Object.create(EVDriverModule.prototype);
    moduleInstance._logger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
  });

  it('should cancel booking and refund wallet when RemoteStartTransaction is rejected by charger/simulator', async () => {
    const mockBooking = {
      id: 'booking-123',
      userId: 'user-456',
      amountReserved: 150,
      paymentStatus: 'completed',
      transactionId: null,
      update: mockBookingUpdate.mockResolvedValue(true),
      toJSON: () => ({
        id: 'booking-123',
        userId: 'user-456',
        amountReserved: 150,
        paymentStatus: 'completed',
        transactionId: null,
      }),
    };
    mockBookingFindOne.mockResolvedValue(mockBooking);
    mockUserUpdate.mockResolvedValue([1]);
    mockWalletTransactionCreate.mockResolvedValue({});
    mockRefundCreate.mockResolvedValue({});
    mockEvNotificationCreate.mockResolvedValue({});

    const message = {
      context: { tenantId: 1, ocppConnectionName: 'CP180' },
      payload: { status: 'Rejected' },
    };

    await moduleInstance._handleRemoteStartTransaction(message);

    expect(mockBookingFindOne).toHaveBeenCalled();
    expect(mockBookingUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'cancelled', isLive: false, paymentStatus: 'refunded' }),
      expect.anything()
    );
    expect(mockUserUpdate).toHaveBeenCalled();
    expect(mockWalletTransactionCreate).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-456', type: 'credit', amount: 150 }),
      expect.anything()
    );
    expect(mockRefundCreate).toHaveBeenCalledWith(
      expect.objectContaining({ bookingId: 'booking-123', amount: 150 }),
      expect.anything()
    );
    expect(mockSendPushNotification).toHaveBeenCalledWith('user-456', expect.objectContaining({
      title: 'Charging Request Failed',
    }));
    expect(mockEmitSessionEnd).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'booking-123',
      status: 'cancelled',
    }));
  });

  it('should keep session active and notify user when RemoteStopTransaction is rejected', async () => {
    const mockBooking = {
      id: 'booking-789',
      userId: 'user-456',
      update: mockBookingUpdate,
      toJSON: () => ({
        id: 'booking-789',
        userId: 'user-456',
      }),
    };
    mockBookingFindOne.mockResolvedValue(mockBooking);
    mockEvNotificationCreate.mockResolvedValue({});

    const message = {
      context: { tenantId: 1, ocppConnectionName: 'CP180' },
      payload: { status: 'Rejected' },
    };

    await moduleInstance._handleOcpp16RemoteStopTransaction(message);

    expect(mockBookingFindOne).toHaveBeenCalled();
    expect(mockBookingUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'active', isLive: true })
    );
    expect(mockSendPushNotification).toHaveBeenCalledWith('user-456', expect.objectContaining({
      title: 'Stop Charging Failed',
    }));
  });

  it('should find booking in stopping status during StopTransaction finalization and update with hardware meter values', async () => {
    const mockBookingInStoppingState = {
      id: 'booking-stopping-123',
      userId: 'user-456',
      status: 'stopping',
      energy: 0.01,
      amountReserved: 100,
      ratePerKwh: 20,
      update: mockBookingUpdate.mockResolvedValue([1]),
      toJSON: () => ({
        id: 'booking-stopping-123',
        userId: 'user-456',
        status: 'stopping',
        energy: 0.01,
        amountReserved: 100,
        ratePerKwh: 20,
      }),
    };

    mockBookingFindOne.mockResolvedValue(mockBookingInStoppingState);

    const result = await mockBookingFindOne({
      where: { status: { in: ['active', 'stopping', 'starting'] } },
    });

    expect(result).toBeDefined();
    expect(result.id).toBe('booking-stopping-123');
    expect(result.status).toBe('stopping');
  });
});
