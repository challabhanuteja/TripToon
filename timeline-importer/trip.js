// The trip object shared with the video page, and small functions to edit it.
// Every function returns a new trip and never changes the one passed in.
//
// { title, stops: [{ id, name, lat, lng, arrive?, depart?, photos? }], legs: [{ from, to, vehicle }] }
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

const withVehicles = (trip, stops, vehicles) => ({
  ...trip,
  stops,
  legs: stops.slice(1).map((s, i) => ({ from: stops[i].id, to: s.id, vehicle: vehicles[i] })),
});

export const emptyTrip = (title = 'My trip') => ({ title, stops: [], legs: [] });

/**
 * Adds a stop at the end, or before position `at`. An id is made if there is none.
 * In the middle, both new legs keep the vehicle of the leg they replace. At either end it is a guess.
 */
export function addStop(trip, { id = newId(), name, lat, lng, ...times }, at = trip.stops.length) {
  const stop = { id, name, lat, lng };
  for (const key of ['town', 'country', 'chapter']) if (times[key]) stop[key] = times[key];
  if (times.arrive) stop.arrive = times.arrive;
  if (times.depart) stop.depart = times.depart;
  const vehicles = trip.legs.map((l) => l.vehicle);
  const [before, after] = [trip.stops[at - 1], trip.stops[at]];
  if (before && after) vehicles.splice(at, 0, vehicles[at - 1]);
  else if (before) vehicles.push(guessVehicle(before, stop));
  else if (after) vehicles.unshift(guessVehicle(stop, after));
  return withVehicles(trip, [...trip.stops.slice(0, at), stop, ...trip.stops.slice(at)], vehicles);
}

/** Takes out a stop. The new leg across the gap keeps the vehicle of the longer leg it replaces. */
export function removeStop(trip, id) {
  const at = trip.stops.findIndex((s) => s.id === id);
  if (at < 0) return trip;
  const stops = trip.stops.filter((s) => s.id !== id);
  const vehicles = trip.legs.map((l) => l.vehicle);
  const [before, stop, after] = [trip.stops[at - 1], trip.stops[at], trip.stops[at + 1]];
  const keepsFirst = before && after && distanceKm(before, stop) >= distanceKm(stop, after);
  vehicles.splice(keepsFirst || !before ? at : at - 1, 1);
  return withVehicles(trip, stops, vehicles);
}

/**
 * Moves a stop to a new position, counted from 0. Vehicles stay where they are in the list,
 * so moving the stop back gives the same trip again.
 */
export function moveStop(trip, id, to) {
  const stop = trip.stops.find((s) => s.id === id);
  if (!stop) return trip;
  const rest = trip.stops.filter((s) => s.id !== id);
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, stop);
  return withVehicles(trip, rest, trip.legs.map((l) => l.vehicle));
}

/** Changes a stop's name, position or times. */
export const updateStop = (trip, id, changes) => ({
  ...trip,
  stops: trip.stops.map((s) => {
    if (s.id !== id) return s;
    const stop = { ...s, ...changes, id };
    if (('lat' in changes || 'lng' in changes) && !changes.town) delete stop.town; // it is somewhere else now
    if ('lat' in changes && !changes.country) delete stop.country;
    return stop;
  }),
});

/**
 * Makes one place part of another, like Kukatpally into Hyderabad. Every visit to it becomes a
 * visit to the other place, and visits that then follow each other become one stop.
 */
export function mergeStop(trip, id, intoId) {
  const from = trip.stops.find((s) => s.id === id);
  const into = trip.stops.find((s) => s.id === intoId);
  if (!from || !into || from === into) return trip;
  const { name, lat, lng, town } = into;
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
      if (s.photos) last.photos = [...(last.photos || []), ...s.photos].slice(0, 3);
      return;
    }
    if (last) legs.push({ from: last.id, to: s.id, vehicle: trip.legs[i - 1].vehicle });
    const stop = { ...s };
    if (isFrom(s)) {
      Object.assign(stop, { name, lat, lng });
      delete stop.town;
      if (town) stop.town = town;
    }
    stops.push(stop);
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
        if (s.shots) last.shots = [...(last.shots || []), ...s.shots];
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
