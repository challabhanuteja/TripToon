// The trip object shared with the video page, and small functions to edit it.
// Every function returns a new trip and never changes the one passed in.
//
// { title, stops: [{ id, name, lat, lng, arrive?, depart? }], legs: [{ from, to, vehicle }] }
// legs[i] always joins stops[i] to stops[i + 1].

import { distanceKm } from './places.js';

export const VEHICLES = ['car', 'bike', 'bicycle', 'auto', 'bus', 'train', 'plane', 'boat', 'walk'];

/** A sensible vehicle when nothing else is known. */
export function guessVehicle(a, b, hours) {
  const km = distanceKm(a, b);
  if (km > 1500 || (km > 200 && hours > 0 && km / hours > 200)) return 'plane';
  if (km < 1) return 'walk';
  return 'car';
}

let count = 0;
export const newId = () => `s${Date.now().toString(36)}${(count++).toString(36)}`;

// Rebuilds the legs after the stops changed. A leg between the same two stops keeps its vehicle.
// A new leg gets a guess.
function relink(trip, stops) {
  const legs = [];
  for (let i = 0; i + 1 < stops.length; i++) {
    const [a, b] = [stops[i], stops[i + 1]];
    const same = trip.legs.find((l) => l.from === a.id && l.to === b.id);
    legs.push({ from: a.id, to: b.id, vehicle: same ? same.vehicle : guessVehicle(a, b) });
  }
  return { ...trip, stops, legs };
}

export const emptyTrip = (title = 'My trip') => ({ title, stops: [], legs: [] });

/** Adds a stop at the end, or before position `at`. An id is made if there is none. */
export function addStop(trip, { id = newId(), name, lat, lng, ...times }, at = trip.stops.length) {
  const stop = { id, name, lat, lng };
  if (times.arrive) stop.arrive = times.arrive;
  if (times.depart) stop.depart = times.depart;
  return relink(trip, [...trip.stops.slice(0, at), stop, ...trip.stops.slice(at)]);
}

export const removeStop = (trip, id) => relink(trip, trip.stops.filter((s) => s.id !== id));

/** Moves a stop to a new position, counted from 0. */
export function moveStop(trip, id, to) {
  const stop = trip.stops.find((s) => s.id === id);
  if (!stop) return trip;
  const rest = trip.stops.filter((s) => s.id !== id);
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, stop);
  return relink(trip, rest);
}

/** Changes a stop's name, position or times. */
export const updateStop = (trip, id, changes) => ({
  ...trip,
  stops: trip.stops.map((s) => (s.id === id ? { ...s, ...changes, id } : s)),
});

/**
 * Makes one place part of another, like Kukatpally into Hyderabad. Every visit to it becomes a
 * visit to the other place, and visits that then follow each other become one stop.
 */
export function mergeStop(trip, id, intoId) {
  const from = trip.stops.find((s) => s.id === id);
  const into = trip.stops.find((s) => s.id === intoId);
  if (!from || !into || from === into) return trip;
  const { name, lat, lng } = into;
  const isFrom = (s) => s === from || (s.name === from.name && distanceKm(s, from) < 3);
  const isInto = (s) => s === into || (s.name === name && distanceKm(s, into) < 3);
  const stops = [];
  const legs = [];
  let joined = false;
  trip.stops.forEach((s, i) => {
    const here = isFrom(s) || isInto(s);
    const last = stops.at(-1);
    if (here && joined) {
      delete last.depart;
      if (s.depart) last.depart = s.depart;
      return;
    }
    if (last) legs.push({ from: last.id, to: s.id, vehicle: trip.legs[i - 1].vehicle });
    stops.push(isFrom(s) ? { ...s, name, lat, lng } : { ...s });
    joined = here;
  });
  return { ...trip, stops, legs };
}

/** Sets how you travelled on leg `index` (legs[index] leaves stops[index]). */
export function setVehicle(trip, index, vehicle) {
  if (!VEHICLES.includes(vehicle)) throw new Error(`Unknown vehicle: ${vehicle}`);
  return { ...trip, legs: trip.legs.map((l, i) => (i === index ? { ...l, vehicle } : l)) };
}

/**
 * Puts several trips into one, in the order given. When a trip starts where the one before it
 * ended (usually home), those two stops become one. Otherwise a leg is added between them.
 */
export function joinTrips(trips, title = 'My trips') {
  const stops = [];
  const legs = [];
  for (const t of trips) {
    t.stops.forEach((s, i) => {
      const last = stops.at(-1);
      // The same town can have two spots, such as home and an airport hotel.
      if (i === 0 && last && distanceKm(last, s) < (last.name === s.name ? 40 : 3)) {
        delete last.depart;
        if (s.depart) last.depart = s.depart;
        return;
      }
      const stop = { ...s, id: `t${stops.length + 1}` };
      if (last) legs.push({ from: last.id, to: stop.id, vehicle: i ? t.legs[i - 1].vehicle : between(last, stop) });
      stops.push(stop);
    });
  }
  return { title, stops, legs };
}

// Nobody recorded how someone got from one trip to the next. Far apart means a plane.
const between = (a, b) => (distanceKm(a, b) > 500 ? 'plane' : guessVehicle(a, b));
