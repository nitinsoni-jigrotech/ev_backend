# EV App - Frontend API Implementation Guide

## Base Configuration

```typescript
const API_BASE_URL = 'https://your-domain.com/data/ev';
const AUTH_HEADER = 'Authorization'; // If using JWT

interface ApiResponse<T> {
  data?: T;
  error?: string;
  message?: string;
}

// API Client with error handling
async function apiCall<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || error.message || 'Request failed');
  }

  return response.json();
}
```

---

## 🔐 Authentication APIs

### 1. Register User (Enter Basic Details Screen)

**Endpoint:** `POST /data/ev/auth/register`

**Request Body:**
```typescript
interface RegisterRequest {
  accountType: 'Individual' | 'Enterprise';
  // Individual fields
  fullName?: string;          // Required for Individual
  countryCode?: string;        // Default: '+91'
  phone?: string;              // Required for Individual
  state?: string;
  city?: string;
  latitude?: number;           // From "Detect Current Location"
  longitude?: number;
  // Enterprise fields
  enterpriseName?: string;     // Required for Enterprise
  referralCode?: string;
  // Optional credentials
  email?: string;
  password?: string;
}

interface User {
  id: string;
  accountType: string;
  name: string;
  mobile?: string;
  email?: string;
  role: string;
  status: string;
  walletBalance: number;
  city?: string;
  state?: string;
}
```

**Usage:**
```typescript
// Individual Account
const registerIndividual = async (data: {
  fullName: string;
  phone: string;
  state?: string;
  city?: string;
}) => {
  const response = await apiCall<{ message: string; user: User }>(
    '/auth/register',
    {
      method: 'POST',
      body: JSON.stringify({
        accountType: 'Individual',
        ...data,
      }),
    }
  );
  return response.user;
};

// Enterprise Account
const registerEnterprise = async (data: {
  enterpriseName: string;
  referralCode?: string;
}) => {
  const response = await apiCall<{ message: string; user: User }>(
    '/auth/register',
    {
      method: 'POST',
      body: JSON.stringify({
        accountType: 'Enterprise',
        ...data,
      }),
    }
  );
  return response.user;
};
```

**Error Handling:**
```typescript
try {
  await registerIndividual({ fullName: 'John Doe', phone: '9876543210' });
} catch (error) {
  if (error.message.includes('already exists')) {
    // Handle 409: Email already registered
    showError('This email is already registered. Please login instead.');
  } else if (error.message.includes('required')) {
    // Handle 400: Missing required fields
    showError('Please fill in all required fields.');
  }
}
```

---

### 2. Login with Email

**Endpoint:** `POST /data/ev/auth/login`

```typescript
const login = async (email: string, password: string) => {
  const response = await apiCall<{ message: string; user: User }>(
    '/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }
  );
  
  // Store user session
  localStorage.setItem('userId', response.user.id);
  localStorage.setItem('userName', response.user.name);
  
  return response.user;
};
```

**Errors:**
- `401`: Invalid credentials
- `403`: Account suspended

---

### 3. OTP Authentication

**Send OTP:**
```typescript
const sendOTP = async (mobile: string) => {
  const response = await apiCall<{ message: string; otp: string }>(
    '/auth/send-otp',
    {
      method: 'POST',
      body: JSON.stringify({ mobile }),
    }
  );
  
  // In production, OTP is sent via SMS, not returned in response
  // Dev mode returns OTP for testing
  return response.otp;
};
```

**Verify OTP:**
```typescript
const verifyOTP = async (mobile: string, otp: string) => {
  const response = await apiCall<{ message: string; user: User }>(
    '/auth/verify-otp',
    {
      method: 'POST',
      body: JSON.stringify({ mobile, otp }),
    }
  );
  
  return response.user;
};
```

**Errors:**
- `400`: Invalid or expired OTP
- `404`: User not found

---

## 🏠 Home Screen API

**Endpoint:** `GET /data/ev/home/:userId`
