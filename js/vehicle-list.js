// The vehicles people can pick, and their button pictures. Kept apart from vehicles.js,
// so the page can show them without waiting for the 3D library.
export const VEHICLES = [
  { id: 'car', label: 'Car' },
  { id: 'bike', label: 'Motorbike' },
  { id: 'auto', label: 'Auto' },
  { id: 'bus', label: 'Bus' },
  { id: 'train', label: 'Train' },
  { id: 'plane', label: 'Plane' },
  { id: 'boat', label: 'Boat' },
  { id: 'bicycle', label: 'Bicycle' },
  { id: 'walk', label: 'Walk' },
];

export const PICTURES = {
  car: new URL('../data/vehicles/car.webp', import.meta.url).href,
  bike: new URL('../data/vehicles/bike.webp', import.meta.url).href,
  auto: new URL('../data/vehicles/auto.webp', import.meta.url).href,
  bus: new URL('../data/vehicles/bus.webp', import.meta.url).href,
  train: new URL('../data/vehicles/train.webp', import.meta.url).href,
  plane: new URL('../data/vehicles/plane.webp', import.meta.url).href,
  boat: new URL('../data/vehicles/boat.webp', import.meta.url).href,
  bicycle: new URL('../data/vehicles/bicycle.webp', import.meta.url).href,
  walk: new URL('../data/vehicles/walk.webp', import.meta.url).href,
};
