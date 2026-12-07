# Jakhar EV Charging Platform: Commission & Billing Models Guide

> **Single Source of Truth** for Driver Billing, Platform Deductions, and Payout Calculations across all Supported Ownership and Commission Models.  
> **Last Updated:** 2026-11-06  
> **Core Guarantee:** **Zero-Divergence Invariant** — Har scenario me Driver dwara pay kiya gaya paisa aur sabhi parties ke payouts ka sum **exact to the paisa (1e-6 precision)** match karta hai.

---

## 1. Universal Benchmark Session

Sabhi 10 models ko aapas me compare karne ke liye neeche diye gaye standard session parameters ka use kiya gaya hai:

* **EV Vehicle:** Tata Nexon EV
* **Energy Charged:** **20 kWh**
* **Charging Rate (Tariff):** **₹18.00 / kWh** (DC Fast Charger)
* **Base Energy Subtotal:** $$20\text{ kWh} \times ₹18.00 = \mathbf{₹360.00}$$
* **Government GST:** **18%**
* **Driver Pre-authorization Hold (Booking Start):** **₹500.00**

---

## 2. All-in-One Master Comparison Table

| # | Model / Scenario | Applied Conditions & Rates | Driver Gross Bill | Super Admin (Jakhar) | Regional Admin | Land Owner | Payment Gateway (PayU) | Station Owner (CPO Net) | Kya Fark Pada & Kyon? (Key Reason) |
|---|---|---|---|---|---|---|---|---|---|
| **1** | **Standard Model B (Baseline)** | • Fixed Fees: ₹0<br>• Land: Self Owned<br>• SA: 10%, RA: 5% | **₹424.80**<br>`(₹360 + 18% GST)` | **₹42.48**<br>`(10% of ₹360 + GST)` | **₹21.24**<br>`(5% of ₹360 + GST)` | **₹0.00**<br>`(Apni Zameen)` | **₹10.03**<br>`(2% of Gross + GST)` | **₹351.05**<br>**Full Margin** | **Default Standard Deal:** Owner apni zameen par station chalata hai. Koi extra fee nahi. |
| **2** | **Model B + Flat Fixed Fees** | • Session Fee: ₹20 flat<br>• Conv. Fee: ₹15 flat<br>• Total Fee: ₹35 (+GST ₹41.30) | **₹466.10**<br>**+₹41.30 extra** | **₹83.78**<br>`(₹42.48 + ₹41.30 Fee)` | **₹21.24**<br>`(5% of ₹360 + GST)` | **₹0.00** | **₹11.00**<br>`(2% of ₹466 + GST)` | **₹350.08**<br>`(Unchanged)` | **Driver pays ₹41.30 extra:** 100% fixed fees Super Admin ki pocket me jaati hai. Owner ka share safe rehta hai. |
| **3** | **Model C (Per-kWh Land Rent)** | • Land Rent: ₹1.50/kWh<br>• GST: 18% on rent<br>• Fees: ₹0 | **₹424.80** | **₹42.48** | **₹21.24** | **₹35.40**<br>`(20 kWh × ₹1.50 + GST)` | **₹10.03** | **₹315.65**<br>`(-₹35.40 rent cut)` | **Per-Unit Land Lease:** Land owner ko har session complete hote hi wallet me ₹35.40 instant credit ho jaata hai. |
| **4** | **Model C (% Revenue Land Rent)** | • Land Rent: 5% of Energy<br>• GST: 18% on rent<br>• Fees: ₹0 | **₹424.80** | **₹42.48** | **₹21.24** | **₹21.24**<br>`(5% of ₹360 + GST)` | **₹10.03** | **₹329.81**<br>`(-₹21.24 rent cut)` | **Revenue Share Lease:** Land owner units par nahi, energy sale ke rupaye par 5% hissa leta hai. |
| **5** | **Model C (Fixed Monthly Rent)** | • Rent: Flat ₹20,000/Month<br>• Per-Session Rent: ₹0<br>• Fees: ₹0 | **₹424.80** | **₹42.48** | **₹21.24** | **₹0.00**<br>`(Session me ₹0)` | **₹10.03** | **₹351.05**<br>**Full Margin** | **Monthly Bank Settlement:** Session me Land Owner ka ₹0 katega. Mahine ke aakhri me flat ₹20,000 bank payout hoga. |
| **6** | **Model A (Jakhar Land Owner)** | • Land: Jakhar Owned<br>• Land Rent: ₹1.50/kWh<br>• Rent goes to Super Admin | **₹424.80** | **₹77.88**<br>`(₹42.48 + ₹35.40 Rent)` | **₹21.24** | **₹0.00**<br>`(No 3rd party)` | **₹10.03** | **₹315.65** | **Company Owned Land:** Land rent kisi bahar wale ko dene ke bajaye Super Admin (Jakhar) khud retain karta hai. |
| **7** | **Percentage Fixed Fees** | • Session Fee: 2% of Energy<br>• Conv. Fee: 1% of Energy<br>• Total Fee: 3% (₹10.80 + GST) | **₹437.54**<br>`(+₹12.74 fee)` | **₹55.22**<br>`(₹42.48 + ₹12.74 Fee)` | **₹21.24** | **₹0.00** | **₹10.33** | **₹350.75** | **Dynamic Percentage Fee:** Fixed ₹35 ki jagah fee energy consumption ke hisaab se proportionally badhti/ghatti hai. |
| **8** | **Dual-Mode Commission (₹/kWh)** | • Super Admin: ₹1.00/kWh<br>• Regional Admin: ₹0.50/kWh<br>• Fixed Fees: ₹0 | **₹424.80** | **₹23.60**<br>`(20 × ₹1 + GST)` | **₹11.80**<br>`(20 × ₹0.50 + GST)` | **₹0.00** | **₹10.03** | **₹379.37**<br>**+₹28.32 extra profit!** | **Per-Unit Commission:** Platform ne % ke bajaye ₹1/unit aur ₹0.50/unit liya. Isse Station Owner ka munafa badh gaya! |
| **9** | **No Regional Admin Assigned** | • Station direct with Jakhar<br>• Regional Admin: 0%<br>• Fixed Fees: ₹0 | **₹424.80** | **₹42.48** | **₹0.00**<br>`(No Admin)` | **₹0.00** | **₹10.03** | **₹372.29**<br>**+₹21.24 extra profit!** | **Unassigned Territory:** Beech me koi Admin na hone par Admin ka 5% (₹21.24) Station Owner ke paas hi reh jaata hai. |
| **10** | **Custom Negotiated Deal** | • Custom Contract:<br>SA = 7%, RA = 3%<br>• Fixed Fees: ₹0 | **₹424.80** | **₹29.74**<br>`(7% + GST)` | **₹12.74**<br>`(3% + GST)` | **₹0.00** | **₹10.03** | **₹372.29**<br>**+₹21.24 extra profit!** | **Custom Station Overrides:** Specific station owner ko special discount/rates diye gaye hain jo global settings ko bypass karte hain. |

---

## 3. Detailed Breakdown of Each Model

---

### Model 1: Standard Model B (Baseline Deal)
* **Kahan use hota hai:** Jab Station Owner ki apni zameen ho (Franchisee / Self land), platform koi fixed fee na le raha ho, aur standard commission rates (10% Super Admin, 5% Admin) lagu hon.
* **Driver Side:**
  * Base Energy: $20\text{ kWh} \times ₹18.00 = ₹360.00$
  * GST (18%): $₹360.00 \times 18\% = ₹64.80$
  * **Driver Paid:** **₹424.80** *(₹500 hold me se ₹75.20 wallet me refund)*
* **Deductions:**
  * Super Admin Cut: $₹360 \times 10\% \times 1.18 = \mathbf{₹42.48}$
  * Regional Admin Cut: $₹360 \times 5\% \times 1.18 = \mathbf{₹21.24}$
  * Payment Gateway Cut: $₹424.80 \times 2\% \times 1.18 = \mathbf{₹10.03}$
  * Land Owner Cut: **₹0.00**
* **Station Owner Net Earning:** $₹424.80 - (₹42.48 + ₹21.24 + ₹10.03) = \mathbf{₹351.05}$

---

### Model 2: Model B with Flat Fixed Fees (₹20 Session + ₹15 Convenience)
* **Kahan use hota hai:** Jab station par flat session fee ya convenience fee charge ki jaati hai.
* **Driver Side:**
  * Subtotal: $₹360.00 (\text{Energy}) + ₹35.00 (\text{Fees}) = ₹395.00$
  * GST (18% on ₹395): $₹71.10$
  * **Driver Paid:** **₹466.10** *(Driver se ₹41.30 extra kate)*
* **Deductions:**
  * Fixed Fees Gross (100% to Super Admin): $₹35.00 \times 1.18 = \mathbf{₹41.30}$
  * Super Admin Energy Cut: $\mathbf{₹42.48}$
  * **Super Admin Total:** $₹42.48 + ₹41.30 = \mathbf{₹83.78}$
  * Regional Admin Cut: $\mathbf{₹21.24}$
  * Payment Gateway Cut: $₹466.10 \times 2\% \times 1.18 = \mathbf{₹11.00}$
* **Station Owner Net Earning:** $₹466.10 - (₹83.78 + ₹21.24 + ₹11.00) = \mathbf{₹350.08}$

---

### Model 3: Model C (Per-kWh Land Rent - e.g. ₹1.50/kWh)
* **Kahan use hota hai:** Jab station kisi teesre vyakti (Land Owner) ki zameen par bana ho aur usko har unit par tay rent milna ho.
* **Land Rent Calculation:**
  * Base Rent: $20\text{ kWh} \times ₹1.50 = ₹30.00$
  * GST (18%): $₹30.00 \times 18\% = ₹5.40$
  * **Land Owner Total:** $\mathbf{₹35.40}$ *(Session stop hote hi wallet me `RENT_CREDIT` jata hai)*
* **Station Owner Net Earning:** $₹424.80 - (₹42.48 + ₹21.24 + ₹35.40 + ₹10.03) = \mathbf{₹315.65}$

---

### Model 4: Model C (% Revenue Land Rent - e.g. 5% of Energy Sale)
* **Kahan use hota hai:** Jab Land Owner ke sath "Revenue Share" agreement ho ki station jitna kamayega uska 5% rent hoga.
* **Land Rent Calculation:**
  * Base Rent: $₹360.00 \times 5\% = ₹18.00$
  * GST (18%): $₹18.00 \times 18\% = ₹3.24$
  * **Land Owner Total:** $\mathbf{₹21.24}$
* **Station Owner Net Earning:** $₹424.80 - (₹42.48 + ₹21.24 + ₹21.24 + ₹10.03) = \mathbf{₹329.81}$

---

### Model 5: Model C (Fixed Monthly Rent - e.g. ₹20,000/Month Flat)
* **Kahan use hota hai:** Standard commercial lease jahan Land Owner ko per-session commission se matlab nahi hota, use har mahine flat kiraya chahiye hota hai.
* **Session Calculation:**
  * Session me Land Owner ka cut = **₹0.00**
  * Station Owner ko session ka full share milta hai = **₹351.05**
* **Month-End Payout:**
  * Monthly Auto-Settlement Cron run hoti hai aur Land Owner ke liye ₹20,000 (1% TDS katkar ₹19,800 net) ka `Settlement` sheet banati hai jo direct Bank me payout hoti hai.

---

### Model 6: Model A (Jakhar Land Owner)
* **Kahan use hota hai:** Jab zameen Jakhar EV ki apni ho aur charger kisi franchisee ya operator ne lagaya ho.
* **Calculation:**
  * Land Rent Cut: $20\text{ kWh} \times ₹1.50 \times 1.18 = \mathbf{₹35.40}$
  * Yeh ₹35.40 bahar kisi ko dene ke bajaye **Super Admin** ke platform balance me add hota hai.
  * **Super Admin Total:** $₹42.48 (\text{Energy}) + ₹35.40 (\text{Land}) = \mathbf{₹77.88}$
  * **Station Owner Share:** $\mathbf{₹315.65}$

---

### Model 7: Percentage Fixed Fees (2% Session + 1% Convenience Fee)
* **Kahan use hota hai:** Jab platform flat ₹35 ki jagah percentage fee lena chahe, taaki chhoti charging par kam aur badi charging par zyada fee lage.
* **Fee Calculation:**
  * Session Fee: $₹360 \times 2\% = ₹7.20$
  * Convenience Fee: $₹360 \times 1\% = ₹3.60$
  * Total Fees: $₹7.20 + ₹3.60 = ₹10.80$ (+ 18% GST ₹1.94 = **₹12.74**)
* **Driver Paid:** $₹360 + ₹10.80 + \text{GST} = \mathbf{₹437.54}$
* **Super Admin Earning:** $₹42.48 (\text{Energy}) + ₹12.74 (\text{Fees}) = \mathbf{₹55.22}$

---

### Model 8: Dual-Mode Commission (Per-Unit Mode: ₹1.00/kWh SA & ₹0.50/kWh RA)
* **Kahan use hota hai:** Jab platform percentage ke bajaye per-unit charging margin par kaam karta hai (fleet ya high-volume stations ke liye).
* **Commission Calculation:**
  * Super Admin Cut: $20\text{ kWh} \times ₹1.00 \times 1.18 = \mathbf{₹23.60}$
  * Regional Admin Cut: $20\text{ kWh} \times ₹0.50 \times 1.18 = \mathbf{₹11.80}$
* **Station Owner Net Earning:** $₹424.80 - (₹23.60 + ₹11.80 + ₹10.03) = \mathbf{₹379.37}$  
  *(Owner ko ₹28.32 extra munafa milta hai!)*

---

### Model 9: No Regional Admin Assigned
* **Kahan use hota hai:** Direct onboarded stations jahan koi Regional/Territory Admin nahi hota.
* **Rule:** Code Admin ka cut zero kar deta hai aur woh paisa Super Admin ke bajaye **Station Owner** ko pass karta hai.
* **Station Owner Net Earning:** $₹424.80 - (₹42.48 + ₹10.03) = \mathbf{₹372.29}$  
  *(Owner ko pure ₹21.24 extra milte hain!)*

---

### Model 10: Custom Station Negotiated Deal (Overrides)
* **Kahan use hota hai:** Kisi specific station ya key partner ke sath customized contract (e.g. SA = 7%, RA = 3%).
* **Rule:** Station master me `hasCustomCommission = true` set hote hi global tenant rates bypass ho jaate hain aur specific custom rates execute hote hain.
* **Station Owner Net Earning:** $₹424.80 - (₹29.74 + ₹12.74 + ₹10.03) = \mathbf{₹372.29}$

---

## 4. Universal Formulas & Code Rules

```text
1. Driver Gross Bill      = (Base Energy + Fixed Fees) * (1 + 0.18)
2. Super Admin Share      = Energy Commission (with GST) + 100% Fixed Fees (with GST) + Model A Land Rent
3. Regional Admin Share   = Energy Subtotal * AdminRate% * 1.18 (if assigned, else 0)
4. Land Owner Share       = Model C terms (Per-kWh / % Revenue / Monthly flat via cron)
5. Payment Gateway Fee    = Driver Gross Bill * 2% * 1.18
6. Station Owner Net      = Driver Gross Bill - (Super Admin + Regional Admin + Land Owner + Gateway)

Invariant:
Station Owner + Super Admin + Regional Admin + Land Owner + Gateway === Driver Gross Bill (Zero Divergence)
```

---

## 5. Implementation Files Reference

* **Frontend Financial Engine:** [`src/utils/financialUtils.js`](file:///d:/Nest/jakhar-power-point-admin/src/utils/financialUtils.js)
* **Super Admin Bookings View:** [`src/pages/management/Bookings.jsx`](file:///d:/Nest/jakhar-power-point-admin/src/pages/management/Bookings.jsx)
* **Station Owner Details Modal:** [`src/pages/station_owner/BookingDetailsModal.jsx`](file:///d:/Nest/jakhar-power-point-admin/src/pages/station_owner/BookingDetailsModal.jsx)
* **Backend Financial Engine:** [`citrineos-core/packages/core/src/modules/Jakhar/src/module/financialUtils.ts`](file:///d:/Nest/citrineos-core/packages/core/src/modules/Jakhar/src/module/financialUtils.ts)
* **OCPP StopTransaction Finalizer:** [`citrineos-core/packages/core/src/modules/Transactions/src/module/module.ts`](file:///d:/Nest/citrineos-core/packages/core/src/modules/Transactions/src/module/module.ts)
* **Mobile App Pricing & Cron:** [`citrineos-core/packages/core/src/modules/Jakhar/src/module/EvAppDataApi.ts`](file:///d:/Nest/citrineos-core/packages/core/src/modules/Jakhar/src/module/EvAppDataApi.ts)

