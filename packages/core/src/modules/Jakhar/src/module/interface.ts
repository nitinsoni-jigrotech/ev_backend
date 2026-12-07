// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import type { IModuleApi } from '@citrineos/base';

/**
 * Interface for the Jakhar Super Admin Module API.
 */
export interface IJakharModuleApi extends IModuleApi { }

export const CreateUserSchema = {
  $id: 'CreateUserSchema',
  type: 'object',
  required: ['id', 'name', 'email', 'role'],
  properties: {
    id: { type: 'string', minLength: 1 },
    name: { type: 'string', minLength: 1 },
    email: { type: 'string', format: 'email' },
    role: { type: 'string', enum: ['SUPER_ADMIN', 'ADMIN', 'STATION_OWNER', 'TECHNICIAN', 'EV_USER'] },
    mobile: { type: 'string' },
    password: { type: 'string' },
    avatar: { type: 'string' },
    city: { type: 'string' },
    state: { type: 'string' },
    businessName: { type: 'string' },
  },
};

export const RegisterEvDriverSchema = {
  $id: 'RegisterEvDriverSchema',
  type: 'object',
  required: ['name', 'email'],
  properties: {
    name: { type: 'string', minLength: 1 },
    email: { type: 'string', format: 'email' },
    mobile: { type: 'string' },
    password: { type: 'string' },
    avatar: { type: 'string' },
    city: { type: 'string' },
    state: { type: 'string' },
    vehicles: { type: 'integer', minimum: 0 },
  },
};

export const ApprovalActionSchema = {
  $id: 'ApprovalActionSchema',
  type: 'object',
  required: ['action'],
  properties: {
    action: { type: 'string', enum: ['approve', 'reject', 'forward', 'request_info'] },
    notes: { type: 'string' },
  },
};

export const ByIdParamsSchema = {
  $id: 'ByIdParamsSchema',
  type: 'object',
  required: ['id'],
  properties: {
    id: { type: 'string', minLength: 1 },
  },
};

// --- Admin Panel Schemas ---

export const CreateStationSchema = {
  $id: 'CreateStationSchema',
  type: 'object',
  required: ['basicDetails', 'agreement', 'kycDocuments', 'bankDetails', 'commissionSet'],
  properties: {
    basicDetails: {
      type: 'object',
      properties: {
        stationName: { type: 'string' },
        ownerName: { type: 'string' },
        email: { type: 'string' },
        phone: { type: 'string' },
        stationType: { type: 'string' },
        businessType: { type: 'string' },
        address: { type: 'string' },
        landmark: { type: 'string' },
        city: { type: 'string' },
        state: { type: 'string' },
        pincode: { type: 'string' },
        latitude: { type: 'number' },
        longitude: { type: 'number' },
        timezone: { type: 'string' }
      }
    },
    agreement: {
      type: 'object',
      properties: {
        acceptedTerms: { type: 'boolean' }
      }
    },
    kycDocuments: {
      type: 'object',
      properties: {
        gstCertificate: { type: 'string' },
        businessRegistrationCertificate: { type: 'string' },
        panNumber: { type: 'string' },
        aadhaarNumber: { type: 'string' },
        panCopy: { type: 'string' },
        aadhaarFront: { type: 'string' },
        aadhaarBack: { type: 'string' },
        addressProofType: { type: 'string' },
        addressProofDocument: { type: 'string' },
        propertyOwnershipProof: { type: 'string' },
        leaseAgreement: { type: 'string' }
      }
    },
    bankDetails: {
      type: 'object',
      properties: {
        accountName: { type: 'string' },
        bankName: { type: 'string' },
        branchName: { type: 'string' },
        accountNumber: { type: 'string' },
        confirmAccountNumber: { type: 'string' },
        ifscCode: { type: 'string' },
        accountType: { type: 'string' },
        cancelledCheque: { type: 'string' }
      }
    },
    commissionSet: {
      type: 'object',
      properties: {
        commissionModel: { type: 'string' },
        calculationBasis: { type: 'string' },
        platformCommission: { type: 'number' },
        gstOnCommission: { type: 'number' },
        applicableFor: { type: 'string' },
        effectiveFrom: { type: 'string' },
        minimumCommission: { type: 'number' },
        maximumCommission: { type: 'number' }
      }
    }
  }
};

export const CreateOfferSchema = {
  $id: 'CreateOfferSchema',
  type: 'object',
  required: ['basicInfo', 'discount', 'eligibility', 'schedule'],
  properties: {
    basicInfo: { type: 'object', properties: { offerName: { type: 'string' }, offerCode: { type: 'string' }, offerCategory: { type: 'string' }, description: { type: 'string' } } },
    discount: { type: 'object', properties: { offerType: { type: 'string' }, discountValue: { type: 'number' }, maxDiscount: { type: 'number' }, minOrderAmount: { type: 'number' }, usageLimitPerUser: { type: 'number' } } },
    eligibility: { type: 'object', properties: { userType: { type: ['string', 'array'] }, vehicleType: { type: ['string', 'array'] }, cities: { type: 'array', items: { type: 'string' } }, stations: { type: 'array', items: { type: 'string' } } } },
    schedule: { type: 'object', properties: { startDate: { type: 'string' }, endDate: { type: 'string' }, startTime: { type: 'string' }, endTime: { type: 'string' }, timezone: { type: 'string' }, recurrence: { type: 'array', items: { type: 'string' } } } }
  }
};

export const CreateNotificationSchema = {
  $id: 'CreateNotificationSchema',
  type: 'object',
  required: ['campaignName', 'title', 'audience', 'message'],
  properties: {
    campaignName: { type: 'string' },
    title: { type: 'string' },
    type: { type: 'string' },
    audience: { type: ['string', 'array'] },
    scheduleDate: { type: 'string' },
    scheduleTime: { type: 'string' },
    message: { type: 'string' },
    preheader: { type: 'string' },
    templateStyle: { type: 'string' },
    subject: { type: 'string' }
  }
};

export const CreateChargerTypeSchema = {
  $id: 'CreateChargerTypeSchema',
  type: 'object',
  required: ['name', 'category', 'minPower', 'maxPower', 'unit', 'status'],
  properties: {
    name: { type: 'string' }, category: { type: 'string' }, minPower: { type: 'number' }, maxPower: { type: 'number' }, unit: { type: 'string' }, description: { type: 'string' }, iconUrl: { type: 'string' }, status: { type: 'string' }, displayOrder: { type: 'number' }, metaTitle: { type: 'string' }
  }
};

export const CreateConnectorTypeSchema = {
  $id: 'CreateConnectorTypeSchema',
  type: 'object',
  required: ['name', 'code', 'powerType', 'maxPower', 'status'],
  properties: {
    name: { type: 'string' }, code: { type: 'string' }, powerType: { type: 'string' }, maxPower: { type: 'number' }, description: { type: 'string' }, imageUrl: { type: 'string' }, compatibility: { type: 'string' }, displayOrder: { type: 'number' }, status: { type: 'string' }, metaTitle: { type: 'string' }
  }
};

export const CreateStationTypeSchema = {
  $id: 'CreateStationTypeSchema',
  type: 'object',
  required: ['typeName', 'status', 'applicableFor', 'accessType'],
  properties: {
    typeName: { type: 'string' }, status: { type: 'string' }, description: { type: 'string' }, applicableFor: { type: 'string' }, accessType: { type: 'string' }, iconUrl: { type: 'string' }, displayOrder: { type: 'number' }, features: { type: 'string' }
  }
};

export const CreatePricingPlanSchema = {
  $id: 'CreatePricingPlanSchema',
  type: 'object',
  required: ['planName', 'planCode', 'planType', 'chargingType', 'basePrice', 'currency', 'status'],
  properties: {
    planName: { type: 'string' }, planCode: { type: 'string' }, planType: { type: 'string' }, chargingType: { type: 'string' }, basePrice: { type: 'number' }, currency: { type: 'string' }, peakPrice: { type: 'number' }, offPeakPrice: { type: 'number' }, nightPrice: { type: 'number' }, benefits: { type: 'string' }, description: { type: 'string' }, status: { type: 'string' }
  }
};

export const AdminApprovalActionSchema = {
  $id: 'AdminApprovalActionSchema',
  type: 'object',
  required: ['action'],
  properties: {
    action: { type: 'string', enum: ['approve', 'reject', 'forward'] },
    notes: { type: 'string' },
  },
};

export const TicketRespondSchema = {
  $id: 'TicketRespondSchema',
  type: 'object',
  required: ['message'],
  properties: {
    message: { type: 'string', minLength: 1 },
  },
};

export const CreateChargerSchema = {
  $id: 'CreateChargerSchema',
  type: 'object',
  required: ['id', 'type', 'connectorType', 'power'],
  properties: {
    id: { type: 'string', minLength: 1 },
    ocppId: { type: 'string' },
    type: { type: 'string', enum: ['AC', 'DC'] },
    connectorType: { type: ['string', 'array'], items: { type: 'string' } },
    name: { type: 'string' },
    status: { type: 'string', enum: ['active', 'inactive', 'faulty', 'online', 'offline'] },
    power: { type: 'number', minimum: 0 },
    pricePerUnit: { type: 'number', minimum: 0 },
    totalSlots: { type: 'integer', minimum: 1 },
    powerLabel: { type: 'string' },
    image: { type: 'string' },
  },
};

export const ScanQrSchema = {
  $id: 'ScanQrSchema',
  type: 'object',
  required: ['payload'],
  properties: {
    payload: { type: 'string', minLength: 1 },
  },
};

export const UpdateWebsiteContactInfoSchema = {
  $id: 'UpdateWebsiteContactInfoSchema',
  type: 'object',
  properties: {
    phone: { type: 'string' },
    email: { type: 'string' },
    location: { type: 'string' },
    termsConditions: { type: 'array' },
    privacyPolicy: { type: 'array' },
    refundPolicy: { type: 'array' },
  },
};

export const CreateWebsiteQuerySchema = {
  $id: 'CreateWebsiteQuerySchema',
  type: 'object',
  required: ['name', 'email', 'subject', 'message'],
  properties: {
    name: { type: 'string' },
    email: { type: 'string' },
    phone: { type: 'string' },
    contactNumber: { type: 'string' },
    subject: { type: 'string' },
    message: { type: 'string' },
  },
};

export const CreateWebsitePartnerRequestSchema = {
  $id: 'CreateWebsitePartnerRequestSchema',
  type: 'object',
  required: ['name', 'businessName', 'city', 'contactNumber', 'chargers', 'businessType'],
  properties: {
    name: { type: 'string' },
    businessName: { type: 'string' },
    city: { type: 'string' },
    contactNumber: { type: 'string' },
    chargers: { type: 'string' },
    businessType: { type: 'string' },
  },
};

export const AdminLoginSchema = {
  $id: 'AdminLoginSchema',
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string', format: 'email' },
    password: { type: 'string' }
  }
};

export const AdminVerifyOtpSchema = {
  $id: 'AdminVerifyOtpSchema',
  type: 'object',
  required: ['tempToken', 'otp'],
  properties: {
    tempToken: { type: 'string' },
    otp: { type: 'string', minLength: 6, maxLength: 6 }
  }
};

export const AdminResendOtpSchema = {
  $id: 'AdminResendOtpSchema',
  type: 'object',
  required: ['tempToken'],
  properties: {
    tempToken: { type: 'string' }
  }
};

export const Toggle2FASchema = {
  $id: 'Toggle2FASchema',
  type: 'object',
  required: ['roleName', 'is2FAEnabled'],
  properties: {
    roleName: { type: 'string' },
    is2FAEnabled: { type: 'boolean' }
  }
};
