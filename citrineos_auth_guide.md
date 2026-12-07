# CitrineOS: Authentication & Authorization APIs Guide

CitrineOS me teen level par authentication aur authorization handle hota hai:
1. **API Authentication (System Access):** REST APIs ko protect karne ke liye (Bearer Token/OIDC).
2. **Charging Station Authentication:** WebSocket connection par basic auth and TLS certificates.
3. **EV Driver Authorization:** RFID Cards, QR payments, aur whitelist tokens ko authorize karne ke liye (OCPP Authorize flows).

---

## 1. API Authentication (System Rest Access)

REST APIs ko unauthorized access se secure karne ke liye server fastify auth provider use karta hai.

*   **Config Location:** `util.authProvider` (in server system configs).
*   **Providers Supported:**
    1.  **OIDC Auth Provider (`OIDCAuthProvider`):** OpenID Connect standard par kaam karta hai (jaise Keycloak ya Okta integration). Isme incoming HTTP request ke headers me `Authorization: Bearer <token>` check hota hai.
    2.  **Local Bypass Provider (`LocalBypassAuthProvider`):** Local development aur tests ke liye bypass security logic provide karta hai.

---

## 2. Charging Station WebSocket Authentication

Jab koi charging station CitrineOS se connect hota hai, tab uski security configure hoti hai:
*   **Port 8081:** Open WebSocket port (No Auth - only for local testing).
*   **Port 8082:** Basic HTTP Authentication required. Charger ko server connect karne ke liye Basic Auth header bhejna hoga.
*   **Ports 8443 / 8444:** TLS Secure port (Mutual TLS / Client Certificates).

### Password Update REST API:
*   **Endpoint:** `POST /configuration/password` (internally mapped from `OCPP2_Namespace.PasswordType`)
*   **File:** [ConfigurationDataApi.ts](file:///d:/Nest/citrineos-core/packages/core/src/modules/Configuration/src/module/DataApi.ts#L117)
*   **Request Body Schema:**
    ```json
    {
      "ocppConnectionName": "StationID_1",
      "password": "NewSecurePassword123",
      "setOnCharger": true
    }
    ```
*   **Kaise kaam karta hai?**
    1.  Ye database (Device Model repository) me `SecurityCtrlr` component ke `BasicAuthPassword` variable ko update karta hai.
    2.  Agar `setOnCharger: true` hai, to ye direct station ko ek OCPP `SetVariables` request bhejta hai taaki station ka password bhi on-the-fly change ho jaye.

---

## 3. EV Driver Authorization APIs

EV drivers jab card scan karte hain ya app se charging session start karte hain, to authentication in components ke through handle hota hai:

### A. OCPP Authorize Message Handler
*   **Decorator:** `@AsHandler([OCPPVersion.OCPP2_0_1], OCPP_CallAction.Authorize)`
*   **File:** [EVDriverModule.ts](file:///d:/Nest/citrineos-core/packages/core/src/modules/EVDriver/src/module/module.ts#L288)
*   **Kaise kaam karta hai?**
    1.  **Token Validation:** IdToken (jaise RFID UID) ke formats aur values ko validate karta hai.
    2.  **Certificate Check:** ISO15118 contract certificates aur hash data check karta hai.
    3.  **Whitelist Lookup:** DB me `SequelizeAuthorizationRepository` se check karta hai ki card whitelisted hai ya nahi.
    4.  **Restrictions Check:** Kisi specific EVSE ya Connector types par restriction hai ya nahi (e.g. `allowedConnectorTypes`).
    5.  **RealTime Checking:** `RealTimeAuthorizer` plugin ko run karke external billing/payment APIs se auth sync karta hai.

---

### B. Whitelist / Cache Management Message APIs
In endpoints se central system station ki local authentication capabilities ko control karta hai:

#### 1. Send Local Authorization List (SendLocalList)
*   **REST Endpoint:** `POST /evdriver/sendlocallist`
*   **File:** [EVDriverOcpp2Api.ts](file:///d:/Nest/citrineos-core/packages/core/src/modules/EVDriver/src/module/2/MessageApi.ts#L387)
*   **Use Case:** Station ko whitelisted cards (tokens) ki list push karna taaki bina active internet connection ke bhi station driver ko authorize kar sake.

#### 2. Get Local List Version (GetLocalListVersion)
*   **REST Endpoint:** `GET /evdriver/locallistversion`
*   **File:** [EVDriverOcpp2Api.ts](file:///d:/Nest/citrineos-core/packages/core/src/modules/EVDriver/src/module/2/MessageApi.ts#L428)
*   **Use Case:** Station par current stored offline whitelist list ka version number check karna.

#### 3. Clear Cache (ClearCache)
*   **REST Endpoint:** `POST /evdriver/clearcache`
*   **File:** [EVDriverOcpp2Api.ts](file:///d:/Nest/citrineos-core/packages/core/src/modules/EVDriver/src/module/2/MessageApi.ts#L364)
*   **Use Case:** Station ke memory cache me store hue authentication tokens ko clear karne ki command dena.

---

### C. QR Payment Web Authorization (OCPP 2.1 Only)

Driver jab phone se station ka QR code scan karke charge karna chahta hai:

#### 1. Initiate Web Payment Route
*   **REST Endpoint:** `POST /evdriver/webpayment/initiate`
*   **File:** [EVDriverOcpp2Api.ts](file:///d:/Nest/citrineos-core/packages/core/src/modules/EVDriver/src/module/2/MessageApi.ts#L501)
*   **Use Case:**
    1.  QR url me embedded **TOTP (Time-based One-time Password)** ko station ke configured `WebPaymentsCtrlr.SharedSecret` se match karta hai.
    2.  Driver ke specific energy/cost limits cache me store karta hai.
    3.  Station ko `NotifyWebPaymentStarted` command bhej kar specific EVSE connector ko lock kar deta hai taaki payment complete hone tak koi aur use na kar sake.
