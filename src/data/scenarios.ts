import type {
  ChargingStation,
  DeliveryStop,
  FleetScenario,
  StopPriority,
  Vehicle,
} from "@/types/fleet";
import { createCirclePolygon } from "@/lib/geo";

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const NYC_CUSTOMERS = [
  ["Hudson Labs", "350 Hudson St, SoHo"],
  ["Mercer BioClinic", "142 Mercer St, SoHo"],
  ["Chelsea Market Fresh", "75 9th Ave, Chelsea"],
  ["Flatiron Print Studio", "18 E 21st St, Flatiron"],
  ["Bryant Park Roasters", "1065 Ave of the Americas"],
  ["Midtown MedSupply", "405 Lexington Ave"],
  ["Nomad Design House", "1170 Broadway, NoMad"],
  ["Gramercy Dental Group", "210 E 22nd St"],
  ["Tribeca Roastery", "62 Laight St, Tribeca"],
  ["FiDi Legal Courier", "28 Liberty St, FiDi"],
  ["Union Sq Pharmacy", "34 E 14th St"],
  ["Kips Bay Imaging", "550 1st Ave"],
  ["Hell's Kitchen Catering", "610 W 46th St"],
  ["Upper West Organics", "2140 Broadway, UWS"],
  ["Lincoln Center Props", "140 W 65th St"],
  ["Upper East Boutique", "980 Madison Ave, UES"],
  ["Lenox Hill Labs", "100 E 77th St"],
  ["East Village Vinyl", "112 St Marks Pl"],
  ["Lower East Bakery", "168 Orchard St"],
  ["Battery Park Tech", "17 State St"],
  ["Hudson Yards Studio", "30 Hudson Yards"],
  ["Sutton Place Florist", "415 E 57th St"],
  ["Murray Hill Diagnostics", "240 Madison Ave"],
  ["Garment District Fabrics", "265 W 37th St"],
  ["Greenwich Village Books", "85 Bleecker St"],
  ["DUMBO Robotics Hub", "55 Water St, Brooklyn"],
  ["Williamsburg Coffee Lab", "134 N 6th St, Brooklyn"],
  ["LIC Cold Storage", "47-10 Austell Pl, Queens"],
  ["Astoria Bakery Depot", "31-14 Broadway, Queens"],
  ["Greenpoint Craft Goods", "67 West St, Brooklyn"],
];

const SF_CUSTOMERS = [
  ["Mission Bay Biotech", "1650 Owens St"],
  ["SoMa Hardware Lab", "548 Market St"],
  ["Hayes Valley Roasters", "420 Octavia St"],
  ["Dogpatch Cold Logistics", "2250 3rd St"],
  ["FiDi Express Legal", "101 California St"],
  ["Marina Health Clinic", "2300 Chestnut St"],
  ["North Beach Artisans", "1520 Grant Ave"],
  ["Castro Pharmacy Express", "4080 18th St"],
  ["Potrero Design Works", "1450 Mariposa St"],
  ["Noe Valley Grocers", "3980 24th St"],
  ["Pacific Heights Dental", "2100 Webster St"],
  ["Chinatown Herbal Co", "840 Stockton St"],
  ["Embarcadero Pier Depot", "1 Ferry Building"],
  ["Inner Sunset Organics", "1320 9th Ave"],
  ["Presidio Robotics", "103 Montgomery St"],
  ["Civic Center Print", "350 McAllister St"],
  ["Lower Haight Studio", "550 Haight St"],
  ["Bernal Heights Bakery", "410 Cortland Ave"],
  ["Nob Hill Concierge", "950 Mason St"],
  ["Twin Peaks Telecom", "501 Twin Peaks Blvd"],
  ["Fillmore Music Supply", "1805 Fillmore St"],
  ["Duboce Vet Clinic", "150 Noe St"],
  ["Rincon Hill Fulfillment", "301 Main St"],
  ["South Park Ventures", "64 South Park St"],
];

const AUSTIN_CUSTOMERS = [
  ["Domain Semiconductor", "11410 Century Oaks Ter"],
  ["East 6th Cold Brew", "1401 E 6th St"],
  ["South Congress Atelier", "1502 S Congress Ave"],
  ["Dell Seton MedCourier", "1500 Red River St"],
  ["Zilker Outdoor Gear", "2100 Barton Springs Rd"],
  ["Mueller BioHub", "1900 Aldrich St"],
  ["Clarksville Apothecary", "1206 W Lynn St"],
  ["Rainey St Hospitality", "78 Rainey St"],
  ["Hyde Park Roasters", "4208 Duval St"],
  ["South Lamar Film Lab", "2200 S Lamar Blvd"],
  ["UT Research Park", "2400 Speedway"],
  ["Bouldin Creek Market", "1900 S 1st St"],
  ["Tarrytown Diagnostics", "2425 Exposition Blvd"],
  ["North Loop Electronics", "5300 Airport Blvd"],
  ["St. Elmo Roastery", "440 E St Elmo Rd"],
  ["Westlake Dental Lab", "3300 Bee Cave Rd"],
  ["Riverside Fulfillment", "1600 E Riverside Dr"],
  ["Cherrywood Bakery", "1400 E 38th St"],
  ["Crestview Pharmacy", "7108 Woodrow Ave"],
  ["Warehouse District Print", "310 W 4th St"],
  ["East Cesar Chavez Foods", "2500 E Cesar Chavez St"],
  ["Travis Heights Studio", "1800 Travis Heights Blvd"],
];

function generateCityStops(
  seed: number,
  customers: string[][],
  clusters: { lat: number; lng: number; spreadLat: number; spreadLng: number }[],
  count: number,
  prefix: string
): DeliveryStop[] {
  const rng = seededRandom(seed);
  const stops: DeliveryStop[] = [];

  for (let i = 0; i < count; i++) {
    const cluster = clusters[i % clusters.length];
    const angle = rng() * Math.PI * 2;
    const radius = 0.25 + rng() * 0.85;
    const lat = Number((cluster.lat + Math.sin(angle) * cluster.spreadLat * radius).toFixed(5));
    const lng = Number((cluster.lng + Math.cos(angle) * cluster.spreadLng * radius).toFixed(5));

    const cust = customers[i % customers.length];
    const roll = rng();
    const priority: StopPriority =
      roll < 0.22 ? "P1_EXPRESS" : roll < 0.58 ? "P2_PRIORITY" : "P3_STANDARD";

    // Shift runs 08:00 (480) to 16:30 (990)
    const baseWindow =
      priority === "P1_EXPRESS"
        ? 510 + Math.floor(rng() * 140) // tight morning express windows 8:30-10:50
        : priority === "P2_PRIORITY"
        ? 540 + Math.floor(rng() * 240)
        : 510 + Math.floor(rng() * 320);

    const windowWidth =
      priority === "P1_EXPRESS" ? 65 : priority === "P2_PRIORITY" ? 110 : 180;

    const requiresColdChain = priority === "P1_EXPRESS" ? rng() < 0.45 : rng() < 0.12;
    const demandKg = Math.round(12 + rng() * 58);

    stops.push({
      id: `${prefix}-stop-${i + 1}`,
      code: `ORD-${(101 + i).toString()}`,
      customerName: i < customers.length ? cust[0] : `${cust[0]} #${Math.floor(i / customers.length) + 1}`,
      address: cust[1],
      lat,
      lng,
      demandKg,
      windowStartMin: baseWindow,
      windowEndMin: Math.min(1000, baseWindow + windowWidth),
      serviceMin: priority === "P1_EXPRESS" ? 6 : 8,
      priority,
      requiresColdChain,
      status: "pending",
      trackingToken: `fb-${prefix}-${(1000 + i * 37).toString(36)}`,
      notes: requiresColdChain
        ? "Cold-chain insulated parcel (2°C–8°C)"
        : priority === "P1_EXPRESS"
        ? "Guaranteed 2-Hour Express SLA"
        : "Standard same-day doorstep handoff",
    });
  }

  return stops;
}

const NYC_DEPOT = {
  id: "nyc-depot",
  name: "Manhattan West EV Hub",
  address: "550 W 29th St, Hudson Yards, NY",
  lat: 40.7518,
  lng: -74.0018,
};

const NYC_VEHICLES: Vehicle[] = [
  {
    id: "nyc-ev-1",
    code: "EV-01",
    name: "Rivian EDV-700 Alpha",
    driverName: "Maya Chen",
    type: "ev_van",
    color: "#06B6D4",
    capacityKg: 480,
    batteryCapacityKwh: 85,
    currentBatteryPct: 72,
    kwhPerKm: 1.45,
    costPerKmUsd: 0.24,
    co2KgPerKm: 0.04,
    speedKmh: 26,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: false,
    status: "active",
    currentPos: { lat: NYC_DEPOT.lat, lng: NYC_DEPOT.lng },
  },
  {
    id: "nyc-ev-2",
    code: "EV-02",
    name: "BrightDrop Zevo Cold-1",
    driverName: "Marcus Vance",
    type: "refrigerated_ev",
    color: "#10B981",
    capacityKg: 420,
    batteryCapacityKwh: 75,
    currentBatteryPct: 68,
    kwhPerKm: 1.65,
    costPerKmUsd: 0.28,
    co2KgPerKm: 0.05,
    speedKmh: 25,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: true,
    status: "active",
    currentPos: { lat: NYC_DEPOT.lat, lng: NYC_DEPOT.lng },
  },
  {
    id: "nyc-ev-3",
    code: "EV-03",
    name: "Ford E-Transit Express",
    driverName: "Elena Rostova",
    type: "ev_van",
    color: "#A855F7",
    capacityKg: 450,
    batteryCapacityKwh: 68,
    currentBatteryPct: 64,
    kwhPerKm: 1.4,
    costPerKmUsd: 0.23,
    co2KgPerKm: 0.04,
    speedKmh: 27,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: false,
    status: "active",
    currentPos: { lat: NYC_DEPOT.lat, lng: NYC_DEPOT.lng },
  },
  {
    id: "nyc-ev-4",
    code: "EV-04",
    name: "Mercedes eSprinter Cold-2",
    driverName: "Devon Brooks",
    type: "refrigerated_ev",
    color: "#F59E0B",
    capacityKg: 440,
    batteryCapacityKwh: 80,
    currentBatteryPct: 76,
    kwhPerKm: 1.55,
    costPerKmUsd: 0.27,
    co2KgPerKm: 0.05,
    speedKmh: 25,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: true,
    status: "active",
    currentPos: { lat: NYC_DEPOT.lat, lng: NYC_DEPOT.lng },
  },
  {
    id: "nyc-hyb-5",
    code: "HYB-05",
    name: "Sprinter Hybrid Heavy",
    driverName: "Carlos Mendez",
    type: "hybrid_van",
    color: "#EC4899",
    capacityKg: 620,
    batteryCapacityKwh: 120,
    currentBatteryPct: 92,
    kwhPerKm: 0.9,
    costPerKmUsd: 0.56,
    co2KgPerKm: 0.24,
    speedKmh: 26,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: false,
    status: "active",
    currentPos: { lat: NYC_DEPOT.lat, lng: NYC_DEPOT.lng },
  },
];

const NYC_CHARGERS: ChargingStation[] = [
  {
    id: "chg-nyc-1",
    name: "Midtown East DCFC 150kW",
    lat: 40.7549,
    lng: -73.9722,
    powerKw: 150,
    stalls: 8,
    costPerKwhUsd: 0.34,
  },
  {
    id: "chg-nyc-2",
    name: "Lower Manhattan SuperHub 250kW",
    lat: 40.7145,
    lng: -74.0062,
    powerKw: 250,
    stalls: 12,
    costPerKwhUsd: 0.38,
  },
  {
    id: "chg-nyc-3",
    name: "Brooklyn Navy Yard Fleet Charge",
    lat: 40.7018,
    lng: -73.9718,
    powerKw: 180,
    stalls: 10,
    costPerKwhUsd: 0.29,
  },
  {
    id: "chg-nyc-4",
    name: "Upper East 79th St Fast Charge",
    lat: 40.7745,
    lng: -73.9562,
    powerKw: 150,
    stalls: 6,
    costPerKwhUsd: 0.36,
  },
];

const SF_DEPOT = {
  id: "sf-depot",
  name: "Mission Bay Autonomous Depot",
  address: "600 16th St, San Francisco, CA",
  lat: 37.7662,
  lng: -122.3912,
};

const SF_VEHICLES: Vehicle[] = [
  {
    id: "sf-ev-1",
    code: "EV-01",
    name: "Rivian EDV-500 Bay",
    driverName: "Priya Nair",
    type: "ev_van",
    color: "#06B6D4",
    capacityKg: 460,
    batteryCapacityKwh: 75,
    currentBatteryPct: 68,
    kwhPerKm: 1.5,
    costPerKmUsd: 0.26,
    co2KgPerKm: 0.03,
    speedKmh: 28,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: false,
    status: "active",
    currentPos: { lat: SF_DEPOT.lat, lng: SF_DEPOT.lng },
  },
  {
    id: "sf-ev-2",
    code: "EV-02",
    name: "Zevo Cold-Chain SF",
    driverName: "Jordan Lee",
    type: "refrigerated_ev",
    color: "#10B981",
    capacityKg: 400,
    batteryCapacityKwh: 70,
    currentBatteryPct: 64,
    kwhPerKm: 1.7,
    costPerKmUsd: 0.29,
    co2KgPerKm: 0.04,
    speedKmh: 27,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: true,
    status: "active",
    currentPos: { lat: SF_DEPOT.lat, lng: SF_DEPOT.lng },
  },
  {
    id: "sf-ev-3",
    code: "EV-03",
    name: "E-Transit Hill Climber",
    driverName: "Samir Patel",
    type: "ev_cargo",
    color: "#A855F7",
    capacityKg: 500,
    batteryCapacityKwh: 82,
    currentBatteryPct: 75,
    kwhPerKm: 1.6,
    costPerKmUsd: 0.27,
    co2KgPerKm: 0.03,
    speedKmh: 28,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: false,
    status: "active",
    currentPos: { lat: SF_DEPOT.lat, lng: SF_DEPOT.lng },
  },
  {
    id: "sf-ev-4",
    code: "EV-04",
    name: "eSprinter Cold Express",
    driverName: "Aisha Grant",
    type: "refrigerated_ev",
    color: "#F59E0B",
    capacityKg: 420,
    batteryCapacityKwh: 78,
    currentBatteryPct: 70,
    kwhPerKm: 1.65,
    costPerKmUsd: 0.28,
    co2KgPerKm: 0.04,
    speedKmh: 27,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: true,
    status: "active",
    currentPos: { lat: SF_DEPOT.lat, lng: SF_DEPOT.lng },
  },
];

const AUSTIN_DEPOT = {
  id: "atx-depot",
  name: "East Austin EV Mega-Hub",
  address: "2900 E 5th St, Austin, TX",
  lat: 30.2586,
  lng: -97.7095,
};

const AUSTIN_VEHICLES: Vehicle[] = [
  {
    id: "atx-ev-1",
    code: "EV-01",
    name: "CyberCargo EV-1",
    driverName: "Liam O'Connor",
    type: "ev_van",
    color: "#06B6D4",
    capacityKg: 520,
    batteryCapacityKwh: 90,
    currentBatteryPct: 74,
    kwhPerKm: 1.35,
    costPerKmUsd: 0.21,
    co2KgPerKm: 0.04,
    speedKmh: 36,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: false,
    status: "active",
    currentPos: { lat: AUSTIN_DEPOT.lat, lng: AUSTIN_DEPOT.lng },
  },
  {
    id: "atx-ev-2",
    code: "EV-02",
    name: "ColdChain MedVan",
    driverName: "Sofia Alvarez",
    type: "refrigerated_ev",
    color: "#10B981",
    capacityKg: 430,
    batteryCapacityKwh: 78,
    currentBatteryPct: 65,
    kwhPerKm: 1.55,
    costPerKmUsd: 0.24,
    co2KgPerKm: 0.05,
    speedKmh: 34,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: true,
    status: "active",
    currentPos: { lat: AUSTIN_DEPOT.lat, lng: AUSTIN_DEPOT.lng },
  },
  {
    id: "atx-ev-3",
    code: "EV-03",
    name: "Rivian Express North",
    driverName: "Noah Kim",
    type: "ev_van",
    color: "#A855F7",
    capacityKg: 480,
    batteryCapacityKwh: 80,
    currentBatteryPct: 68,
    kwhPerKm: 1.4,
    costPerKmUsd: 0.22,
    co2KgPerKm: 0.04,
    speedKmh: 36,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: false,
    status: "active",
    currentPos: { lat: AUSTIN_DEPOT.lat, lng: AUSTIN_DEPOT.lng },
  },
  {
    id: "atx-hyb-4",
    code: "HYB-04",
    name: "Sprinter Heavy South",
    driverName: "Chloe Davis",
    type: "hybrid_van",
    color: "#F59E0B",
    capacityKg: 600,
    batteryCapacityKwh: 120,
    currentBatteryPct: 90,
    kwhPerKm: 0.85,
    costPerKmUsd: 0.52,
    co2KgPerKm: 0.22,
    speedKmh: 35,
    shiftStartMin: 480,
    shiftEndMin: 1020,
    coldChain: true,
    status: "active",
    currentPos: { lat: AUSTIN_DEPOT.lat, lng: AUSTIN_DEPOT.lng },
  },
];

export const FLEET_SCENARIOS: FleetScenario[] = [
  {
    id: "nyc-ev-metro",
    name: "NYC Metro Same-Day EV",
    city: "New York City",
    badge: "28 Stops · 4 Vans",
    subtitle: "Manhattan & Brooklyn EV courier fleet with cold-chain clinics and fast-charging hubs",
    center: { lat: 40.738, lng: -73.988 },
    zoom: 12.7,
    pitch: 42,
    bearing: -16,
    depot: NYC_DEPOT,
    vehicles: NYC_VEHICLES.slice(0, 4),
    chargingStations: NYC_CHARGERS.slice(0, 3),
    stops: generateCityStops(
      202612,
      NYC_CUSTOMERS,
      [
        { lat: 40.754, lng: -73.982, spreadLat: 0.014, spreadLng: 0.014 },
        { lat: 40.722, lng: -73.998, spreadLat: 0.014, spreadLng: 0.014 },
        { lat: 40.773, lng: -73.964, spreadLat: 0.012, spreadLng: 0.013 },
        { lat: 40.714, lng: -73.958, spreadLat: 0.014, spreadLng: 0.013 },
      ],
      28,
      "nyc"
    ),
    presetHazard: {
      id: "hz-nyc-midtown",
      name: "Midtown East Flash Flood & Gridlock",
      type: "flood",
      polygon: createCirclePolygon({ lat: 40.744, lng: -73.981 }, 0.95, 14),
      severity: "blocked",
      penaltyKm: 9.5,
    },
  },
  {
    id: "sf-bay-express",
    name: "San Francisco EV Express",
    city: "San Francisco",
    badge: "26 Stops · 4 EVs",
    subtitle: "Steep urban corridors, biotech cold-chain windows & EV battery reserves",
    center: { lat: 37.775, lng: -122.419 },
    zoom: 12.8,
    pitch: 42,
    bearing: 12,
    depot: SF_DEPOT,
    vehicles: SF_VEHICLES,
    chargingStations: [
      { id: "chg-sf-1", name: "SoMa 250kW Fleet Hub", lat: 37.7786, lng: -122.4058, powerKw: 250, stalls: 10, costPerKwhUsd: 0.36 },
      { id: "chg-sf-2", name: "Marina SuperCharge 150kW", lat: 37.7995, lng: -122.4352, powerKw: 150, stalls: 6, costPerKwhUsd: 0.39 },
      { id: "chg-sf-3", name: "Mission 24th DCFC", lat: 37.7525, lng: -122.4184, powerKw: 180, stalls: 8, costPerKwhUsd: 0.33 },
    ],
    stops: generateCityStops(
      202699,
      SF_CUSTOMERS,
      [
        { lat: 37.788, lng: -122.406, spreadLat: 0.013, spreadLng: 0.015 },
        { lat: 37.762, lng: -122.426, spreadLat: 0.014, spreadLng: 0.016 },
        { lat: 37.792, lng: -122.438, spreadLat: 0.012, spreadLng: 0.014 },
      ],
      26,
      "sf"
    ),
    presetHazard: {
      id: "hz-sf-market",
      name: "Market St Emergency Closure",
      type: "traffic_closure",
      polygon: createCirclePolygon({ lat: 37.777, lng: -122.415 }, 0.85, 14),
      severity: "blocked",
      penaltyKm: 8.5,
    },
  },
  {
    id: "austin-cold-chain",
    name: "Austin Cold-Chain & Courier",
    city: "Austin",
    badge: "26 Stops · 4 Vans",
    subtitle: "Wide metro radius testing EV range limits, fast charging & express SLAs",
    center: { lat: 30.285, lng: -97.742 },
    zoom: 12.2,
    pitch: 42,
    bearing: -10,
    depot: AUSTIN_DEPOT,
    vehicles: AUSTIN_VEHICLES,
    chargingStations: [
      { id: "chg-atx-1", name: "Downtown Congress DCFC 250kW", lat: 30.2682, lng: -97.7429, powerKw: 250, stalls: 12, costPerKwhUsd: 0.28 },
      { id: "chg-atx-2", name: "North Loop Tesla/CCS Hub", lat: 30.3195, lng: -97.7215, powerKw: 200, stalls: 10, costPerKwhUsd: 0.26 },
      { id: "chg-atx-3", name: "South Lamar FastCharge", lat: 30.2421, lng: -97.7685, powerKw: 150, stalls: 8, costPerKwhUsd: 0.29 },
    ],
    stops: generateCityStops(
      202655,
      AUSTIN_CUSTOMERS,
      [
        { lat: 30.268, lng: -97.744, spreadLat: 0.022, spreadLng: 0.024 },
        { lat: 30.322, lng: -97.734, spreadLat: 0.024, spreadLng: 0.024 },
        { lat: 30.236, lng: -97.756, spreadLat: 0.02, spreadLng: 0.025 },
      ],
      26,
      "atx"
    ),
    presetHazard: {
      id: "hz-atx-i35",
      name: "I-35 Downtown Bridge Closure",
      type: "traffic_closure",
      polygon: createCirclePolygon({ lat: 30.271, lng: -97.735 }, 1.15, 14),
      severity: "blocked",
      penaltyKm: 11.0,
    },
  },
];

export function getScenarioById(id: string): FleetScenario {
  return FLEET_SCENARIOS.find((s) => s.id === id) ?? FLEET_SCENARIOS[0];
}
