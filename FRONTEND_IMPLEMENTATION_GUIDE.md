# EV App - Complete Frontend API Implementation Guide

## 📋 Table of Contents
1. [Setup & Configuration](#setup--configuration)
2. [Authentication APIs](#authentication-apis)
3. [Home Screen APIs](#home-screen-apis)
4. [Station & Search APIs](#station--search-apis)
5. [Booking APIs](#booking-apis)
6. [Live Charging APIs](#live-charging-apis)
7. [Vehicle APIs](#vehicle-apis)
8. [Wallet APIs](#wallet-apis)
9. [Invoice APIs](#invoice-apis)
10. [Rating & Favourites](#rating--favourites)
11. [Error Handling](#error-handling)

---

## Setup & Configuration

```typescript
// api/config.ts
export const API_CONFIG = {
  baseUrl: 'https://your-domain.com/data/ev',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
};

// api/client.ts
interface ApiError {
  error?: string;
  message?: string;
  statusCode?: number;
}

class ApiClient {
  private baseUrl: string;
  private token: string | null = null;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
    this.token = localStorage.getItem('authToken');
  }

  async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    const headers = {
      ...API_CONFIG.headers,
      ...options.headers,
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    try {
      const response = await fetch(url, { ...options, headers });
      
      if (!response.ok) {
        const error: ApiError = await response.json();
        throw {
          message: error.error || error.message || 'Request failed',
          statusCode: response.status,
        };
      }

      return await response.json();
    } catch (error: any) {
      throw {
        message: error.message || 'Network error',
        statusCode: error.statusCode || 0,
      };
    }
  }

  get<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET' });
  }

  post<T>(endpoint: string, data: any): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  put<T>(endpoint: string, data: any): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  delete<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE' });
  }
}

export const api = new ApiClient(API_CONFIG.baseUrl);
```

---

## Authentication APIs

### 1. Register User (Enter Basic Details Screen)

```typescript
// types/auth.ts
interface RegisterIndividualRequest {
  accountType: 'Individual';
  fullName: string;
  countryCode?: string;  // Default: '+91'
  phone: string;
  state?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  email?: string;
  password?: string;
}

interface RegisterEnterpriseRequest {
  accountType: 'Enterprise';
  enterpriseName: string;
  referralCode?: string;
  email?: string;
  password?: string;
}

interface User {
  id: string;
  accountType: string;
  name: string;
  mobile?: string;
  email?: string;
  walletBalance: number;
  city?: string;
  state?: string;
}

// services/authService.ts
export class AuthService {
  async registerIndividual(data: Omit<RegisterIndividualRequest, 'accountType'>) {
    const response = await api.post<{ message: string; user: User }>(
      '/auth/register',
      { accountType: 'Individual', ...data }
    );
    
    // Store user session
    localStorage.setItem('userId', response.user.id);
    localStorage.setItem('userName', response.user.name);
    
    return response.user;
  }
