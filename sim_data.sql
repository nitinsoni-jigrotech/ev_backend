DO $do$ 
DECLARE 
    v_tenant_id INT := 1;
    v_location_id INT;
    v_ocpp_station_id INT;
    v_evse_id INT;
    v_connector_id INT;
    
    v_station_app_id VARCHAR := 'ST-SIM-01';
    v_ocpp_connection_name VARCHAR := 'SIM-CHARGER-01';
    v_tariff_id VARCHAR := 'TARIFF-SIM-01';
    v_user_id VARCHAR := 'dummy_drv_sim';
    v_booking_id VARCHAR := 'SIM-BOOKING-01';
    
    conn_name VARCHAR;
    
    /* Type checkers */
    v_st_conn_json BOOLEAN := false;
    v_chg_conn_json BOOLEAN := false;
    v_ct_conn_json BOOLEAN := false;
    v_bk_conn_json BOOLEAN := false;
BEGIN
    /* Check Live DB column types dynamically */
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'Stations' AND column_name = 'connectorTypes' AND data_type LIKE '%json%') INTO v_st_conn_json;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'Chargers' AND column_name = 'connectorType' AND data_type LIKE '%json%') INTO v_chg_conn_json;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ConnectorTypes' AND column_name = 'connectorType' AND data_type LIKE '%json%') INTO v_ct_conn_json;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'Bookings' AND column_name = 'connectorType' AND data_type LIKE '%json%') INTO v_bk_conn_json;

    /* 1. LOCATION */
    SELECT id INTO v_location_id FROM "Locations" WHERE name = 'Renozix Simulator Hub' AND "tenantId" = v_tenant_id LIMIT 1;
    IF v_location_id IS NULL THEN
        INSERT INTO "Locations" (name, address, city, country, "createdAt", "updatedAt", "tenantId")
        VALUES ('Renozix Simulator Hub', 'DLF Cyber City, Phase 2', 'Gurugram', 'IN', NOW(), NOW(), v_tenant_id)
        RETURNING id INTO v_location_id;
    END IF;

    /* 2. SEED FOR BOTH 'SIM-CHARGER-01' AND 'ST-SIM-01' */
    FOREACH conn_name IN ARRAY ARRAY['SIM-CHARGER-01', 'ST-SIM-01'] LOOP
        /* Charging Station */
        SELECT id INTO v_ocpp_station_id FROM "ChargingStations" WHERE "ocppConnectionName" = conn_name AND "tenantId" = v_tenant_id LIMIT 1;
        IF v_ocpp_station_id IS NULL THEN
            INSERT INTO "ChargingStations" ("ocppConnectionName", "locationId", "isOnline", "protocol", "createdAt", "updatedAt", "tenantId")
            VALUES (conn_name, v_location_id, true, 'ocpp2.0.1', NOW(), NOW(), v_tenant_id)
            RETURNING id INTO v_ocpp_station_id;
        ELSE
            UPDATE "ChargingStations" SET "isOnline" = true, "protocol" = 'ocpp2.0.1', "updatedAt" = NOW() WHERE id = v_ocpp_station_id;
        END IF;

        /* EVSE */
        SELECT id INTO v_evse_id FROM "Evses" WHERE "stationId" = v_ocpp_station_id AND "evseId" = '1' LIMIT 1;
        IF v_evse_id IS NULL THEN
            INSERT INTO "Evses" ("tenantId", "stationId", "ocppConnectionName", "evseId", "evseTypeId", "createdAt", "updatedAt")
            VALUES (v_tenant_id, v_ocpp_station_id, conn_name, '1', 1, NOW(), NOW())
            RETURNING id INTO v_evse_id;
        END IF;

        /* Connectors (0, 1, and 2) */
        FOR i IN 0..2 LOOP
            SELECT id INTO v_connector_id FROM "Connectors" WHERE "stationId" = v_ocpp_station_id AND "evseId" = v_evse_id AND "connectorId" = i LIMIT 1;
            IF v_connector_id IS NULL THEN
                INSERT INTO "Connectors" ("tenantId", "ocppConnectionName", "connectorId", "evseTypeConnectorId", "evseId", "stationId", "format", "type", "status", "createdAt", "updatedAt")
                VALUES (v_tenant_id, conn_name, i, i, v_evse_id, v_ocpp_station_id, 'Cable', 'cCCS2', 'Available', NOW(), NOW());
            ELSE
                UPDATE "Connectors" SET "status" = 'Available', "updatedAt" = NOW() WHERE "stationId" = v_ocpp_station_id AND "evseId" = v_evse_id AND "connectorId" = i;
            END IF;
        END LOOP;
    END LOOP;

    /* 3. STATION (EV App Custom Table - Storing JSON string '"CCS2"' so .split() works) */
    IF v_st_conn_json THEN
        IF EXISTS (SELECT 1 FROM "Stations" WHERE id = v_station_app_id) THEN
            EXECUTE 'UPDATE "Stations" SET status = ''active'', "availableSlots" = 2, "isOpen" = true, "connectorTypes" = ''"CCS2"''::jsonb, "updatedAt" = NOW() WHERE id = $1' USING v_station_app_id;
        ELSE
            EXECUTE 'INSERT INTO "Stations" (id, name, "ownerId", address, city, state, pincode, lat, lng, status, facilities, rating, "reviewCount", "pricePerUnit", currency, "connectorTypes", "maxPower", image, "isFastCharging", "totalChargers", uptime, revenue, sector, "contactNumber", "priceDC", "priceAC", "parkingFeePerHour", "sessionFee", "convenienceFee", "gstPercent", "isOpen", "openTime", "closeTime", "totalSlots", "availableSlots", "tenantId", "createdAt", "updatedAt") VALUES ($1, ''Renozix Simulator Hub'', ''OWN_001'', ''DLF Cyber City, Phase 2'', ''Gurugram'', ''Haryana'', ''122002'', 28.4949, 77.0895, ''active'', ''WiFi, Cafe, Lounge, Restroom'', 4.9, 150, 18.5, ''INR'', ''"CCS2"''::jsonb, 150.0, ''https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=1200&q=80'', true, 1, 99.5, 25000.00, ''Cyber City'', ''+91 98111 22334'', 18.5, 12.0, 20.0, 10.0, 15.0, 18, true, ''24 Hours'', ''24 Hours'', 2, 2, ''1'', NOW(), NOW())' USING v_station_app_id;
        END IF;
    ELSE
        IF EXISTS (SELECT 1 FROM "Stations" WHERE id = v_station_app_id) THEN
            UPDATE "Stations" SET status = 'active', "availableSlots" = 2, "isOpen" = true, "connectorTypes" = 'CCS2', "updatedAt" = NOW() WHERE id = v_station_app_id;
        ELSE
            INSERT INTO "Stations" (id, name, "ownerId", address, city, state, pincode, lat, lng, status, facilities, rating, "reviewCount", "pricePerUnit", currency, "connectorTypes", "maxPower", image, "isFastCharging", "totalChargers", uptime, revenue, sector, "contactNumber", "priceDC", "priceAC", "parkingFeePerHour", "sessionFee", "convenienceFee", "gstPercent", "isOpen", "openTime", "closeTime", "totalSlots", "availableSlots", "tenantId", "createdAt", "updatedAt") VALUES (v_station_app_id, 'Renozix Simulator Hub', 'OWN_001', 'DLF Cyber City, Phase 2', 'Gurugram', 'Haryana', '122002', 28.4949, 77.0895, 'active', 'WiFi, Cafe, Lounge, Restroom', 4.9, 150, 18.5, 'INR', 'CCS2', 150.0, 'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=1200&q=80', true, 1, 99.5, 25000.00, 'Cyber City', '+91 98111 22334', 18.5, 12.0, 20.0, 10.0, 15.0, 18, true, '24 Hours', '24 Hours', 2, 2, '1', NOW(), NOW());
        END IF;
    END IF;

    /* 4. CHARGER (EV App Custom Table) */
    IF v_chg_conn_json THEN
        IF EXISTS (SELECT 1 FROM "Chargers" WHERE id = v_ocpp_connection_name) THEN
            EXECUTE 'UPDATE "Chargers" SET status = ''active'', "availableSlots" = 2, "connectorType" = ''"CCS2"''::jsonb, "updatedAt" = NOW() WHERE id = $1' USING v_ocpp_connection_name;
        ELSE
            EXECUTE 'INSERT INTO "Chargers" (id, "stationId", "ocppId", type, "connectorType", name, status, uptime, power, "pricePerUnit", "totalSlots", "availableSlots", "powerLabel", "tenantId", "createdAt", "updatedAt") VALUES ($1, $2, $1, ''DC Fast CCS2'', ''"CCS2"''::jsonb, ''Gun 1 (Simulator)'', ''active'', 99.5, 150.0, 18.5, 2, 2, ''Up to 150 kW'', ''1'', NOW(), NOW())' USING v_ocpp_connection_name, v_station_app_id;
        END IF;
    ELSE
        IF EXISTS (SELECT 1 FROM "Chargers" WHERE id = v_ocpp_connection_name) THEN
            UPDATE "Chargers" SET status = 'active', "availableSlots" = 2, "connectorType" = 'CCS2', "updatedAt" = NOW() WHERE id = v_ocpp_connection_name;
        ELSE
            INSERT INTO "Chargers" (id, "stationId", "ocppId", type, "connectorType", name, status, uptime, power, "pricePerUnit", "totalSlots", "availableSlots", "powerLabel", "tenantId", "createdAt", "updatedAt") VALUES (v_ocpp_connection_name, v_station_app_id, v_ocpp_connection_name, 'DC Fast CCS2', 'CCS2', 'Gun 1 (Simulator)', 'active', 99.5, 150.0, 18.5, 2, 2, 'Up to 150 kW', '1', NOW(), NOW());
        END IF;
    END IF;

    /* 5. MAPPINGS */
    IF NOT EXISTS (SELECT 1 FROM "ChargerTypes" WHERE "stationId" = v_station_app_id AND "chargerId" = v_ocpp_connection_name AND "chargerType" = 'DC Fast CCS2') THEN
        INSERT INTO "ChargerTypes" (id, "stationId", "chargerId", "chargerType", status, "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), v_station_app_id, v_ocpp_connection_name, 'DC Fast CCS2', 'active', NOW(), NOW());
    END IF;

    IF v_ct_conn_json THEN
        IF NOT EXISTS (SELECT 1 FROM "ConnectorTypes" WHERE "stationId" = v_station_app_id AND "chargerId" = v_ocpp_connection_name) THEN
            EXECUTE 'INSERT INTO "ConnectorTypes" (id, "stationId", "chargerId", "connectorType", status, "createdAt", "updatedAt") VALUES (gen_random_uuid(), $1, $2, ''"CCS2"''::jsonb, ''active'', NOW(), NOW())' USING v_station_app_id, v_ocpp_connection_name;
        END IF;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM "ConnectorTypes" WHERE "stationId" = v_station_app_id AND "chargerId" = v_ocpp_connection_name AND "connectorType" = 'CCS2') THEN
            INSERT INTO "ConnectorTypes" (id, "stationId", "chargerId", "connectorType", status, "createdAt", "updatedAt")
            VALUES (gen_random_uuid(), v_station_app_id, v_ocpp_connection_name, 'CCS2', 'active', NOW(), NOW());
        END IF;
    END IF;

    /* 6. TARIFFS */
    IF NOT EXISTS (SELECT 1 FROM "Tariffs" WHERE "tariffId" = v_tariff_id) THEN
        INSERT INTO "Tariffs" (currency, "pricePerKwh", "pricePerMin", "pricePerSession", "authorizationAmount", "paymentFee", "taxRate", "tariffId", "validFrom", description, "tenantId", "createdAt", "updatedAt")
        VALUES ('INR', 18.50, 0.00, 10.00, 500.00, 15.00, 0.18, v_tariff_id, NOW(), '[{"language": "en", "text": "Simulator DC Fast Tariff"}]'::jsonb, v_tenant_id, NOW(), NOW());
    END IF;

    /* 7. USER */
    IF NOT EXISTS (SELECT 1 FROM "Users" WHERE id = v_user_id) THEN
        INSERT INTO "Users" (id, name, email, mobile, password, role, status, "walletBalance", city, state, vehicles, "tenantId", "createdAt", "updatedAt")
        VALUES (v_user_id, 'Simulator Driver', 'simulator@renozix.com', '9876543210', 'hash123', 'EV_USER', 'Active', 5000.00, 'Gurugram', 'Haryana', 1, '1', NOW(), NOW());
    END IF;

    /* 8. BOOKING */
    IF v_bk_conn_json THEN
        IF EXISTS (SELECT 1 FROM "Bookings" WHERE id = v_booking_id) THEN
            EXECUTE 'UPDATE "Bookings" SET status = ''confirmed'', "connectorType" = ''"CCS2"''::jsonb, "isLive" = false, "isPaused" = false, "updatedAt" = NOW() WHERE id = $1' USING v_booking_id;
        ELSE
            EXECUTE 'INSERT INTO "Bookings" (id, "bookingCode", "userId", "stationId", "chargerId", "connectorId", "connectorType", "connectorName", status, "paymentStatus", "paidFrom", amount, "amountReserved", "energyCharge", "sessionCharge", "convenienceFee", "ratePerKwh", "gstPercent", "gstAmount", energy, "isLive", "isPaused", "startTime", "endTime", "estimatedStayMinutes", "tenantId", "createdAt", "updatedAt") VALUES ($1, ''BK-SIM-01'', $2, $3, $4, ''1'', ''"CCS2"''::jsonb, ''Gun 1 (Simulator)'', ''confirmed'', ''completed'', ''wallet'', 500.00, 500.00, 450.00, 20.00, 30.00, 18.50, 18, 90.00, 0.0, false, false, NOW(), NOW() + INTERVAL ''2 hours'', 60, ''1'', NOW(), NOW())' USING v_booking_id, v_user_id, v_station_app_id, v_ocpp_connection_name;
        END IF;
    ELSE
        IF EXISTS (SELECT 1 FROM "Bookings" WHERE id = v_booking_id) THEN
            UPDATE "Bookings" SET status = 'confirmed', "connectorType" = 'CCS2', "isLive" = false, "isPaused" = false, "updatedAt" = NOW() WHERE id = v_booking_id;
        ELSE
            INSERT INTO "Bookings" (id, "bookingCode", "userId", "stationId", "chargerId", "connectorId", "connectorType", "connectorName", status, "paymentStatus", "paidFrom", amount, "amountReserved", "energyCharge", "sessionCharge", "convenienceFee", "ratePerKwh", "gstPercent", "gstAmount", energy, "isLive", "isPaused", "startTime", "endTime", "estimatedStayMinutes", "tenantId", "createdAt", "updatedAt") VALUES (v_booking_id, 'BK-SIM-01', v_user_id, v_station_app_id, v_ocpp_connection_name, '1', 'CCS2', 'Gun 1 (Simulator)', 'confirmed', 'completed', 'wallet', 500.00, 500.00, 450.00, 20.00, 30.00, 18.50, 18, 90.00, 0.0, false, false, NOW(), NOW() + INTERVAL '2 hours', 60, '1', NOW(), NOW());
        END IF;
    END IF;

    RAISE NOTICE '✅ Done! String saved properly in JSON columns.';
END $do$;
