import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  LogOut,
  MapPin,
  Plus,
  UserCog,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  getTodayDateString,
  subscribePatientAppointments,
  updateAppointmentStatusAtomic,
} from '../services/appointmentsService';
import { Appointment, AppView } from '../types/healthsync';
import { AuthGate } from './AuthGate';

interface PatientDashboardProps {
  onNavigate: (view: AppView) => void;
}

export const PatientDashboard: React.FC<PatientDashboardProps> = ({ onNavigate }) => {
  const { user, authReady, patientProfile, logout } = useAuth();

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'upcoming' | 'previous'>('upcoming');
  const [editingProfile, setEditingProfile] = useState(false);

  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!authReady || !user) {
      setAppointments([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(null);

    const unsubscribe = subscribePatientAppointments(
      user.uid,
      (items) => {
        setAppointments(items);
        setLoading(false);
      },
      (err) => {
        setLoadError(err.message);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [authReady, user]);

  const today = getTodayDateString();

  const { upcomingAppointments, previousAppointments, cancelledCount } = useMemo(() => {
    const upcoming: Appointment[] = [];
    const previous: Appointment[] = [];
    let cancelled = 0;

    for (const appt of appointments) {
      if (appt.status === 'cancelled') {
        cancelled += 1;
        previous.push(appt);
      } else if (appt.status === 'completed' || appt.appointmentDate < today) {
        previous.push(appt);
      } else {
        upcoming.push(appt);
      }
    }

    previous.sort((a, b) => b.appointmentDate.localeCompare(a.appointmentDate));
    return {
      upcomingAppointments: upcoming,
      previousAppointments: previous,
      cancelledCount: cancelled,
    };
  }, [appointments, today]);

  if (!authReady || !user) {
    return (
      <AuthGate
        title="Sign in to open your Patient Dashboard"
        subtitle="Your upcoming and previous clinic visits are protected by Firebase Authentication and scoped exclusively to your account."
      />
    );
  }

  const handleCancelAppointment = async (appt: Appointment) => {
    setActionBusyId(appt.id);
    setActionFeedback(null);
    try {
      await updateAppointmentStatusAtomic(appt, 'cancelled');
      setConfirmCancelId(null);
      setActionFeedback({
        type: 'success',
        message: `Cancelled your ${appt.timeSlot} visit with ${appt.doctorName} on ${appt.appointmentDate}. The slot is now released.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to cancel this appointment.',
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleMarkCompletedDemo = async (appt: Appointment) => {
    setActionBusyId(appt.id);
    setActionFeedback(null);
    try {
      await updateAppointmentStatusAtomic(appt, 'completed');
      setActionFeedback({
        type: 'success',
        message: `Marked visit with ${appt.doctorName} as completed and moved it to Previous Appointments.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to update appointment status.',
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const displayedList =
    activeTab === 'upcoming' ? upcomingAppointments : previousAppointments;

  const displayName = patientProfile?.fullName || user.displayName || 'Registered Patient';

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-12">
      {/* Patient Top Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 mb-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div>
            <p className="text-xs font-medium text-teal-700 mb-1">Protected Patient Portal</p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#0F2942] tracking-tight">
              Welcome, {displayName}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-600">
              <span>{user.email}</span>
              <span aria-hidden="true">·</span>
              <span>
                Reminder Channel: {patientProfile?.preferredContact || 'Email (Default)'}
              </span>
              {patientProfile?.schedulingNote && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Preference: {patientProfile.schedulingNote}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setEditingProfile((prev) => !prev)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:border-teal-600 hover:text-[#0F2942] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <UserCog className="w-4 h-4" />
              <span>{editingProfile ? 'Hide Profile Editor' : 'Profile Preferences'}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('doctors')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Book New Visit</span>
            </button>

            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-6 pt-6 border-t border-slate-100 grid grid-cols-3 gap-6">
          <div>
            <p className="text-2xl font-bold text-[#0F2942] tabular-nums">
              {upcomingAppointments.length}
            </p>
            <p className="text-xs sm:text-sm text-slate-600">Upcoming Visits</p>
          </div>
          <div>
            <p className="text-2xl font-bold text-teal-700 tabular-nums">
              {previousAppointments.length}
            </p>
            <p className="text-xs sm:text-sm text-slate-600">Previous & Cancelled</p>
          </div>
          <div>
            <p className="text-2xl font-bold text-slate-700 tabular-nums">{cancelledCount}</p>
            <p className="text-xs sm:text-sm text-slate-600">Cancelled Slots Released</p>
          </div>
        </div>
      </div>

      {/* Inline Profile Registration / Editor */}
      {editingProfile && (
        <div className="mb-8">
          <AuthGate
            showProfileFormWhenSignedIn={true}
            onAuthSuccess={() => setEditingProfile(false)}
          />
        </div>
      )}

      {/* Action Feedback Banner */}
      {actionFeedback && (
        <div
          role={actionFeedback.type === 'error' ? 'alert' : 'status'}
          className={`mb-6 p-4 rounded-xl border flex items-start gap-3 text-sm ${
            actionFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {actionFeedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
          )}
          <span>{actionFeedback.message}</span>
        </div>
      )}

      {/* Segmented Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div
          role="tablist"
          aria-label="Appointment history filter"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'upcoming'}
            onClick={() => setActiveTab('upcoming')}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
              activeTab === 'upcoming'
                ? 'bg-white text-[#0F2942] shadow-sm'
                : 'text-slate-600 hover:text-[#0F2942]'
            }`}
          >
            Upcoming ({upcomingAppointments.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'previous'}
            onClick={() => setActiveTab('previous')}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
              activeTab === 'previous'
                ? 'bg-white text-[#0F2942] shadow-sm'
                : 'text-slate-600 hover:text-[#0F2942]'
            }`}
          >
            Previous & Cancelled ({previousAppointments.length})
          </button>
        </div>

        <p className="text-xs text-slate-500">
          Live Firestore sync · Only your account can read or modify these appointments
        </p>
      </div>

      {/* Loading / Error / Empty / Populated States */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl bg-slate-100 border border-slate-200 animate-pulse"
            />
          ))}
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-rose-900 text-sm flex items-start gap-3"
        >
          <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold mb-1">Unable to load appointments</p>
            <p className="text-rose-800">{loadError}</p>
          </div>
        </div>
      ) : displayedList.length === 0 ? (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-12 text-center">
          <Calendar className="w-8 h-8 text-teal-700 mx-auto mb-3" />
          <h2 className="text-lg font-semibold text-[#0F2942] mb-1">
            {activeTab === 'upcoming'
              ? 'No upcoming appointments scheduled'
              : 'No previous or cancelled appointments yet'}
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-5">
            {activeTab === 'upcoming'
              ? 'Browse the demonstration specialist directory to pick a date and reserve an available clinic time slot.'
              : 'Completed demo visits, past-dated appointments, and cancelled bookings will appear here.'}
          </p>
          {activeTab === 'upcoming' && (
            <button
              type="button"
              onClick={() => onNavigate('doctors')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Find a Specialist</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {displayedList.map((appt) => {
            const isUpcoming = appt.status === 'upcoming' && appt.appointmentDate >= today;
            const isConfirmingCancel = confirmCancelId === appt.id;
            const isBusy = actionBusyId === appt.id;

            const statusDisplay =
              appt.status === 'cancelled'
                ? { label: 'Cancelled', icon: XCircle, colorClass: 'text-rose-700' }
                : appt.status === 'completed' || appt.appointmentDate < today
                  ? { label: 'Completed', icon: CheckCircle2, colorClass: 'text-slate-600' }
                  : { label: 'Confirmed Upcoming', icon: CheckCircle2, colorClass: 'text-teal-700' };

            const StatusIcon = statusDisplay.icon;

            return (
              <article
                key={appt.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className={`inline-flex items-center gap-1 font-semibold ${statusDisplay.colorClass}`}>
                      <StatusIcon className="w-3.5 h-3.5" />
                      {statusDisplay.label}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-medium text-slate-600">{appt.specialization}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono text-slate-500">{appt.id}</span>
                  </div>

                  <h3 className="text-lg font-bold text-[#0F2942]">{appt.doctorName}</h3>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700 tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-teal-700 shrink-0" />
                      {appt.appointmentDate}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-teal-700 shrink-0" />
                      {appt.timeSlot}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-teal-700 shrink-0" />
                      {appt.clinicLocation} · {appt.visitType}
                    </span>
                  </div>

                  <p className="text-sm text-slate-600 pt-1">
                    <span className="font-medium text-slate-700">Topic:</span> {appt.reasonForVisit}
                  </p>
                </div>

                {/* Actions for Upcoming Appointments */}
                {isUpcoming && (
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    {isConfirmingCancel ? (
                      <div className="flex flex-wrap items-center gap-2 bg-rose-50 border border-rose-200 rounded-lg p-2">
                        <span className="text-xs font-medium text-rose-900 px-2">
                          Cancel this visit?
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCancelAppointment(appt)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:opacity-60 rounded-md cursor-pointer"
                        >
                          {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Confirm Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmCancelId(null)}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                        >
                          Keep Visit
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleMarkCompletedDemo(appt)}
                          className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:border-teal-600 hover:text-[#0F2942] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Mark Completed (Demo)
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmCancelId(appt.id)}
                          className="px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Cancel Appointment
                        </button>
                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
