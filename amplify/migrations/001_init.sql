-- FleetBrain: AWS Amplify Gen 3 (PostgreSQL 17 + Row-Level Security)
-- Relational schema for multi-role EV & same-day courier dispatch

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Fleets (multi-tenant workspaces owned by a Better Auth dispatcher user)
CREATE TABLE IF NOT EXISTS fleets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  depot_name TEXT NOT NULL,
  depot_lat DOUBLE PRECISION NOT NULL,
  depot_lng DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Vehicles (EV / Hybrid / Cold-Chain fleet assets with optional assigned driver)
CREATE TABLE IF NOT EXISTS vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fleet_id UUID NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
  assigned_driver_user_id TEXT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('ev_van', 'ev_cargo', 'refrigerated_ev', 'hybrid_van')),
  color TEXT NOT NULL DEFAULT '#06B6D4',
  capacity_kg INTEGER NOT NULL DEFAULT 450,
  battery_capacity_kwh DOUBLE PRECISION NOT NULL DEFAULT 80,
  current_battery_pct DOUBLE PRECISION NOT NULL DEFAULT 80,
  kwh_per_km DOUBLE PRECISION NOT NULL DEFAULT 1.45,
  cost_per_km_usd DOUBLE PRECISION NOT NULL DEFAULT 0.25,
  co2_kg_per_km DOUBLE PRECISION NOT NULL DEFAULT 0.04,
  cold_chain BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'broken_down', 'charging')),
  current_lat DOUBLE PRECISION NOT NULL,
  current_lng DOUBLE PRECISION NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Delivery Stops / Orders (with public read-only tracking token)
CREATE TABLE IF NOT EXISTS delivery_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fleet_id UUID NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
  assigned_vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  code TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  address TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  demand_kg INTEGER NOT NULL DEFAULT 25,
  window_start_min INTEGER NOT NULL,
  window_end_min INTEGER NOT NULL,
  service_min INTEGER NOT NULL DEFAULT 8,
  priority TEXT NOT NULL DEFAULT 'P3_STANDARD' CHECK (priority IN ('P1_EXPRESS', 'P2_PRIORITY', 'P3_STANDARD')),
  requires_cold_chain BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'assigned', 'in_transit', 'delivered', 'failed')),
  eta_min INTEGER,
  tracking_token TEXT UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(8), 'hex'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Dispatch Runs (Executive ROI & Optimization Audit Ledger)
CREATE TABLE IF NOT EXISTS dispatch_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fleet_id UUID NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
  scenario_id TEXT NOT NULL,
  scenario_name TEXT NOT NULL,
  strategy_mode TEXT NOT NULL CHECK (strategy_mode IN ('balanced', 'emergency', 'green_ev', 'profit')),
  naive_distance_km DOUBLE PRECISION NOT NULL,
  optimized_distance_km DOUBLE PRECISION NOT NULL,
  distance_saved_pct DOUBLE PRECISION NOT NULL,
  dollars_saved_usd DOUBLE PRECISION NOT NULL,
  co2_saved_kg DOUBLE PRECISION NOT NULL,
  on_time_sla_pct DOUBLE PRECISION NOT NULL,
  charge_stops_count INTEGER NOT NULL DEFAULT 0,
  solve_time_ms INTEGER NOT NULL,
  disruptions_handled INTEGER NOT NULL DEFAULT 0,
  routes_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Disruption Events (Breakdowns, Rush Orders, Painted Hazard Polygons)
CREATE TABLE IF NOT EXISTS disruption_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fleet_id UUID NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
  dispatch_run_id UUID REFERENCES dispatch_runs(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('breakdown', 'rush_order', 'hazard_zone', 'driver_delivered', 'nl_command')),
  title TEXT NOT NULL,
  explanation TEXT NOT NULL,
  sim_time_min INTEGER NOT NULL,
  solve_time_ms INTEGER NOT NULL,
  reassigned_count INTEGER NOT NULL DEFAULT 0,
  km_delta DOUBLE PRECISION NOT NULL DEFAULT 0,
  sla_delta DOUBLE PRECISION NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for PostgREST Data API performance
CREATE INDEX IF NOT EXISTS idx_vehicles_fleet ON vehicles(fleet_id);
CREATE INDEX IF NOT EXISTS idx_stops_fleet_status ON delivery_stops(fleet_id, status);
CREATE INDEX IF NOT EXISTS idx_stops_tracking_token ON delivery_stops(tracking_token);
CREATE INDEX IF NOT EXISTS idx_runs_fleet_created ON dispatch_runs(fleet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_disruptions_fleet_created ON disruption_events(fleet_id, created_at DESC);

-- ============================================================================
-- PostgreSQL Row-Level Security (RLS) Policies for Amplify Gen 3 Data API
-- ============================================================================
ALTER TABLE fleets ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE dispatch_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE disruption_events ENABLE ROW LEVEL SECURITY;

-- Dispatchers own and manage their own fleets
CREATE POLICY fleets_owner_all ON fleets
  USING (owner_user_id = current_setting('request.jwt.claim.sub', true))
  WITH CHECK (owner_user_id = current_setting('request.jwt.claim.sub', true));

-- Dispatchers manage all vehicles in their fleet; assigned Drivers can view & report status on their own vehicle
CREATE POLICY vehicles_dispatcher_or_driver ON vehicles
  USING (
    EXISTS (
      SELECT 1 FROM fleets f
      WHERE f.id = vehicles.fleet_id
        AND f.owner_user_id = current_setting('request.jwt.claim.sub', true)
    )
    OR assigned_driver_user_id = current_setting('request.jwt.claim.sub', true)
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM fleets f
      WHERE f.id = vehicles.fleet_id
        AND f.owner_user_id = current_setting('request.jwt.claim.sub', true)
    )
    OR assigned_driver_user_id = current_setting('request.jwt.claim.sub', true)
  );

-- Dispatchers manage stops; Drivers update stops assigned to their vehicle
CREATE POLICY stops_dispatcher_or_driver ON delivery_stops
  USING (
    EXISTS (
      SELECT 1 FROM fleets f
      WHERE f.id = delivery_stops.fleet_id
        AND f.owner_user_id = current_setting('request.jwt.claim.sub', true)
    )
    OR EXISTS (
      SELECT 1 FROM vehicles v
      WHERE v.id = delivery_stops.assigned_vehicle_id
        AND v.assigned_driver_user_id = current_setting('request.jwt.claim.sub', true)
    )
  );

-- Anonymized public view for /track/:token (zero customer PII exposed)
CREATE OR REPLACE VIEW public_stop_tracker AS
SELECT
  s.tracking_token,
  s.code AS order_code,
  s.status,
  s.priority,
  s.window_start_min,
  s.window_end_min,
  s.eta_min,
  v.code AS vehicle_code,
  v.current_battery_pct,
  v.status AS vehicle_status,
  s.updated_at
FROM delivery_stops s
LEFT JOIN vehicles v ON v.id = s.assigned_vehicle_id;

CREATE POLICY runs_owner_all ON dispatch_runs
  USING (
    EXISTS (
      SELECT 1 FROM fleets f
      WHERE f.id = dispatch_runs.fleet_id
        AND f.owner_user_id = current_setting('request.jwt.claim.sub', true)
    )
  );

CREATE POLICY disruptions_owner_all ON disruption_events
  USING (
    EXISTS (
      SELECT 1 FROM fleets f
      WHERE f.id = disruption_events.fleet_id
        AND f.owner_user_id = current_setting('request.jwt.claim.sub', true)
    )
  );
