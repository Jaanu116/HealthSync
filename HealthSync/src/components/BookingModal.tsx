import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  LogIn,
  MapPin,
  PhoneOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getClinicById } from '../data/clinics';
import {
  bookAppointmentAtomic,
  fetchReservedSlotsForDoctorDate,
  getMaxBookingDateString,
  getTodayDateString,
} from '../services/appointmentsService';
import {
  CLINIC_TIME_SLOTS,
  Clinic,
  Doctor,
  TimeSlot,
  VALIDATION_LIMITS,
  VisitType,
} from '../types/healthsync';
import { buildGoogleMapsDirectionsUrl } from '../utils/geo';

interface BookingModalProps {
  doctor: Doctor | null;
  clinicOverride?: Clinic | null;
  onClose: () => void;
  onBookingSuccess: () => void;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  doctor,
  clinicOverride,
  onClose,
  onBookingSuccess,
}) => {
  const { user, patientProfile, signInWithGoogle, savePatientProfile, authError } = useAuth();

  const today = getTodayDateString();
  const maxDate = getMaxBookingDateString(60);

  const [appointmentDate, setAppointmentDate] = useState(today);
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null);
  const [reservedSlots, setReservedSlots] = useState<Set<TimeSlot>>(new Set());
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);

  const [visitType, setVisitType] = useState<VisitType>('In-Person Clinic Visit');
  const [patientName, setPatientName] = useState('');
  const [reasonForVisit, setReasonForVisit] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmedAppointmentId, setConfirmedAppointmentId] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  // Sync patient name when auth/profile loads
  useEffect(() => {
    if (patientProfile?.fullName) {
      setPatientName(patientProfile.fullName);
    } else if (user?.displayName) {
      setPatientName(user.displayName);
    }
  }, [patientProfile, user]);

  // Reset form state whenever doctor changes
  useEffect(() => {
    if (doctor) {
      setAppointmentDate(getTodayDateString());
      setSelectedSlot(null);
      setReasonForVisit('');
      setSubmitError(null);
      setConfirmedAppointmentId(null);
    }
  }, [doctor]);

  // Load live slot availability from Firestore when signed in
  useEffect(() => {
    if (!doctor || !user || !appointmentDate) {
      setReservedSlots(new Set());
      return;
    }

    let cancelled = false;
    const loadSlots = async () => {
      setSlotsLoading(true);
      setSlotsError(null);
      try {
        const reserved = await fetchReservedSlotsForDoctorDate(doctor.id, appointmentDate);
        if (!cancelled) {
          setReservedSlots(reserved);
          setSelectedSlot((prev) => (prev && reserved.has(prev) ? null : prev));
        }
      } catch (err) {
        if (!cancelled) {
          setSlotsError(
            err instanceof Error ? err.message : 'Unable to check live slot availability.'
          );
        }
      } finally {
        if (!cancelled) {
          setSlotsLoading(false);
        }
      }
    };

    void loadSlots();
    return () => {
      cancelled = true;
    };
  }, [doctor, user, appointmentDate]);

  if (!doctor) {
    return null;
  }

  const clinic = clinicOverride ?? getClinicById(doctor.clinicId);
  const directionsUrl = buildGoogleMapsDirectionsUrl(clinic.latitude, clinic.longitude);
  const hasVerifiedContact = Boolean(clinic.contactVerified && clinic.phoneNumber);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setSubmitError('Please sign in first to confirm your appointment.');
      return;
    }
    if (!selectedSlot) {
      setSubmitError('Please select an available time slot.');
      return;
    }

    setSubmitError(null);
    setSubmitting(true);

    try {
      const email = (user.email ?? '').trim();
      const trimmedName = patientName.trim();

      // Ensure patient profile exists in Firestore if this is their first action
      if (!patientProfile) {
        await savePatientProfile({
          fullName: trimmedName,
          preferredContact: 'Email',
        });
      }

      const apptId = await bookAppointmentAtomic({
        patientId: user.uid,
        patientName: trimmedName,
        patientEmail: email,
        doctor,
        appointmentDate,
        timeSlot: selectedSlot,
        visitType,
        reasonForVisit,
      });

      setConfirmedAppointmentId(apptId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to book appointment.';
      setSubmitError(msg);
      // Refresh slot availability in case another patient booked it
      try {
        const refreshed = await fetchReservedSlotsForDoctorDate(doctor.id, appointmentDate);
        setReservedSlots(refreshed);
      } catch {
        // Ignore refresh error
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-xl">
        {/* Top Modal Header */}
        <div className="sticky top-0 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4 z-10">
          <div>
            <p className="text-xs font-medium text-teal-700">{doctor.specialization} · {doctor.clinicLocation}</p>
            <h2 id="booking-modal-title" className="text-lg font-bold text-[#0F2942]">
              Book with {doctor.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6">
          {!confirmedAppointmentId && (
            <div className="mb-6 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#0F2942] text-sm">
                    {doctor.name} · <span className="text-teal-700">{doctor.specialization}</span>
                  </p>
                  <p className="text-slate-600 mt-0.5">
                    {doctor.credentials} · {doctor.experienceYears} yrs exp. · Languages: {doctor.languages.join(', ')}
                  </p>
                </div>
                <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                  {doctor.availableDays}
                </span>
              </div>

              <p className="text-slate-600 leading-relaxed">{doctor.bio}</p>

              <div className="pt-2.5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span>{clinic.clinicName} · {clinic.demoLabel ?? 'Fictional Demo Profile'}</span>
                  </p>
                  <p className="text-slate-600 pl-5">
                    {clinic.fullAddress} ({doctor.clinicLocation})
                  </p>
                  <p className="text-slate-500 pl-5 flex items-center gap-1.5">
                    <PhoneOff className="w-3 h-3 shrink-0" />
                    <span>
                      {hasVerifiedContact
                        ? clinic.phoneNumber
                        : 'Contact details unavailable – demo profile'}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2 pl-5 sm:pl-0 shrink-0">
                  {!hasVerifiedContact && (
                    <button
                      type="button"
                      disabled
                      className="px-2.5 py-1.5 text-[11px] font-medium text-slate-400 bg-white border border-slate-200 rounded-md cursor-not-allowed"
                    >
                      Call Clinic
                    </button>
                  )}
                  <a
                    href={directionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md whitespace-nowrap"
                  >
                    <span>Directions</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </div>
          )}

          {/* Success Confirmation State */}
          {confirmedAppointmentId ? (
            <div className="py-6 text-center">
              <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold text-[#0F2942] mb-2">
                Appointment Confirmed
              </h3>
              <p className="text-sm text-slate-600 max-w-md mx-auto mb-6">
                Your demonstration visit with <span className="font-semibold text-slate-900">{doctor.name}</span> is saved in Firestore.
              </p>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 text-left max-w-md mx-auto mb-6 space-y-2 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">Reference ID</span>
                  <span className="font-mono text-xs text-slate-800">{confirmedAppointmentId}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">Date & Time</span>
                  <span className="font-semibold text-[#0F2942] tabular-nums">
                    {appointmentDate} · {selectedSlot}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">Format</span>
                  <span className="text-slate-800">{visitType}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">Location</span>
                  <span className="text-slate-800">{clinic.clinicName} ({doctor.clinicLocation})</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Stay in Directory
                </button>
                <button
                  type="button"
                  onClick={onBookingSuccess}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg cursor-pointer"
                >
                  <CalendarCheck className="w-4 h-4" />
                  <span>View in Patient Dashboard</span>
                </button>
              </div>
            </div>
          ) : !user ? (
            /* Sign-in prompt + standard clinic slot preview inside booking modal */
            <div className="space-y-4">
              <div>
                <p className="text-xs font-medium text-slate-700 mb-2">
                  Standard Clinic Time Slots ({doctor.defaultAvailableSlots.length} daily slots)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {CLINIC_TIME_SLOTS.map((slot) => (
                    <span
                      key={slot}
                      className="px-2.5 py-2 text-xs text-center font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg tabular-nums"
                    >
                      {slot}
                    </span>
                  ))}
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 text-center">
                <h3 className="text-base font-semibold text-[#0F2942] mb-2">
                  Sign in to check live slots & confirm your booking
                </h3>
                <p className="text-sm text-slate-600 max-w-md mx-auto mb-5">
                  Patient appointments are protected by Firebase Authentication and stored privately under your account.
                </p>
                {authError && (
                  <div
                    role="alert"
                    className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs text-left"
                  >
                    {authError}
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleSignIn}
                  disabled={signingIn}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {signingIn ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  <span>{signingIn ? 'Signing in...' : 'Continue with Google'}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Booking Form */
            <form onSubmit={handleConfirmBooking} className="space-y-6">
              {/* Step 1: Date Selection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="booking-date" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Appointment Date
                  </label>
                  <input
                    id="booking-date"
                    type="date"
                    required
                    min={today}
                    max={maxDate}
                    value={appointmentDate}
                    onChange={(e) => setAppointmentDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                </div>

                <div>
                  <label htmlFor="booking-visit-type" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Consultation Format
                  </label>
                  <select
                    id="booking-visit-type"
                    value={visitType}
                    onChange={(e) => setVisitType(e.target.value as VisitType)}
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  >
                    <option value="In-Person Clinic Visit">In-Person Clinic Visit</option>
                    <option value="Video Consultation (Demo)">Video Consultation (Demo)</option>
                  </select>
                </div>
              </div>

              {/* Step 2: Time Slots */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-sm font-medium text-slate-700 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-teal-700" />
                    Available Time Slots
                  </span>
                  <span className="text-xs text-slate-500">
                    {slotsLoading ? 'Checking availability...' : 'Booked slots are disabled'}
                  </span>
                </div>

                {slotsError && (
                  <div className="mb-3 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{slotsError}</span>
                  </div>
                )}

                {slotsLoading ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {CLINIC_TIME_SLOTS.map((slot) => (
                      <div
                        key={slot}
                        className="h-10 rounded-lg bg-slate-100 animate-pulse border border-slate-200"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {CLINIC_TIME_SLOTS.map((slot) => {
                      const isReserved = reservedSlots.has(slot);
                      const isSelected = selectedSlot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={isReserved}
                          onClick={() => setSelectedSlot(slot)}
                          className={`px-3 py-2.5 text-xs sm:text-sm font-medium rounded-lg border tabular-nums transition-colors whitespace-nowrap ${
                            isReserved
                              ? 'bg-slate-100 text-slate-400 border-slate-200 line-through cursor-not-allowed'
                              : isSelected
                                ? 'bg-[#0F2942] text-white border-[#0F2942] cursor-pointer'
                                : 'bg-white text-slate-700 border-slate-300 hover:border-teal-600 hover:text-teal-800 cursor-pointer'
                          }`}
                        >
                          {slot}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Step 3: Patient Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="booking-patient-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Patient Name
                  </label>
                  <input
                    id="booking-patient-name"
                    type="text"
                    required
                    minLength={VALIDATION_LIMITS.FULL_NAME_MIN}
                    maxLength={VALIDATION_LIMITS.FULL_NAME_MAX}
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    placeholder="Your display name"
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="booking-patient-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Confirmation Email
                  </label>
                  <input
                    id="booking-patient-email"
                    type="email"
                    readOnly
                    value={user.email ?? ''}
                    className="w-full px-3.5 py-2.5 text-sm text-slate-500 bg-slate-50 border border-slate-200 rounded-lg cursor-not-allowed"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="booking-reason" className="block text-sm font-medium text-slate-700 mb-1.5">
                  General Visit Topic (Non-Medical Demo Note)
                </label>
                <input
                  id="booking-reason"
                  type="text"
                  required
                  minLength={VALIDATION_LIMITS.REASON_MIN}
                  maxLength={VALIDATION_LIMITS.REASON_MAX}
                  value={reasonForVisit}
                  onChange={(e) => setReasonForVisit(e.target.value)}
                  placeholder="e.g., Routine annual wellness checkup"
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
                <p className="mt-1 text-xs text-slate-500">
                  Portfolio Demo: Do not enter real symptoms, medical history, or sensitive personal data.
                </p>
              </div>

              {submitError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !selectedSlot}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{submitting ? 'Confirming...' : 'Confirm Appointment'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
