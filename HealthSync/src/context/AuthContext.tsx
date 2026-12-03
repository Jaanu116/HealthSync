import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  PatientProfile,
  PreferredContact,
  VALIDATION_LIMITS,
} from '../types/healthsync';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  patientProfile: PatientProfile | null;
  profileLoading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<User | null>;
  savePatientProfile: (input: {
    fullName: string;
    preferredContact: PreferredContact;
    schedulingNote?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [patientProfile, setPatientProfile] = useState<PatientProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setPatientProfile(null);
        setProfileLoading(false);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      return;
    }

    setProfileLoading(true);
    const patientPath = `patients/${user.uid}`;
    const patientRef = doc(db, 'patients', user.uid);

    const unsubscribe = onSnapshot(
      patientRef,
      (snapshot) => {
        if (snapshot.exists()) {
          setPatientProfile(snapshot.data() as PatientProfile);
        } else {
          setPatientProfile(null);
        }
        setProfileLoading(false);
      },
      (error) => {
        setProfileLoading(false);
        handleFirestoreError(error, OperationType.GET, patientPath);
      }
    );

    return () => unsubscribe();
  }, [authReady, user]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Sign-in popup was closed before completing authentication.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Browser blocked the sign-in popup. Please allow popups for this site and try again.');
      } else {
        setAuthError('Unable to complete Google sign-in right now. Please try again.');
      }
      return null;
    }
  }, []);

  const savePatientProfile = useCallback(
    async (input: {
      fullName: string;
      preferredContact: PreferredContact;
      schedulingNote?: string;
    }) => {
      if (!user) {
        throw new Error('You must be signed in to save a patient profile.');
      }
      const trimmedName = input.fullName.trim();
      const trimmedNote = (input.schedulingNote ?? '').trim();
      const email = (user.email ?? '').trim();

      if (
        trimmedName.length < VALIDATION_LIMITS.FULL_NAME_MIN ||
        trimmedName.length > VALIDATION_LIMITS.FULL_NAME_MAX
      ) {
        throw new Error(
          `Full name must be between ${VALIDATION_LIMITS.FULL_NAME_MIN} and ${VALIDATION_LIMITS.FULL_NAME_MAX} characters.`
        );
      }
      if (!VALIDATION_LIMITS.EMAIL_PATTERN.test(email)) {
        throw new Error('A verified account email is required to register your profile.');
      }
      if (trimmedNote.length > VALIDATION_LIMITS.SCHEDULING_NOTE_MAX) {
        throw new Error(
          `Scheduling note cannot exceed ${VALIDATION_LIMITS.SCHEDULING_NOTE_MAX} characters.`
        );
      }

      const patientPath = `patients/${user.uid}`;
      const patientRef = doc(db, 'patients', user.uid);

      try {
        if (!patientProfile) {
          const payload: Record<string, unknown> = {
            uid: user.uid,
            fullName: trimmedName,
            email,
            preferredContact: input.preferredContact,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (trimmedNote.length > 0) {
            payload.schedulingNote = trimmedNote;
          }
          await setDoc(patientRef, payload);
        } else {
          const updatePayload: Record<string, unknown> = {
            fullName: trimmedName,
            preferredContact: input.preferredContact,
            schedulingNote: trimmedNote,
            updatedAt: serverTimestamp(),
          };
          await updateDoc(patientRef, updatePayload);
        }
      } catch (error) {
        handleFirestoreError(
          error,
          patientProfile ? OperationType.UPDATE : OperationType.CREATE,
          patientPath
        );
      }
    },
    [user, patientProfile]
  );

  const logout = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        patientProfile,
        profileLoading,
        authError,
        clearAuthError,
        signInWithGoogle,
        savePatientProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
