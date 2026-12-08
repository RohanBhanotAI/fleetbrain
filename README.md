# FleetBrain — Live-Layer Route Optimization Engine, REST API & Native iOS / CarPlay App

> Built for the **AWS Amplify "Amplify Your Ideas" Hackathon** (`#commercial-potential`) using **AWS Amplify (Gen 3)** (Managed Serverless PostgreSQL 17, Row-Level Security, Better Auth, PostgREST Data API, and Amplify Hosting).

## Overview
Community healthcare clinicians, home-care nurses, EV couriers, and local field service teams lose hours every week to static stop ordering, unpredictable traffic light corridors, freight rail crossings, winter weather delays, and mid-day visit overruns.

**FleetBrain** is a real, zero-demo **Time-Dependent Live-Layer Route Optimization Engine** with:
1. **Public B2B REST API v1** (`POST /api/v1/optimize`, `GET /api/v1/layers`, `POST /api/v1/location`, `GET /api/v1/conditions`) — drop-in routing, live street intelligence, and GPS telemetry for any mobile app or fleet platform.
2. **Real-Time Web Command Center (`/`)** — 3D OpenFreeMap architecture, live Open-Meteo weather physics, real OpenStreetMap EV fast chargers, real OSRM street-network matrices, Ontario 511 / Cambridge highway cameras, protected 30-minute lunch breaks, 1-tap `+15m Late` recovery, and CRA `$0.70/km` mileage CSV export.
3. **Native iOS + Apple CarPlay App (`ios/FleetBrainiOS/`)** — SwiftUI + MapKit 3D with live Apple road traffic (`showsTraffic`), real `MKDirections.calculateETA()` live traffic matrix, interactive Live Layers sheet (18 arterial traffic lights, 5 CP/CN rail crossings, 5 school zones, 5 highway cameras), 1-tap **Home Start Location** (current GPS + `MKLocalSearchCompleter`), modern Bento Live Speed & Telemetry Dashboard, and Apple CarPlay (`CarPlay.framework`) sync.

## Live-Layer Fusion Engine (`fleetbrain-td-alns-live-layers-v2`)
FleetBrain compiles all real-world street intelligence into an $O(1)$ spatial leg cache before running Time-Dependent ALNS + 2-opt (`< 75 ms` for 10 visits):

- **Layer 1 · Street Graph & Bottlenecks:** Arterial traffic signals, CP/CN freight rail crossings, and active school zones (`08:00–09:05` & `14:40–15:50`) via OpenStreetMap Overpass + curated regional arterial nodes.
- **Layer 2 · Live Weather Physics:** Real-time temperature, snowfall, precipitation, and wind via Open-Meteo — adjusts travel times and cold-weather EV range automatically.
- **Layer 3 · Live Traffic Matrix:** Real Apple `MKDirections.calculateETA()` live traffic on iOS + OSRM real road-network matrix on Web/API.
- **Layer 4 · Self-Learning GPS Red-Light Dwell Memory:** Continuous `CoreLocation` GPS pings (`POST /api/v1/location`) detect when a vehicle stops `< 6 km/h` within `65m` of a traffic signal or rail crossing, record real wait times by `(signalId, hourOfDay)`, and emit live `stuckAlert` notifications if stalled `≥ 150s`.
- **Layer 5 · Highway & Municipal Cameras:** Ontario 511 Highway 401/8 corridor cameras + live Cambridge camera wall links.

## Public REST API v1
| Endpoint | Method | Purpose |
|---|---|---|
| `/api/v1/optimize` | `POST` | Time-Dependent Live-Layer ALNS optimization with protected lunch break, per-leg signal/rail intel, Apple/Google Maps URLs, and CRA `$0.70/km` mileage |
| `/api/v1/layers` | `GET` | Live street intelligence field (traffic lights, rail crossings, school zones, cameras, active probes, learned GPS bottlenecks) |
| `/api/v1/location` | `POST` / `GET` | Continuous GPS ingestion, jitter-filtered odometer km, CRA mileage, and real-time red-light / rail dwell detection |
| `/api/v1/conditions` | `GET` | Ontario 511 highway camera directory + live MTO events (when `ONTARIO_511_API_KEY` is configured) |

## AWS Amplify Gen 3 Database & Hosting
- **Hosting Build Spec:** [`amplify.yml`](./amplify.yml) (Next.js 15 App Router SSR)
- **PostgreSQL 17 + RLS Migration:** [`amplify/migrations/001_init.sql`](./amplify/migrations/001_init.sql)
  - Tables: `fleets`, `vehicles`, `delivery_stops`, `dispatch_runs`, `disruption_events`
  - Zero-PII public view: `public_stop_tracker`
  - Row-Level Security (RLS) separating Dispatcher fleet ownership from Driver vehicle-scoped updates

## Getting Started Locally
### Web App & API
```bash
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

### Production Build & Typecheck
```bash
npm run typecheck
npm run build
```

### Native iOS + Apple CarPlay App
```bash
cd ios/FleetBrainiOS
xcodegen generate
open FleetBrainiOS.xcodeproj
```
Select your iPhone or iPhone Simulator and run.

## License
Released under the [MIT License](./LICENSE).
