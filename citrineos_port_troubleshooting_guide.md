# CitrineOS Port Configuration & Troubleshooting Guide

Aapne jo screenshots share kiye hain, unke parameters aur ports ka system status niche clear kiya gaya hai:

---

## 1. 🌐 Port 8090 (Hasura GraphQL) — Status: ✅ ACTIVE & RUNNING

Aapke screenshot mein `http://localhost:8090/v1/graphql` open karne par ye error aa raha hai:
```json
{"errors":[{"message":"PersistedQueryNotSupported","extensions":{"path":"$","code":"not-supported"}}]}
```

### Explanation:
* **Ye error aana is absolute proof ki Hasura running hai.** 
* GraphQL endpoints (`/v1/graphql`) direct browser console mein load karne ke liye nahi hote hain. Browser default mein `GET` request bhejta hai, jabki GraphQL APIs requests ko `POST` method ke zariye accept karti hain.

### Isko access/use kaise karein:
1. **Interactive Console UI ke liye:** Browser mein direct ye URL open karein:
   👉 `http://localhost:8090/console` (Isse Hasura dashboard open hoga jahan aap tables aur data dekh sakte hain).
2. **Flutter / APIs integration ke liye:** Is endpoint par HTTP `POST` requests bhejein request body mein standard GraphQL query ke saath.

---

## 2. 🔐 Port 8085 (Keycloak) — Status: 🛑 NOT RUNNING (Expected in Local Dev)

Aapke screenshot mein `http://localhost:8085` par **"This site can't be reached / refused to connect"** aa raha hai.

### Explanation:
* Aapke current project config (`apps/operator-ui/.env.local`) mein auth provider **`generic`** (Local Bypass) set hai:
  ```env
  NEXT_PUBLIC_AUTH_PROVIDER=generic
  ```
* Local development bypass mode mein authentication NextAuth backend ke standard credentials validation provider se bypass ho jati hai. 
* Is vajah se local Docker setup mein Keycloak container configuration defined nahi hai aur **Keycloak start nahi kiya gaya hai**. Isliye port 8085 default mein connect nahi hoga.

### Keycloak login kab chalega?
* Jab aap **Keycloak (OIDC) mode** configure karenge aur use docker ya manual server par run karenge, tabhi port 8085 access hoga.
* Local dev mode mein, bina Keycloak ke, aap simple `/api/auth/callback/generic` endpoint se dummy user login use kar sakte hain.
