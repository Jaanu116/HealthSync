import {
  Clinic,
  Coordinates,
  DistanceRadiusKm,
  Doctor,
  NearbyClinicResult,
  Specialization,
} from '../types/healthsync';

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function isValidCoordinates(value: unknown): value is Coordinates {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const coords = value as Partial<Coordinates>;
  return (
    typeof coords.latitude === 'number' &&
    typeof coords.longitude === 'number' &&
    Number.isFinite(coords.latitude) &&
    Number.isFinite(coords.longitude) &&
    coords.latitude >= -90 &&
    coords.latitude <= 90 &&
    coords.longitude >= -180 &&
    coords.longitude <= 180
  );
}

/**
 * Converts HealthSync Coordinates into Leaflet's required [latitude, longitude] tuple.
 */
export function toLeafletLatLng(coords: Coordinates): [number, number] {
  if (!isValidCoordinates(coords)) {
    throw new Error('Invalid coordinates provided for Leaflet map position.');
  }
  return [coords.latitude, coords.longitude];
}

/**
 * Calculates approximate straight-line (great-circle) distance in kilometres
 * between two coordinates using the Haversine formula.
 * Note: This is straight-line distance, not driving or transit distance.
 */
export function calculateHaversineDistanceKm(
  origin: Coordinates,
  destination: Coordinates
): number {
  if (!isValidCoordinates(origin) || !isValidCoordinates(destination)) {
    throw new Error('Invalid coordinates provided for distance calculation.');
  }

  const dLat = toRadians(destination.latitude - origin.latitude);
  const dLon = toRadians(destination.longitude - origin.longitude);
  const lat1 = toRadians(origin.latitude);
  const lat2 = toRadians(destination.latitude);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

export function formatDistanceKm(distanceKm: number): string {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    return '— km';
  }
  if (distanceKm < 0.1) {
    return '< 0.1 km';
  }
  return `${distanceKm.toFixed(1)} km`;
}

export function buildGoogleMapsDirectionsUrl(latitude: number, longitude: number): string {
  if (!isValidCoordinates({ latitude, longitude })) {
    return 'https://www.google.com/maps';
  }
  const dest = `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
}

export interface NearbyFilterOptions {
  clinics: Clinic[];
  doctors: Doctor[];
  searchCoordinates: Coordinates;
  specialization: 'All' | Specialization;
  maxDistanceKm: DistanceRadiusKm;
  onlineBookingOnly: boolean;
}

export function filterAndSortNearbyClinics(
  options: NearbyFilterOptions
): NearbyClinicResult[] {
  const {
    clinics,
    doctors,
    searchCoordinates,
    specialization,
    maxDistanceKm,
    onlineBookingOnly,
  } = options;

  if (!isValidCoordinates(searchCoordinates)) {
    return [];
  }

  const results: NearbyClinicResult[] = [];

  for (const clinic of clinics) {
    if (onlineBookingOnly && !clinic.onlineBookingEnabled) {
      continue;
    }

    const clinicDoctors = doctors.filter(
      (doc) =>
        doc.clinicId === clinic.clinicId ||
        (Array.isArray(clinic.doctorIds) && clinic.doctorIds.includes(doc.id))
    );
    const matchingDoctors =
      specialization === 'All'
        ? clinicDoctors
        : clinicDoctors.filter((doc) => doc.specialization === specialization);

    if (specialization !== 'All' && matchingDoctors.length === 0) {
      continue;
    }

    const distanceKm = calculateHaversineDistanceKm(searchCoordinates, {
      latitude: clinic.latitude,
      longitude: clinic.longitude,
    });

    if (distanceKm > maxDistanceKm) {
      continue;
    }

    results.push({
      clinic,
      doctors: matchingDoctors,
      distanceKm,
    });
  }

  results.sort((a, b) => {
    if (a.distanceKm !== b.distanceKm) {
      return a.distanceKm - b.distanceKm;
    }
    return a.clinic.clinicName.localeCompare(b.clinic.clinicName);
  });

  return results;
}
