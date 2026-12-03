import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Compass,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  PhoneOff,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { DEMO_SEARCH_HUBS, FICTIONAL_CLINICS, SUPPORTED_DEMO_CITIES } from '../data/clinics';
import { FICTIONAL_DOCTORS } from '../data/doctors';
import {
  LocationLookupError,
  requestBrowserCurrentLocation,
  searchManualLocation,
} from '../services/locationService';
import {
  Clinic,
  Coordinates,
  DISTANCE_RADII_KM,
  DistanceRadiusKm,
  Doctor,
  SPECIALIZATIONS,
  Specialization,
} from '../types/healthsync';
import {
  buildGoogleMapsDirectionsUrl,
  filterAndSortNearbyClinics,
  formatDistanceKm,
} from '../utils/geo';
import { MapTileConfig, resolveMapTileConfig } from '../utils/mapConfig';
import { NearbyClinicMap } from './NearbyClinicMap';

interface NearbyDoctorsPageProps {
  onSelectDoctor: (doctor: Doctor, clinic?: Clinic) => void;
}

type SearchSource = 'demo-hub' | 'gps' | 'manual';

export const NearbyDoctorsPage: React.FC<NearbyDoctorsPageProps> = ({
  onSelectDoctor,
}) => {
  // Default to Bengaluru demonstration hub for immediate non-blocking map exploration;
  // GPS permission is NEVER requested automatically on page load.
  const [searchCoordinates, setSearchCoordinates] = useState<Coordinates>({
    latitude: DEMO_SEARCH_HUBS[0].latitude,
    longitude: DEMO_SEARCH_HUBS[0].longitude,
  });
  const [searchLabel, setSearchLabel] = useState<string>(DEMO_SEARCH_HUBS[0].displayName);
  const [searchSource, setSearchSource] = useState<SearchSource>('demo-hub');

  const [manualQuery, setManualQuery] = useState('');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [manualLoading, setManualLoading] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [locationStatusNote, setLocationStatusNote] = useState<string | null>(null);

  // Filters
  const [selectedSpecialization, setSelectedSpecialization] = useState<'All' | Specialization>('All');
  const [maxDistanceKm, setMaxDistanceKm] = useState<DistanceRadiusKm>(25);
  const [onlineBookingOnly, setOnlineBookingOnly] = useState<boolean>(false);

  // Selected clinic for map popup synchronization
  const [selectedClinicId, setSelectedClinicId] = useState<string | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [mapTileConfig, setMapTileConfig] = useState<MapTileConfig>(() =>
    resolveMapTileConfig({
      tileUrl: import.meta.env.VITE_MAP_TILE_URL,
      tileAttribution: import.meta.env.VITE_MAP_TILE_ATTRIBUTION,
    })
  );

  useEffect(() => {
    let cancelled = false;
    fetch('/api/map-config', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data === 'object') {
          setMapTileConfig(
            resolveMapTileConfig({
              tileUrl: (data as { tileUrl?: unknown }).tileUrl,
              tileAttribution: (data as { tileAttribution?: unknown }).tileAttribution,
            })
          );
        }
      })
      .catch(() => {
        // Keep official OpenStreetMap defaults on transient failure
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const nearbyClinics = useMemo(
    () =>
      filterAndSortNearbyClinics({
        clinics: FICTIONAL_CLINICS,
        doctors: FICTIONAL_DOCTORS,
        searchCoordinates,
        specialization: selectedSpecialization,
        maxDistanceKm,
        onlineBookingOnly,
      }),
    [searchCoordinates, selectedSpecialization, maxDistanceKm, onlineBookingOnly]
  );

  const handleUseCurrentLocation = async () => {
    setLocationError(null);
    setLocationStatusNote(null);
    setGpsLoading(true);
    try {
      const result = await requestBrowserCurrentLocation();
      setSearchCoordinates({
        latitude: result.latitude,
        longitude: result.longitude,
      });
      setSearchLabel(result.displayName);
      setSearchSource('gps');
      setSelectedClinicId(null);
      setLocationStatusNote(
        'Using your browser coordinates for this session only. Your location is not saved in Firestore.'
      );
    } catch (err) {
      if (err instanceof LocationLookupError) {
        setLocationError(err.message);
      } else {
        setLocationError('Unable to retrieve your current location. Please try manual search.');
      }
    } finally {
      setGpsLoading(false);
    }
  };

  const handleManualSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocationError(null);
    setLocationStatusNote(null);

    const trimmed = manualQuery.trim();
    if (!trimmed) {
      setLocationError('Please enter a city, area, or PIN code before searching.');
      return;
    }

    setManualLoading(true);
    try {
      const result = await searchManualLocation(trimmed);
      setSearchCoordinates({
        latitude: result.latitude,
        longitude: result.longitude,
      });
      setSearchLabel(result.displayName);
      setSearchSource('manual');
      setSelectedClinicId(null);
      setLocationStatusNote(
        result.cached
          ? 'Loaded from session location cache (OpenStreetMap Nominatim).'
          : 'Location resolved via OpenStreetMap Nominatim.'
      );
    } catch (err) {
      if (err instanceof LocationLookupError) {
        setLocationError(err.message);
      } else {
        setLocationError('Unable to resolve that location right now.');
      }
    } finally {
      setManualLoading(false);
    }
  };

  const handleSelectDemoHub = (hubId: string) => {
    const hub = DEMO_SEARCH_HUBS.find((h) => h.id === hubId);
    if (!hub) return;
    setLocationError(null);
    setLocationStatusNote(null);
    setSearchCoordinates({ latitude: hub.latitude, longitude: hub.longitude });
    setSearchLabel(hub.displayName);
    setSearchSource('demo-hub');
    setSelectedClinicId(null);
  };

  const handleResetFilters = () => {
    setSelectedSpecialization('All');
    setMaxDistanceKm(25);
    setOnlineBookingOnly(false);
    setSelectedClinicId(null);
  };

  const handleFocusClinicCard = (clinicId: string) => {
    setSelectedClinicId(clinicId);
    setFocusNonce((n) => n + 1);
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      {/* Header & Privacy/Demo Notice */}
      <div className="pb-6 border-b border-slate-200 mb-6">
        <p className="text-sm font-medium text-teal-700 mb-1">
          Nearby Clinics &amp; Specialists · Multi-City India Portfolio Demo
        </p>
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F2942]">
              Find nearby fictional demonstration clinics across India
            </h1>
            <p className="text-sm sm:text-base text-slate-600 mt-1.5">
              Synthetic demonstration clinics are available for {SUPPORTED_DEMO_CITIES.join(', ')}. Search using your optional browser location or enter a city, area, or PIN code manually. Distances shown are approximate straight-line (Haversine) distances, not road distances.
            </p>
          </div>
          <div className="flex items-start gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 max-w-md">
            <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            <span>
              Privacy &amp; Demo Notice: Location permission is optional and never requested on load, and coordinates are never saved to Firestore. Clinic phone numbers are omitted because every clinic and doctor is an unverified Fictional Demo Profile.
            </span>
          </div>
        </div>
      </div>

      {/* Location Controls (Method A: GPS, Method B: Manual City/Area/PIN Search) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 mb-6 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          {/* Manual Search Form */}
          <form
            onSubmit={handleManualSearchSubmit}
            className="lg:col-span-7 flex flex-col sm:flex-row gap-2.5"
          >
            <div className="flex-1">
              <label htmlFor="manual-location-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                Manual Location Search (City, Area, or PIN Code)
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="manual-location-input"
                  type="text"
                  value={manualQuery}
                  onChange={(e) => setManualQuery(e.target.value)}
                  maxLength={120}
                  placeholder="e.g. Madhapur, Hyderabad · Alkapuri, Vadodara · 400053 · Connaught Place, Delhi"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
              </div>
            </div>
            <div className="sm:self-end">
              <button
                type="submit"
                disabled={manualLoading || gpsLoading}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {manualLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                <span>{manualLoading ? 'Searching...' : 'Search Location'}</span>
              </button>
            </div>
          </form>

          {/* GPS Current Location Button */}
          <div className="lg:col-span-5 flex flex-col sm:flex-row lg:justify-end gap-2.5">
            <button
              type="button"
              onClick={() => void handleUseCurrentLocation()}
              disabled={gpsLoading || manualLoading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0F2942] bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {gpsLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
              ) : (
                <Navigation className="w-4 h-4 text-teal-700" />
              )}
              <span>{gpsLoading ? 'Requesting Location...' : 'Use My Current Location'}</span>
            </button>
          </div>
        </div>

        {/* Active Search Point + Quick Demo Hubs */}
        <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-700">
            <Compass className="w-4 h-4 text-teal-700 shrink-0" />
            <span className="font-semibold text-[#0F2942]">Search center:</span>
            <span className="text-slate-600">{searchLabel}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-slate-500 tabular-nums">
              {searchCoordinates.latitude.toFixed(4)}, {searchCoordinates.longitude.toFixed(4)}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-slate-500">
              {searchSource === 'gps'
                ? 'Browser GPS'
                : searchSource === 'manual'
                  ? 'Manual Search'
                  : 'Demo Preset'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500">Demo cities:</span>
            {DEMO_SEARCH_HUBS.map((hub) => {
              const isActiveHub =
                searchSource === 'demo-hub' &&
                Math.abs(searchCoordinates.latitude - hub.latitude) < 0.0001 &&
                Math.abs(searchCoordinates.longitude - hub.longitude) < 0.0001;
              return (
                <button
                  key={hub.id}
                  type="button"
                  onClick={() => handleSelectDemoHub(hub.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    isActiveHub
                      ? 'text-white bg-[#0F2942]'
                      : 'text-[#0F2942] bg-slate-100 hover:bg-slate-200'
                  }`}
                >
                  {hub.city}
                </button>
              );
            })}
          </div>
        </div>

        {locationError && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{locationError}</span>
          </div>
        )}

        {locationStatusNote && !locationError && (
          <div
            role="status"
            className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 text-xs flex items-center gap-2"
          >
            <MapPin className="w-4 h-4 text-teal-700 shrink-0" />
            <span>{locationStatusNote}</span>
          </div>
        )}
      </div>

      {/* Filters Toolbar (Specialization, Radius, Online Booking Availability) */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6">
        <div className="flex flex-wrap items-center gap-3">
          {/* Specialization Select */}
          <div>
            <label htmlFor="nearby-spec-filter" className="sr-only">
              Filter by specialization
            </label>
            <select
              id="nearby-spec-filter"
              value={selectedSpecialization}
              onChange={(e) => {
                setSelectedSpecialization(e.target.value as 'All' | Specialization);
                setSelectedClinicId(null);
              }}
              className="px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="All">All Specializations</option>
              {SPECIALIZATIONS.map((spec) => (
                <option key={spec} value={spec}>
                  {spec}
                </option>
              ))}
            </select>
          </div>

          {/* Max Distance Segmented Buttons */}
          <div
            role="group"
            aria-label="Maximum distance radius"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
          >
            {DISTANCE_RADII_KM.map((km) => (
              <button
                key={km}
                type="button"
                onClick={() => {
                  setMaxDistanceKm(km);
                  setSelectedClinicId(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                  maxDistanceKm === km
                    ? 'bg-white text-[#0F2942] shadow-sm'
                    : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                {km} km
              </button>
            ))}
          </div>

          {/* Online Booking Filter */}
          <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlineBookingOnly}
              onChange={(e) => {
                setOnlineBookingOnly(e.target.checked);
                setSelectedClinicId(null);
              }}
              className="w-4 h-4 accent-teal-700 rounded cursor-pointer"
            />
            <span className="whitespace-nowrap">Online booking available</span>
          </label>
        </div>

        <p className="text-xs text-slate-500 tabular-nums">
          {nearbyClinics.length} clinic{nearbyClinics.length === 1 ? '' : 's'} within {maxDistanceKm} km · Sorted nearest first
        </p>
      </div>

      {/* Main Split View: Map (~60% -> 7/12 cols) + Scrollable Clinic Cards (~40% -> 5/12 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Map Column (shows first below controls on mobile, left 60% on desktop) */}
        <div className="lg:col-span-7">
          <NearbyClinicMap
            searchCoordinates={searchCoordinates}
            searchLabel={searchLabel}
            maxDistanceKm={maxDistanceKm}
            results={nearbyClinics}
            selectedClinicId={selectedClinicId}
            focusNonce={focusNonce}
            tileUrl={mapTileConfig.tileUrl}
            tileAttribution={mapTileConfig.tileAttribution}
            onSelectClinic={(clinicId) => setSelectedClinicId(clinicId)}
            onSelectDoctorForBooking={onSelectDoctor}
          />
          <p className="mt-2 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
            <span>
              Distances are approximate straight-line (Haversine) estimates, not road or driving distances.
            </span>
            <span>Map data &copy; OpenStreetMap contributors</span>
          </p>
        </div>

        {/* Clinic Results List (40% desktop, below map on mobile) */}
        <div className="lg:col-span-5 lg:max-h-[600px] lg:overflow-y-auto space-y-4 pr-0.5">
          {nearbyClinics.length === 0 ? (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-7 text-center">
              <MapPin className="w-8 h-8 text-teal-700 mx-auto mb-3" />
              <h2 className="text-base font-semibold text-[#0F2942] mb-1.5">
                No demo clinics within {maxDistanceKm} km
              </h2>
              <p className="text-sm text-slate-600 mb-4 leading-relaxed">
                {searchSource === 'gps'
                  ? 'Demo clinic records are not currently available near your detected browser location. Synthetic demonstration clinics currently cover select areas in Bengaluru, Hyderabad, Vadodara, Mumbai, and Delhi.'
                  : `No matching demonstration clinics were found near "${searchLabel}" within ${maxDistanceKm} km. Synthetic demonstration clinics currently cover select areas in Bengaluru, Hyderabad, Vadodara, Mumbai, and Delhi.`}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 mb-4">
                {maxDistanceKm < 25 && (
                  <button
                    type="button"
                    onClick={() => setMaxDistanceKm(25)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg cursor-pointer"
                  >
                    Expand to 25 km
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Filters</span>
                </button>
              </div>
              <div className="pt-3 border-t border-slate-200">
                <p className="text-[11px] font-medium text-slate-500 mb-2">
                  Or explore a supported demo city:
                </p>
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {DEMO_SEARCH_HUBS.map((hub) => (
                    <button
                      key={hub.id}
                      type="button"
                      onClick={() => handleSelectDemoHub(hub.id)}
                      className="px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md cursor-pointer"
                    >
                      {hub.city}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            nearbyClinics.map(({ clinic, doctors, distanceKm }) => {
              const isSelected = selectedClinicId === clinic.clinicId;
              const directionsUrl = buildGoogleMapsDirectionsUrl(
                clinic.latitude,
                clinic.longitude
              );
              const hasVerifiedContact = Boolean(clinic.contactVerified && clinic.phoneNumber);

              return (
                <article
                  key={clinic.clinicId}
                  onClick={() => handleFocusClinicCard(clinic.clinicId)}
                  className={`bg-white rounded-xl p-5 border transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-teal-600 ring-1 ring-teal-600/30'
                      : 'border-slate-200 hover:border-teal-600/60'
                  }`}
                >
                  {/* Clinic Title + Unboxed Distance & Demo Metadata */}
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-teal-700 mb-0.5">
                        {clinic.demoLabel ?? 'Fictional Demo Profile'} · {clinic.city} · {clinic.areaLabel}
                      </p>
                      <h2 className="text-base font-bold text-[#0F2942] leading-snug">
                        {clinic.clinicName}
                      </h2>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-bold text-[#0F2942] tabular-nums">
                        {formatDistanceKm(distanceKm)}
                      </p>
                      <p className="text-[11px] text-slate-500">approx. straight-line</p>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed mb-3">
                    {clinic.fullAddress}
                  </p>

                  {/* Contact & Directions Bar */}
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-3.5 border-b border-slate-100 text-xs"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-1.5 text-slate-500">
                      <PhoneOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        {hasVerifiedContact
                          ? clinic.phoneNumber
                          : 'Contact details unavailable – demo profile'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {hasVerifiedContact ? (
                        <a
                          href={`tel:${clinic.phoneNumber}`}
                          className="px-2.5 py-1 text-xs font-medium text-[#0F2942] border border-slate-300 rounded-md hover:bg-slate-50"
                        >
                          Call Clinic
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled
                          title="Phone calls are disabled for fictional demonstration clinics"
                          className="px-2.5 py-1 text-xs font-medium text-slate-400 bg-slate-50 border border-slate-200 rounded-md cursor-not-allowed"
                        >
                          Call Clinic
                        </button>
                      )}

                      <a
                        href={directionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors whitespace-nowrap"
                      >
                        <span>Directions</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  {/* Practicing Specialists or Walk-In Note */}
                  {doctors.length > 0 ? (
                    <div className="space-y-2.5" onClick={(e) => e.stopPropagation()}>
                      {doctors.map((doctor) => (
                        <div
                          key={doctor.id}
                          className="flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200/80"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-teal-700">
                              {doctor.specialization} · {doctor.clinicLocation} · Fictional Demo Profile
                            </p>
                            <p className="text-sm font-semibold text-[#0F2942] truncate">
                              {doctor.name}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {doctor.defaultAvailableSlots.length} daily slots · {doctor.availableDays}
                            </p>
                          </div>

                          {clinic.onlineBookingEnabled ? (
                            <button
                              type="button"
                              onClick={() => onSelectDoctor(doctor, clinic)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                              <span>Book</span>
                            </button>
                          ) : (
                            <span className="text-[11px] font-medium text-slate-500 shrink-0">
                              Walk-in only
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-xs text-slate-600">
                      {clinic.walkInSummary ||
                        'Online booking is unavailable at this walk-in demonstration unit.'}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
};
