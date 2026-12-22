/**
 * data.js — Modular Network Graph & Scenario Definitions
 *
 * HACKATHON TIP:
 * If the organizers give a mid-way twist (new domain, new landmarks, new rules),
 * you mostly only need to edit this single file!
 */

window.FOG_DATA = {
  nodes: [
    { id: "HUB", label: "Central Hub", short: "Hub", x: 92, y: 268, type: "origin" },
    { id: "NGT", label: "North Gate", short: "North", x: 225, y: 112, type: "junction" },
    { id: "MKT", label: "Old Market", short: "Market", x: 245, y: 280, type: "junction" },
    { id: "IND", label: "South Depot", short: "Depot", x: 220, y: 446, type: "shelter" },

    { id: "TEC", label: "Tech Park", short: "Tech", x: 405, y: 88, type: "junction" },
    { id: "RBR", label: "River Bridge", short: "Bridge", x: 430, y: 238, type: "junction" },
    { id: "GRN", label: "Greenway Tunnel", short: "Tunnel", x: 438, y: 374, type: "junction" },
    { id: "BPR", label: "Coastal Bypass", short: "Bypass", x: 472, y: 486, type: "shelter" },

    { id: "HLT", label: "Hilltop Relay", short: "Hilltop", x: 615, y: 118, type: "junction" },
    { id: "SHL", label: "Safe Shelter", short: "Shelter", x: 625, y: 300, type: "shelter" },
    { id: "AIR", label: "Airport Road", short: "Airport", x: 650, y: 442, type: "junction" },

    { id: "HSP", label: "City Hospital", short: "Hospital", x: 806, y: 248, type: "destination" }
  ],

  /**
   * Each edge is bidirectional.
   * dist: kilometers
   * time: baseline minutes (clear weather)
   * baseRisk: 0–25 inherent risk
   * fogZone: true if prone to dense fog slowdown & visibility drop
   * bridgeBlock: true if closed by the "Bridge / Tunnel Block" twist
   * surgeZone: true if impacted by the "Surge Risk Zone" twist
   */
  edges: [
    { id: "e1",  from: "HUB", to: "NGT", dist: 4.2, time: 7,  baseRisk: 6,  fogZone: true },
    { id: "e2",  from: "HUB", to: "MKT", dist: 3.1, time: 6,  baseRisk: 8,  surgeZone: true },
    { id: "e3",  from: "HUB", to: "IND", dist: 4.8, time: 8,  baseRisk: 4 },

    { id: "e4",  from: "NGT", to: "TEC", dist: 3.9, time: 6,  baseRisk: 7,  fogZone: true },
    { id: "e5",  from: "NGT", to: "MKT", dist: 3.2, time: 6,  baseRisk: 9,  fogZone: true, surgeZone: true },

    { id: "e6",  from: "MKT", to: "RBR", dist: 3.5, time: 6,  baseRisk: 10, fogZone: true, surgeZone: true },
    { id: "e7",  from: "MKT", to: "GRN", dist: 4.0, time: 7,  baseRisk: 6,  surgeZone: true },
    { id: "e8",  from: "MKT", to: "IND", dist: 3.6, time: 6,  baseRisk: 5 },

    { id: "e9",  from: "TEC", to: "RBR", dist: 3.4, time: 6,  baseRisk: 9,  fogZone: true, bridgeBlock: true },
    { id: "e10", from: "TEC", to: "HLT", dist: 4.4, time: 7,  baseRisk: 8,  fogZone: true },

    { id: "e11", from: "RBR", to: "HLT", dist: 4.1, time: 7,  baseRisk: 10, fogZone: true, bridgeBlock: true },
    { id: "e12", from: "RBR", to: "SHL", dist: 3.8, time: 6,  baseRisk: 8,  bridgeBlock: true },

    { id: "e13", from: "GRN", to: "SHL", dist: 4.0, time: 7,  baseRisk: 7,  bridgeBlock: true },
    { id: "e14", from: "GRN", to: "IND", dist: 4.9, time: 8,  baseRisk: 5 },
    { id: "e15", from: "GRN", to: "AIR", dist: 4.7, time: 8,  baseRisk: 5 },

    { id: "e16", from: "IND", to: "BPR", dist: 5.1, time: 9,  baseRisk: 3 },
    { id: "e17", from: "BPR", to: "AIR", dist: 3.9, time: 7,  baseRisk: 3 },

    { id: "e18", from: "HLT", to: "SHL", dist: 4.0, time: 7,  baseRisk: 6,  fogZone: true },
    { id: "e19", from: "HLT", to: "HSP", dist: 4.6, time: 8,  baseRisk: 7,  fogZone: true },

    { id: "e20", from: "SHL", to: "HSP", dist: 3.9, time: 7,  baseRisk: 4 },
    { id: "e21", from: "AIR", to: "SHL", dist: 3.3, time: 6,  baseRisk: 4 },
    { id: "e22", from: "AIR", to: "HSP", dist: 5.2, time: 9,  baseRisk: 4 }
  ],

  // Visual fog clouds rendered when Dense Fog Bank is active
  fogClouds: [
    { cx: 295, cy: 112, rx: 145, ry: 72 },
    { cx: 480, cy: 120, rx: 165, ry: 78 },
    { cx: 430, cy: 232, rx: 120, ry: 68 },
    { cx: 635, cy: 145, rx: 125, ry: 68 }
  ],

  // Mode weighting for Dijkstra cost function
  modeWeights: {
    fastest:  { time: 1.45, dist: 0.25, risk: 0.08 },
    balanced: { time: 1.0,  dist: 0.45, risk: 0.28 },
    safest:   { time: 0.55, dist: 0.2,  risk: 0.95 }
  },

  defaultStart: "HUB",
  defaultEnd: "HSP"
};
