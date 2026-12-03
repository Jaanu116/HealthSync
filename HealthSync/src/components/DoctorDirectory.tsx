import React, { useMemo, useState } from 'react';
import { Calendar, Search, Stethoscope, X } from 'lucide-react';
import { getClinicsForDoctor } from '../data/clinics';
import { FICTIONAL_DOCTORS } from '../data/doctors';
import { Doctor, SPECIALIZATIONS, Specialization } from '../types/healthsync';

interface DoctorDirectoryProps {
  onSelectDoctor: (doctor: Doctor) => void;
}

export const DoctorDirectory: React.FC<DoctorDirectoryProps> = ({ onSelectDoctor }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSpecialization, setSelectedSpecialization] = useState<'All' | Specialization>('All');
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>({});

  const filteredDoctors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return FICTIONAL_DOCTORS.filter((doc) => {
      const matchesSpec =
        selectedSpecialization === 'All' || doc.specialization === selectedSpecialization;
      if (!matchesSpec) {
        return false;
      }
      if (!q) {
        return true;
      }
      const clinics = getClinicsForDoctor(doc.id);
      return (
        doc.name.toLowerCase().includes(q) ||
        doc.specialization.toLowerCase().includes(q) ||
        doc.department.toLowerCase().includes(q) ||
        doc.clinicLocation.toLowerCase().includes(q) ||
        doc.languages.some((lang) => lang.toLowerCase().includes(q)) ||
        clinics.some(
          (clinic) =>
            clinic.city.toLowerCase().includes(q) ||
            clinic.areaLabel.toLowerCase().includes(q)
        )
      );
    });
  }, [searchQuery, selectedSpecialization]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedSpecialization('All');
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-slate-200">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-teal-700 mb-1.5">Specialist Directory</p>
          <h1 className="text-3xl font-bold tracking-tight text-[#0F2942]">
            Find a fictional demonstration specialist
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-2">
            Search by doctor name, department, or language, then choose a date and available time slot.
          </p>
        </div>

        {/* Search Input */}
        <div className="w-full lg:w-80">
          <label htmlFor="doctor-search-input" className="sr-only">
            Search doctors by name or specialization
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="doctor-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, specialty, language..."
              className="w-full pl-10 pr-9 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search query"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Specialization Filter Tabs */}
      <div className="py-6 flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Filter doctors by specialization"
          className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedSpecialization === 'All'}
            onClick={() => setSelectedSpecialization('All')}
            className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectedSpecialization === 'All'
                ? 'bg-white text-[#0F2942] shadow-sm'
                : 'text-slate-600 hover:text-[#0F2942]'
            }`}
          >
            All Specialties
          </button>
          {SPECIALIZATIONS.map((spec) => (
            <button
              key={spec}
              type="button"
              role="tab"
              aria-selected={selectedSpecialization === spec}
              onClick={() => setSelectedSpecialization(spec)}
              className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedSpecialization === spec
                  ? 'bg-white text-[#0F2942] shadow-sm'
                  : 'text-slate-600 hover:text-[#0F2942]'
              }`}
            >
              {spec}
            </button>
          ))}
        </div>

        <p className="text-xs text-slate-500 tabular-nums">
          Showing {filteredDoctors.length} of {FICTIONAL_DOCTORS.length} specialists
        </p>
      </div>

      {/* Empty State */}
      {filteredDoctors.length === 0 ? (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-12 text-center my-4">
          <Stethoscope className="w-8 h-8 text-teal-700 mx-auto mb-3" />
          <h2 className="text-lg font-semibold text-[#0F2942] mb-1">
            No matching specialists found
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-5">
            Try clearing your search term or switching back to all specializations to inspect every demonstration clinician.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredDoctors.map((doctor) => {
            const imgBroken = Boolean(brokenImageIds[doctor.id]);
            const doctorCities = Array.from(
              new Set(getClinicsForDoctor(doctor.id).map((clinic) => clinic.city))
            );
            return (
              <article
                key={doctor.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between transition-colors hover:border-teal-600/60"
              >
                <div>
                  {/* Card Header: Portrait + Name */}
                  <div className="flex items-start gap-4 mb-4">
                    <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                      {!imgBroken ? (
                        <img
                          src={doctor.portraitUrl}
                          alt={`${doctor.name}, ${doctor.specialization}`}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenImageIds((prev) => ({ ...prev, [doctor.id]: true }))
                          }
                          className="w-full h-full object-cover object-top"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-[#0F2942] text-white font-semibold text-base">
                          {doctor.name
                            .split(' ')
                            .slice(1, 3)
                            .map((part) => part[0])
                            .join('')}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-teal-700 mb-0.5">
                        {doctor.specialization} · Fictional Demo Profile
                      </p>
                      <h2 className="text-lg font-bold text-[#0F2942] truncate">
                        {doctor.name}
                      </h2>
                      <p className="text-xs text-slate-500 truncate">{doctor.credentials}</p>
                    </div>
                  </div>

                  {/* Clean Unboxed Metadata */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 pb-4 mb-4 border-b border-slate-100 tabular-nums">
                    <span>{doctor.experienceYears} yrs exp.</span>
                    <span aria-hidden="true">·</span>
                    <span>{doctor.clinicLocation}</span>
                    <span aria-hidden="true">·</span>
                    <span>{doctor.languages.join(', ')}</span>
                  </div>

                  <p className="text-sm text-slate-600 leading-relaxed mb-4">{doctor.bio}</p>

                  <div className="text-xs text-slate-500 mb-5 space-y-1">
                    <p>
                      <span className="font-medium text-slate-700">Schedule:</span>{' '}
                      {doctor.availableDays}
                    </p>
                    <p>
                      <span className="font-medium text-slate-700">Demo Cities:</span>{' '}
                      {doctorCities.join(', ')}
                    </p>
                    <p>
                      <span className="font-medium text-slate-700">Clinic Slots:</span>{' '}
                      <span className="tabular-nums">
                        {doctor.defaultAvailableSlots.length} daily slots (09:00 AM – 04:30 PM)
                      </span>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectDoctor(doctor)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
                >
                  <Calendar className="w-4 h-4" />
                  <span>Book Appointment</span>
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
