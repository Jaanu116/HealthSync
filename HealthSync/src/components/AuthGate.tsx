import React, { useState, useEffect } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Lock, LogIn, ShieldCheck, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PreferredContact, VALIDATION_LIMITS } from '../types/healthsync';

interface AuthGateProps {
  title?: string;
  subtitle?: string;
  onAuthSuccess?: () => void;
  showProfileFormWhenSignedIn?: boolean;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  title = 'Patient Sign In & Registration',
  subtitle = 'Sign in with Google via Firebase Authentication to book clinic slots and access your protected patient dashboard.',
  onAuthSuccess,
  showProfileFormWhenSignedIn = true,
}) => {
  const {
    user,
    authReady,
    patientProfile,
    profileLoading,
    authError,
    clearAuthError,
    signInWithGoogle,
    savePatientProfile,
  } = useAuth();

  const [signingIn, setSigningIn] = useState(false);
  const [fullName, setFullName] = useState('');
  const [preferredContact, setPreferredContact] = useState<PreferredContact>('Email');
  const [schedulingNote, setSchedulingNote] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);

  useEffect(() => {
    if (patientProfile) {
      setFullName(patientProfile.fullName);
      setPreferredContact(patientProfile.preferredContact);
      setSchedulingNote(patientProfile.schedulingNote ?? '');
    } else if (user) {
      setFullName(user.displayName ?? '');
    }
  }, [patientProfile, user]);

  const handleGoogleSignIn = async () => {
    clearAuthError();
    setSigningIn(true);
    try {
      const signedUser = await signInWithGoogle();
      if (signedUser && onAuthSuccess) {
        onAuthSuccess();
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSaved(false);
    setSavingProfile(true);
    try {
      await savePatientProfile({
        fullName,
        preferredContact,
        schedulingNote,
      });
      setProfileSaved(true);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save patient profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white border border-slate-200 rounded-xl p-8 text-center">
        <Loader2 className="w-6 h-6 text-teal-700 animate-spin mx-auto mb-3" />
        <p className="text-sm font-medium text-slate-700">Verifying authentication session...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-lg mx-auto my-10 px-4">
        <div className="bg-white border border-slate-200 rounded-xl p-8 shadow-sm">
          <div className="flex items-center gap-2.5 text-teal-700 text-xs font-medium mb-3">
            <Lock className="w-4 h-4 shrink-0" />
            <span>Protected Patient Access</span>
          </div>
          <h1 className="text-2xl font-bold text-[#0F2942] tracking-tight mb-2">{title}</h1>
          <p className="text-sm text-slate-600 leading-relaxed mb-6">{subtitle}</p>

          {authError && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={signingIn}
            className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <LogIn className="w-4 h-4" />
            )}
            <span>{signingIn ? 'Connecting to Google...' : 'Continue with Google'}</span>
          </button>

          <div className="mt-6 pt-5 border-t border-slate-100 space-y-2 text-xs text-slate-500">
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <span>
                New patients automatically register a profile on first sign-in. Returning patients sign straight into their appointment history.
              </span>
            </div>
            <p className="pl-6 text-slate-500">
              Portfolio Demo Notice: Do not enter real medical records or sensitive clinical information.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!showProfileFormWhenSignedIn) {
    return null;
  }

  return (
    <div className="max-w-xl mx-auto my-10 px-4">
      <div className="bg-white border border-slate-200 rounded-xl p-8 shadow-sm">
        <div className="flex items-center justify-between gap-4 mb-5 pb-4 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2 text-teal-700 text-xs font-medium mb-1">
              <UserCheck className="w-4 h-4" />
              <span>{patientProfile ? 'Registered Patient Profile' : 'Complete Patient Registration'}</span>
            </div>
            <h1 className="text-xl font-bold text-[#0F2942]">
              {patientProfile ? 'Update Scheduling Preferences' : 'Finish Your Demo Profile'}
            </h1>
          </div>
          <span className="text-xs text-slate-500 truncate max-w-[180px]">{user.email}</span>
        </div>

        {profileLoading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-sm text-slate-600">
            <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
            <span>Loading profile...</span>
          </div>
        ) : (
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div>
              <label htmlFor="patient-full-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                Patient Display Name
              </label>
              <input
                id="patient-full-name"
                type="text"
                required
                minLength={VALIDATION_LIMITS.FULL_NAME_MIN}
                maxLength={VALIDATION_LIMITS.FULL_NAME_MAX}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g., Jahnavi M."
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>

            <div>
              <label htmlFor="patient-contact-pref" className="block text-sm font-medium text-slate-700 mb-1.5">
                Preferred Demo Reminder Channel
              </label>
              <select
                id="patient-contact-pref"
                value={preferredContact}
                onChange={(e) => setPreferredContact(e.target.value as PreferredContact)}
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              >
                <option value="Email">Email</option>
                <option value="Phone Call (Demo)">Phone Call (Demo)</option>
                <option value="SMS Reminder (Demo)">SMS Reminder (Demo)</option>
              </select>
            </div>

            <div>
              <label htmlFor="patient-scheduling-note" className="block text-sm font-medium text-slate-700 mb-1.5">
                Scheduling Preference (Optional, Non-Medical)
              </label>
              <input
                id="patient-scheduling-note"
                type="text"
                maxLength={VALIDATION_LIMITS.SCHEDULING_NOTE_MAX}
                value={schedulingNote}
                onChange={(e) => setSchedulingNote(e.target.value)}
                placeholder="e.g., Morning appointments preferred"
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
              <p className="mt-1 text-xs text-slate-500">
                Please do not enter real medical diagnoses, medications, or sensitive records.
              </p>
            </div>

            {profileError && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{profileError}</span>
              </div>
            )}

            {profileSaved && (
              <div
                role="status"
                className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Patient profile saved to Firestore.</span>
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-end gap-3">
              {onAuthSuccess && (
                <button
                  type="button"
                  onClick={onAuthSuccess}
                  className="px-4 py-2.5 text-sm font-medium text-slate-700 hover:text-[#0F2942] border border-slate-300 rounded-lg cursor-pointer"
                >
                  Go to Dashboard
                </button>
              )}
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{patientProfile ? 'Save Changes' : 'Complete Registration'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
