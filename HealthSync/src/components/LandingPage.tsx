import React, { useState } from 'react';
import { ArrowRight, Building2, CalendarCheck, MapPin, ShieldAlert } from 'lucide-react';
import { AppView } from '../types/healthsync';
import { HERO_CLINIC_IMAGE } from '../data/doctors';
import { useAuth } from '../context/AuthContext';

interface LandingPageProps {
  onNavigate: (view: AppView, sectionId?: string) => void;
  onOpenAssistant: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onNavigate,
  onOpenAssistant,
}) => {
  const { user } = useAuth();
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  return (
    <div className="bg-white">
      {/* Portfolio Demonstration Notice Strip */}
      <div className="bg-slate-50 border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-teal-700 shrink-0" />
            <span>
              Academic Portfolio Demonstration · B.Tech CS (Artificial Intelligence) · Fictional specialists only — do not enter real medical records.
            </span>
          </div>
          <span className="text-slate-500 whitespace-nowrap">
            Not a clinical service · Not HIPAA compliant
          </span>
        </div>
      </div>

      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-16 lg:pt-16 lg:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          {/* Left Copy Column */}
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-sm font-medium text-teal-700 mb-3">
              Outpatient Appointment Scheduling Demo
            </p>
            <h1 className="text-[clamp(2.25rem,4vw,3.5rem)] font-bold tracking-tight text-[#0F2942] leading-[1.1] text-balance mb-5">
              Coordinate specialist clinic visits without scheduling friction.
            </h1>
            <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl mb-8">
              HealthSync demonstrates modern patient-facing appointment booking: browse fictional specialists by department, inspect live date and time-slot availability in Firestore, and manage visits from a protected patient portal.
            </p>

            <div className="flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={() => onNavigate('doctors')}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
              >
                Browse Doctors
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('nearby')}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 hover:border-teal-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
              >
                <MapPin className="w-4 h-4 text-teal-700" />
                Find Nearby Doctors
              </button>
              <button
                type="button"
                onClick={() => onNavigate(user ? 'dashboard' : 'auth')}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#0F2942] bg-white border border-slate-300 hover:border-teal-600 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {user ? 'Open Patient Dashboard' : 'Patient Registration & Login'}
              </button>
            </div>
          </div>

          {/* Right Media Column */}
          <div className="lg:col-span-6">
            <div className="h-full min-h-[280px] lg:min-h-[380px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
              {!heroImgFailed ? (
                <img
                  src={HERO_CLINIC_IMAGE}
                  alt="Modern outpatient clinic reception area with natural daylight and calm seating"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-slate-50 to-teal-50">
                  <Building2 className="w-10 h-10 text-teal-700 mb-3" />
                  <p className="text-base font-semibold text-[#0F2942]">
                    HealthSync Demonstration Clinic
                  </p>
                  <p className="text-sm text-slate-600 mt-1 max-w-xs">
                    Outpatient consultation rooms across five medical specialties.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Clinic Overview Strip */}
        <div className="mt-12 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-6">
          <div>
            <p className="text-2xl font-bold text-[#0F2942] tabular-nums">5 Cities</p>
            <p className="text-sm font-medium text-slate-700 mt-1">Demo Clinic Hubs</p>
            <p className="text-xs text-slate-500 mt-0.5">Bengaluru, Hyderabad, Vadodara, Mumbai, Delhi</p>
          </div>
          <div>
            <p className="text-2xl font-bold text-[#0F2942] tabular-nums">8</p>
            <p className="text-sm font-medium text-slate-700 mt-1">Daily Time Slots</p>
            <p className="text-xs text-slate-500 mt-0.5">09:00 AM through 04:30 PM</p>
          </div>
          <div>
            <p className="text-2xl font-bold text-teal-700 tabular-nums">Atomic</p>
            <p className="text-sm font-medium text-slate-700 mt-1">Slot Reservation</p>
            <p className="text-xs text-slate-500 mt-0.5">Firestore batch lock rules</p>
          </div>
          <div>
            <p className="text-2xl font-bold text-[#0F2942]">Non-Clinical</p>
            <p className="text-sm font-medium text-slate-700 mt-1">AI Scheduling Guide</p>
            <p className="text-xs text-slate-500 mt-0.5">Navigation help only</p>
          </div>
        </div>
      </section>

      {/* Capabilities Section (Asymmetric 2x2 Layout) */}
      <section className="bg-slate-50 border-y border-slate-200 py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <p className="text-sm font-medium text-teal-700 mb-2">Platform Capabilities</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F2942] text-balance">
              Built end-to-end with verified Firebase persistence and strict access boundaries.
            </h2>
          </div>

          {/* Prominent Nearby Doctors Discovery Card */}
          <div className="mb-6 bg-white border border-teal-200 rounded-xl p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="max-w-2xl">
              <p className="text-xs font-mono font-medium text-teal-700 mb-2">
                Multi-City Location Discovery · Interactive OpenStreetMap
              </p>
              <h3 className="text-xl sm:text-2xl font-bold text-[#0F2942] mb-2">
                Find nearby demonstration clinics across Indian cities
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Explore fictional demonstration clinics across Bengaluru, Hyderabad, Vadodara, Mumbai, and Delhi using your optional browser location or a manual city, area, or PIN code search. Filter by specialty, 2–25 km straight-line radius, and online booking availability sorted nearest first.
              </p>
            </div>
            <div className="shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('nearby')}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <MapPin className="w-4 h-4 text-teal-300" />
                <span>Open Nearby Doctors</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-7">
              <p className="text-xs font-mono font-medium text-teal-700 mb-3">01 · Specialist Discovery</p>
              <h3 className="text-xl font-semibold text-[#0F2942] mb-2">
                Search and filter fictional specialists in real time
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed mb-5">
                Filter across Cardiology, Dermatology, General Medicine, Pediatrics, and Orthopedics, or search by doctor name, clinic wing, and consultation language before opening the slot scheduler.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('doctors')}
                className="text-sm font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                Explore the doctor directory
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-7">
              <p className="text-xs font-mono font-medium text-teal-700 mb-3">02 · Slot Integrity</p>
              <h3 className="text-xl font-semibold text-[#0F2942] mb-2">
                Conflict-free date and time-slot booking
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Each confirmed booking writes both a patient-owned appointment document and a non-PII slot lock in Firestore, preventing duplicate bookings for the same doctor, date, and hour.
              </p>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-7">
              <p className="text-xs font-mono font-medium text-teal-700 mb-3">03 · Protected Portal</p>
              <h3 className="text-xl font-semibold text-[#0F2942] mb-2">
                Patient dashboard & instant cancellation
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Authenticated patients view upcoming and previous visits scoped strictly to their Firebase Auth UID, and can cancel upcoming slots to release them immediately.
              </p>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-7">
              <p className="text-xs font-mono font-medium text-teal-700 mb-3">04 · AI Scheduling Assistant</p>
              <h3 className="text-xl font-semibold text-[#0F2942] mb-2">
                Guided booking support powered by Gemini
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed mb-5">
                Need help finding which fictional department handles general checkups or how to cancel an appointment? Ask the server-backed Gemini assistant—strictly configured to never diagnose conditions or suggest medication.
              </p>
              <button
                type="button"
                onClick={onOpenAssistant}
                className="text-sm font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                Ask the scheduling assistant
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works Section */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12">
          <div className="max-w-xl">
            <p className="text-sm font-medium text-teal-700 mb-2">How It Works</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F2942]">
              Four steps from sign-in to confirmed visit
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('doctors')}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#0F2942] hover:text-teal-700 cursor-pointer whitespace-nowrap"
          >
            <CalendarCheck className="w-4 h-4 text-teal-700" />
            Start booking now
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 border-t border-slate-200 pt-10">
          <div>
            <p className="text-sm font-mono font-semibold text-teal-700 mb-2 tabular-nums">01</p>
            <h3 className="text-base font-semibold text-[#0F2942] mb-2">Sign In & Register</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Authenticate securely with Google via Firebase Auth and save your non-medical contact preferences.
            </p>
          </div>
          <div>
            <p className="text-sm font-mono font-semibold text-teal-700 mb-2 tabular-nums">02</p>
            <h3 className="text-base font-semibold text-[#0F2942] mb-2">Choose a Specialist</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Browse the fictional doctor directory and filter by specialization to compare availability.
            </p>
          </div>
          <div>
            <p className="text-sm font-mono font-semibold text-teal-700 mb-2 tabular-nums">03</p>
            <h3 className="text-base font-semibold text-[#0F2942] mb-2">Select Date & Slot</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Pick an upcoming clinic date, choose an open time slot, and confirm your visit format.
            </p>
          </div>
          <div>
            <p className="text-sm font-mono font-semibold text-teal-700 mb-2 tabular-nums">04</p>
            <h3 className="text-base font-semibold text-[#0F2942] mb-2">Track or Cancel</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Review upcoming and previous visits in your Patient Dashboard and cancel anytime to free the slot.
            </p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[#0F2942] text-slate-300 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-8 border-b border-slate-700/70">
            <div className="md:col-span-6">
              <p className="text-lg font-bold text-white tracking-tight mb-3">HealthSync</p>
              <p className="text-sm text-slate-300 leading-relaxed max-w-md">
                A full-stack portfolio demonstration project built for a final-year B.Tech Computer Science (Artificial Intelligence) student showcasing React, Node.js, Firebase Auth, Firestore security rules, and Gemini API integration.
              </p>
            </div>

            <div className="md:col-span-3">
              <p className="text-sm font-semibold text-white mb-3">Navigation</p>
              <ul className="space-y-2 text-sm">
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('landing')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    Overview
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('doctors')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    Doctor Directory
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('nearby')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    Nearby Doctors
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('dashboard')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    Patient Dashboard
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onOpenAssistant}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    Scheduling Assistant
                  </button>
                </li>
              </ul>
            </div>

            <div className="md:col-span-3">
              <p className="text-sm font-semibold text-white mb-3">Demonstration Notice</p>
              <p className="text-xs text-slate-300 leading-relaxed">
                All doctors, clinic suites, and schedules are fictional demonstration data. This app is not a medical provider, does not claim HIPAA compliance, and does not store real medical records.
              </p>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
            <p>© {new Date().getFullYear()} HealthSync Portfolio Demonstration. Fictional clinic data only.</p>
            <p>Powered by React · Express · Firebase · Gemini API</p>
          </div>
        </div>
      </footer>
    </div>
  );
};
