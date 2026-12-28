// Writes the made-up files in samples/. Nobody's real travels are in here.
// Usage: node tools/make-samples.mjs
import { writeFileSync } from 'node:fs';

const out = new URL('../samples/', import.meta.url);
const H = 3600000;
const DAY = 24 * H;
const IST = 5.5 * H;
const at = (s) => Date.parse(`${s}:00+05:30`);
const local = (t) => new Date(t + IST).toISOString().replace('Z', '+05:30');
const utc = (t) => new Date(t).toISOString().replace('.000Z', 'Z');
const km = (a, b) => 111 * Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos((a[0] * Math.PI) / 180));

// A plan is a list of stays: [place, arrive, leave, how you travelled to get here]
const P = {
  blrHome: [12.9352, 77.6245, 'Home', 'HOME'], blrWork: [12.9857, 77.7364, 'Office', 'WORK'], blrCafe: [12.9719, 77.6412, 'Corner Coffee'],
  blrAir: [13.1989, 77.7068, 'Kempegowda International Airport'], goaAir: [15.3803, 73.8314, 'Goa Dabolim Airport'],
  baga: [15.5553, 73.7517, 'Baga Beach'], hotel: [15.5439, 73.7626, 'Sunny Stay'], fort: [15.4926, 73.7737, 'Fort Aguada'],
  panaji: [15.4989, 73.8278, 'Panaji Market'], dudh: [15.3144, 74.3143, 'Dudhsagar Falls'], palolem: [15.01, 74.0232, 'Palolem Beach'],
  delHome: [28.5672, 77.2433, 'Home', 'HOME'], delStn: [28.6429, 77.2191, 'New Delhi Station'], agraStn: [27.158, 77.99, 'Agra Cantt'],
  taj: [27.1751, 78.0421, 'Taj Mahal'], agraFort: [27.1795, 78.0211, 'Agra Fort'], agraHotel: [27.1622, 78.0407, 'Hotel'],
  fatehpur: [27.0945, 77.6679, 'Fatehpur Sikri'], jaipur: [26.9239, 75.8267, 'Hawa Mahal'], amber: [26.9855, 75.8513, 'Amber Fort'], jaiHotel: [26.9124, 75.7873, 'Hotel'],
  cochin: [9.9658, 76.2421, 'Fort Kochi Beach'], munnar: [10.0889, 77.0595, 'Munnar Tea Gardens'], thekkady: [9.6031, 77.1615, 'Periyar Lake'],
  alleppey: [9.4981, 76.3388, 'Alappuzha Houseboats'], kumarakom: [9.6175, 76.4301, 'Kumarakom Bird Sanctuary'], tea: [9.98, 76.58, 'Roadside Tea'],
};

function week(home, work, extra, first, days, how = 'MOTORCYCLING') {
  const plan = [];
  for (let d = 0; d < days; d++) {
    const t = at(first) + d * DAY;
    const weekend = [0, 6].includes(new Date(t + IST).getUTCDay());
    const spot = weekend ? extra : work;
    plan.push([spot, t + 9 * H, t + (weekend ? 11 : 18) * H, how], [home, t + (weekend ? 11.5 : 18.75) * H, t + 32.3 * H, how]);
  }
  return plan;
}
const stay = (p, a, b, how) => [p, at(a), at(b), how];

const goa = [
  ...week(P.blrHome, P.blrWork, P.blrCafe, '2026-10-19T00:00', 25),
  stay(P.blrAir, '2026-11-13T09:40', '2026-11-13T11:30', 'IN_PASSENGER_VEHICLE'),
  stay(P.goaAir, '2026-11-13T12:45', '2026-11-13T13:20', 'FLYING'),
  stay(P.hotel, '2026-11-13T14:40', '2026-11-13T17:00', 'IN_PASSENGER_VEHICLE'),
  stay(P.baga, '2026-11-13T17:15', '2026-11-13T20:30', 'WALKING'),
  stay(P.hotel, '2026-11-13T20:45', '2026-11-14T09:30', 'WALKING'),
  stay(P.fort, '2026-11-14T10:00', '2026-11-14T12:10', 'MOTORCYCLING'),
  stay(P.panaji, '2026-11-14T13:00', '2026-11-14T18:00', 'MOTORCYCLING'),
  stay(P.hotel, '2026-11-14T18:50', '2026-11-15T07:00', 'MOTORCYCLING'),
  stay(P.dudh, '2026-11-15T09:30', '2026-11-15T13:30', 'IN_BUS'),
  stay(P.palolem, '2026-11-15T16:00', '2026-11-17T06:00', 'IN_BUS'),
  stay(P.blrHome, '2026-11-17T18:30', '2026-11-18T08:15', 'IN_TRAIN'),
  ...week(P.blrHome, P.blrWork, P.blrCafe, '2026-11-18T00:00', 14),
];
// Three trips from the same home, a few weeks apart.
const yearly = [
  ...week(P.blrHome, P.blrWork, P.blrCafe, '2026-08-01T00:00', 20),
  stay(P.jaiHotel, '2026-08-21T13:00', '2026-08-22T09:00', 'FLYING'),
  stay(P.amber, '2026-08-22T09:30', '2026-08-22T13:00', 'IN_TAXI'),
  stay(P.agraHotel, '2026-08-22T18:00', '2026-08-23T08:00', 'IN_BUS'),
  stay(P.taj, '2026-08-23T08:20', '2026-08-23T12:00', 'WALKING'),
  stay(P.blrHome, '2026-08-23T20:00', '2026-08-24T08:00', 'FLYING'),
  ...week(P.blrHome, P.blrWork, P.blrCafe, '2026-08-24T00:00', 26),
  stay(P.munnar, '2026-09-19T17:00', '2026-09-21T09:00', 'IN_PASSENGER_VEHICLE'),
  stay(P.alleppey, '2026-09-21T14:00', '2026-09-22T10:00', 'IN_PASSENGER_VEHICLE'),
  stay(P.cochin, '2026-09-22T12:00', '2026-09-22T19:00', 'IN_FERRY'),
  stay(P.blrHome, '2026-09-23T07:00', '2026-09-24T08:00', 'IN_TRAIN'),
  ...week(P.blrHome, P.blrWork, P.blrCafe, '2026-09-24T00:00', 24),
  ...goa,
];
const rajasthan = [
  stay(P.delHome, '2026-12-03T19:00', '2026-12-04T05:10'),
  stay(P.delStn, '2026-12-04T05:35', '2026-12-04T06:00', 'IN_PASSENGER_VEHICLE'),
  stay(P.agraStn, '2026-12-04T07:50', '2026-12-04T08:05', 'IN_TRAIN'),
  stay(P.taj, '2026-12-04T08:30', '2026-12-04T12:00', 'IN_TAXI'),
  stay(P.agraFort, '2026-12-04T13:00', '2026-12-04T15:30', 'WALKING'),
  stay(P.agraHotel, '2026-12-04T16:00', '2026-12-05T08:00', 'IN_TAXI'),
  stay(P.fatehpur, '2026-12-05T09:00', '2026-12-05T11:30', 'IN_PASSENGER_VEHICLE'),
  stay(P.jaiHotel, '2026-12-05T15:30', '2026-12-06T08:30', 'IN_PASSENGER_VEHICLE'),
  stay(P.amber, '2026-12-06T09:00', '2026-12-06T12:00', 'IN_PASSENGER_VEHICLE'),
  stay(P.jaipur, '2026-12-06T12:40', '2026-12-06T15:00', 'IN_PASSENGER_VEHICLE'),
  stay(P.delHome, '2026-12-06T21:00', '2026-12-07T09:00', 'IN_BUS'),
];
const kerala = [
  stay(P.cochin, '2023-05-06T10:00', '2023-05-07T08:00'),
  stay(P.tea, '2023-05-07T09:20', '2023-05-07T09:35', 'IN_PASSENGER_VEHICLE'),
  stay(P.munnar, '2023-05-07T12:30', '2023-05-09T09:00', 'IN_PASSENGER_VEHICLE'),
  stay(P.thekkady, '2023-05-09T12:30', '2023-05-10T10:00', 'IN_PASSENGER_VEHICLE'),
  stay(P.kumarakom, '2023-05-10T14:00', '2023-05-11T10:30', 'IN_BUS'),
  stay(P.alleppey, '2023-05-11T13:00', '2023-05-12T09:00', 'IN_FERRY'),
  stay(P.cochin, '2023-05-12T10:40', '2023-05-13T09:00', 'IN_TRAIN'),
];

const visits = (plan, visit, move) =>
  plan.flatMap((s, i) => {
    const prev = plan[i - 1];
    const v = visit(s);
    return prev && s[3] ? [move(prev, s, Math.round(km(prev[0], s[0]) * 1250)), v] : [v];
  });

const deg = (p) => ({ latLng: `${p[0].toFixed(7)}°, ${p[1].toFixed(7)}°` });
const android = {
  semanticSegments: visits(
    yearly,
    ([p, a, b]) => ({
      startTime: local(a), endTime: local(b), startTimeTimezoneUtcOffsetMinutes: 330, endTimeTimezoneUtcOffsetMinutes: 330,
      visit: { hierarchyLevel: 0, probability: 0.9, topCandidate: { placeId: 'made-up', semanticType: p[3] || 'UNKNOWN', probability: 0.8, placeLocation: deg(p) } },
    }),
    (a, b, meters) => ({
      startTime: local(a[2]), endTime: local(b[1]),
      activity: { start: deg(a[0]), end: deg(b[0]), distanceMeters: meters, probability: 0.9, topCandidate: { type: b[3], probability: 0.8 } },
    }),
  ),
  rawSignals: [],
  userLocationProfile: { frequentPlaces: [{ placeId: 'made-up', placeLocation: deg(P.blrHome).latLng, label: 'HOME' }] },
};

const geo = (p) => `geo:${p[0].toFixed(6)},${p[1].toFixed(6)}`;
const iphone = visits(
  rajasthan,
  ([p, a, b]) => ({
    startTime: local(a), endTime: local(b),
    visit: { hierarchyLevel: '0', probability: '0.90', topCandidate: { probability: '0.80', semanticType: p[3] ? 'Home' : 'Unknown', placeID: 'made-up', placeLocation: geo(p) } },
  }),
  (a, b, meters) => ({
    startTime: local(a[2]), endTime: local(b[1]),
    activity: { start: geo(a[0]), end: geo(b[0]), distanceMeters: String(meters), probability: '0.90', topCandidate: { type: b[3].toLowerCase().replace(/_/g, ' '), probability: '0.80' } },
  }),
);

const e7 = (p) => ({ latitudeE7: Math.round(p[0] * 1e7), longitudeE7: Math.round(p[1] * 1e7) });
const takeout = {
  timelineObjects: visits(
    kerala,
    ([p, a, b]) => ({ placeVisit: { location: { ...e7(p), placeId: 'made-up', name: p[2], address: `${p[2]}\nKerala\nIndia` }, duration: { startTimestamp: utc(a), endTimestamp: utc(b) }, placeConfidence: 'HIGH_CONFIDENCE' } }),
    (a, b, meters) => ({ activitySegment: { startLocation: e7(a[0]), endLocation: e7(b[0]), duration: { startTimestamp: utc(a[2]), endTimestamp: utc(b[1]) }, distance: meters, activityType: b[3], confidence: 'HIGH' } }),
  ),
};

// Raw points only: one every 5 minutes while still, and every 10 minutes on the move.
const locations = [];
kerala.forEach(([p, a, b], i) => {
  for (let t = a; t <= b; t += 5 * 60000) locations.push({ ...e7([p[0] + Math.sin(t) * 2e-4, p[1] + Math.cos(t) * 2e-4]), accuracy: 20, timestamp: utc(t) });
  const next = kerala[i + 1];
  if (next) for (let t = b + 6e5; t < next[1]; t += 6e5) {
    const f = (t - b) / (next[1] - b);
    locations.push({ ...e7([p[0] + (next[0][0] - p[0]) * f, p[1] + (next[0][1] - p[1]) * f]), accuracy: 30, timestamp: utc(t) });
  }
});

const save = (name, data) => writeFileSync(new URL(name, out), typeof data === 'string' ? data : JSON.stringify(data, null, 1));
save('android-three-trips.json', android);
save('iphone-rajasthan.json', iphone);
save('takeout-kerala.json', takeout);
save('takeout-raw-points.json', JSON.stringify({ locations }));
save('broken.json', JSON.stringify(iphone).slice(0, 3000));
save('not-a-timeline.json', { type: 'FeatureCollection', features: [] });
