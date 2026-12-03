import React, { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Circle, MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import {
  Clinic,
  Coordinates,
  DistanceRadiusKm,
  Doctor,
  NearbyClinicResult,
} from '../types/healthsync';
import {
  buildGoogleMapsDirectionsUrl,
  formatDistanceKm,
  toLeafletLatLng,
} from '../utils/geo';
import { resolveMapTileConfig } from '../utils/mapConfig';

interface NearbyClinicMapProps {
  searchCoordinates: Coordinates;
  searchLabel: string;
  maxDistanceKm: DistanceRadiusKm;
  results: NearbyClinicResult[];
  selectedClinicId: string | null;
  focusNonce: number;
  tileUrl?: string;
  tileAttribution?: string;
  onSelectClinic: (clinicId: string) => void;
  onSelectDoctorForBooking: (doctor: Doctor, clinic: Clinic) => void;
}

export function getZoomForRadius(radiusKm: DistanceRadiusKm): number {
  if (radiusKm <= 2) return 14;
  if (radiusKm <= 5) return 13;
  if (radiusKm <= 10) return 12;
  return 11;
}

function createSearchLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'healthsync-search-pin',
    html: `<div style="width:22px;height:22px;border-radius:9999px;background:#0D9488;border:3px solid #FFFFFF;box-shadow:0 2px 8px rgba(15,41,66,0.38);"></div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    popupAnchor: [0, -12],
  });
}

function createClinicMarkerIcon(isSelected: boolean, onlineBookingEnabled: boolean): L.DivIcon {
  const bg = isSelected ? '#0D9488' : onlineBookingEnabled ? '#0F2942' : '#475569';
  const ring = isSelected ? '0 0 0 4px rgba(13,148,136,0.28), 0 4px 10px rgba(15,41,66,0.35)' : '0 2px 6px rgba(15,41,66,0.3)';
  return L.divIcon({
    className: 'healthsync-clinic-pin',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:10px;background:${bg};color:#FFFFFF;border:2px solid #FFFFFF;box-shadow:${ring};font-weight:700;font-size:14px;line-height:1;">+</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -16],
  });
}

interface MapViewportControllerProps {
  searchCoordinates: Coordinates;
  maxDistanceKm: DistanceRadiusKm;
  results: NearbyClinicResult[];
  selectedClinicId: string | null;
  focusNonce: number;
  markerRefs: React.MutableRefObject<Record<string, L.Marker | null>>;
}

const MapViewportController: React.FC<MapViewportControllerProps> = ({
  searchCoordinates,
  maxDistanceKm,
  results,
  selectedClinicId,
  focusNonce,
  markerRefs,
}) => {
  const map = useMap();
  const lastHandledFocusNonceRef = useRef(0);

  // Recalculate Leaflet container dimensions whenever layout or responsive breakpoints resize
  useEffect(() => {
    map.invalidateSize({ animate: false });
    const container = map.getContainer();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
    };
  }, [map]);

  // Deterministically center Leaflet on [latitude, longitude] whenever search center or radius changes
  useEffect(() => {
    const targetLatLng = toLeafletLatLng(searchCoordinates);
    const targetZoom = getZoomForRadius(maxDistanceKm);
    map.stop();
    map.invalidateSize({ animate: false });
    map.setView(targetLatLng, targetZoom, { animate: false });
  }, [map, searchCoordinates.latitude, searchCoordinates.longitude, maxDistanceKm]);

  // Focus a clicked clinic marker only when focusNonce explicitly increments
  useEffect(() => {
    if (!selectedClinicId || focusNonce === 0 || focusNonce === lastHandledFocusNonceRef.current) {
      return;
    }
    lastHandledFocusNonceRef.current = focusNonce;
    const match = results.find((item) => item.clinic.clinicId === selectedClinicId);
    if (!match) {
      return;
    }
    map.stop();
    map.flyTo(
      toLeafletLatLng({
        latitude: match.clinic.latitude,
        longitude: match.clinic.longitude,
      }),
      Math.max(map.getZoom(), 14),
      { duration: 0.35 }
    );
    const marker = markerRefs.current[selectedClinicId];
    if (marker) {
      marker.openPopup();
    }
  }, [map, selectedClinicId, focusNonce, results, markerRefs]);

  return null;
};

export const NearbyClinicMap: React.FC<NearbyClinicMapProps> = ({
  searchCoordinates,
  searchLabel,
  maxDistanceKm,
  results,
  selectedClinicId,
  focusNonce,
  tileUrl,
  tileAttribution,
  onSelectClinic,
  onSelectDoctorForBooking,
}) => {
  const markerRefs = useRef<Record<string, L.Marker | null>>({});
  const searchIcon = useMemo(() => createSearchLocationIcon(), []);
  const searchLatLng = useMemo(() => toLeafletLatLng(searchCoordinates), [searchCoordinates]);
  const tileConfig = useMemo(
    () =>
      resolveMapTileConfig({
        tileUrl: tileUrl ?? import.meta.env.VITE_MAP_TILE_URL,
        tileAttribution: tileAttribution ?? import.meta.env.VITE_MAP_TILE_ATTRIBUTION,
      }),
    [tileUrl, tileAttribution]
  );

  return (
    <div
      data-testid="nearby-clinic-map"
      data-center-lat={searchCoordinates.latitude.toFixed(6)}
      data-center-lon={searchCoordinates.longitude.toFixed(6)}
      className="relative w-full h-[340px] lg:h-[580px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
    >
      <MapContainer
        center={searchLatLng}
        zoom={getZoomForRadius(maxDistanceKm)}
        minZoom={3}
        maxZoom={18}
        scrollWheelZoom={true}
        className="w-full h-full"
      >
        <TileLayer
          key={tileConfig.tileUrl}
          attribution={tileConfig.tileAttribution}
          url={tileConfig.tileUrl}
        />

        <MapViewportController
          searchCoordinates={searchCoordinates}
          maxDistanceKm={maxDistanceKm}
          results={results}
          selectedClinicId={selectedClinicId}
          focusNonce={focusNonce}
          markerRefs={markerRefs}
        />

        <Circle
          center={searchLatLng}
          radius={maxDistanceKm * 1000}
          pathOptions={{
            color: '#0D9488',
            weight: 1.5,
            dashArray: '6 6',
            fillColor: '#0D9488',
            fillOpacity: 0.06,
          }}
        />

        {/* Patient / Search Origin Marker */}
        <Marker position={searchLatLng} icon={searchIcon}>
          <Popup>
            <div className="text-xs text-slate-800 space-y-1 min-w-[170px]">
              <p className="font-semibold text-teal-800">Active Search Center</p>
              <p className="text-slate-600 leading-snug">{searchLabel}</p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {searchCoordinates.latitude.toFixed(4)}, {searchCoordinates.longitude.toFixed(4)} · Radius: {maxDistanceKm} km
              </p>
            </div>
          </Popup>
        </Marker>

        {/* Clinic Markers */}
        {results.map(({ clinic, doctors, distanceKm }) => {
          const isSelected = selectedClinicId === clinic.clinicId;
          const icon = createClinicMarkerIcon(isSelected, clinic.onlineBookingEnabled);
          const directionsUrl = buildGoogleMapsDirectionsUrl(
            clinic.latitude,
            clinic.longitude
          );

          return (
            <Marker
              key={clinic.clinicId}
              position={toLeafletLatLng({
                latitude: clinic.latitude,
                longitude: clinic.longitude,
              })}
              icon={icon}
              ref={(ref) => {
                markerRefs.current[clinic.clinicId] = ref;
              }}
              eventHandlers={{
                click: () => onSelectClinic(clinic.clinicId),
              }}
            >
              <Popup>
                <div className="text-xs text-slate-800 space-y-2 min-w-[220px] max-w-[260px]">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-teal-700">
                      {clinic.demoLabel ?? 'Fictional Demo Profile'} · {clinic.city}
                    </p>
                    <p className="font-bold text-[#0F2942] text-sm leading-snug">
                      {clinic.clinicName}
                    </p>
                    <p className="text-[11px] text-teal-700 font-medium tabular-nums mt-0.5">
                      Approx. {formatDistanceKm(distanceKm)} straight-line (not road distance)
                    </p>
                  </div>

                  {doctors.length > 0 ? (
                    <div className="space-y-1.5 border-t border-slate-100 pt-1.5">
                      {doctors.map((doc) => (
                        <div key={doc.id} className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">{doc.name}</p>
                            <p className="text-[11px] text-slate-500">
                              {doc.specialization} · Fictional Demo Profile
                            </p>
                          </div>
                          {clinic.onlineBookingEnabled && (
                            <button
                              type="button"
                              onClick={() => onSelectDoctorForBooking(doc, clinic)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded cursor-pointer shrink-0"
                            >
                              Book
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-600 border-t border-slate-100 pt-1.5">
                      {clinic.walkInSummary || 'Fictional walk-in demonstration clinic.'}
                    </p>
                  )}

                  <div className="border-t border-slate-100 pt-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-500">Contact unavailable (demo)</span>
                    <a
                      href={directionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-teal-700 hover:underline"
                    >
                      Directions
                    </a>
                  </div>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
};
