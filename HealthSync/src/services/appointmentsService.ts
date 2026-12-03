import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  Appointment,
  buildSlotKey,
  CLINIC_TIME_SLOTS,
  Doctor,
  TimeSlot,
  VALIDATION_LIMITS,
  VisitType,
} from '../types/healthsync';

export function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMaxBookingDateString(daysAhead = 60): string {
  const target = new Date();
  target.setDate(target.getDate() + daysAhead);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidCalendarDateString(dateStr: string): boolean {
  if (!VALIDATION_LIMITS.DATE_PATTERN.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}

export function subscribePatientAppointments(
  patientId: string,
  onUpdate: (appointments: Appointment[]) => void,
  onError: (err: Error) => void
): () => void {
  const appointmentsPath = 'appointments';
  const q = query(collection(db, appointmentsPath), where('patientId', '==', patientId));

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as Appointment);
      items.sort((a, b) => {
        const dateCmp = a.appointmentDate.localeCompare(b.appointmentDate);
        if (dateCmp !== 0) {
          return dateCmp;
        }
        return a.timeSlot.localeCompare(b.timeSlot);
      });
      onUpdate(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, appointmentsPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchReservedSlotsForDoctorDate(
  doctorId: Doctor['id'],
  appointmentDate: string
): Promise<Set<TimeSlot>> {
  if (!isValidCalendarDateString(appointmentDate)) {
    return new Set();
  }

  const checks = await Promise.all(
    CLINIC_TIME_SLOTS.map(async (slot) => {
      const slotKey = buildSlotKey(doctorId, appointmentDate, slot);
      const slotPath = `bookedSlots/${slotKey}`;
      try {
        const snap = await getDoc(doc(db, 'bookedSlots', slotKey));
        return snap.exists() ? slot : null;
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, slotPath);
      }
    })
  );

  const reserved = new Set<TimeSlot>();
  for (const slot of checks) {
    if (slot) {
      reserved.add(slot);
    }
  }
  return reserved;
}

export async function bookAppointmentAtomic(params: {
  patientId: string;
  patientName: string;
  patientEmail: string;
  doctor: Doctor;
  appointmentDate: string;
  timeSlot: TimeSlot;
  visitType: VisitType;
  reasonForVisit: string;
}): Promise<string> {
  const trimmedName = params.patientName.trim();
  const trimmedEmail = params.patientEmail.trim();
  const trimmedReason = params.reasonForVisit.trim();

  if (
    trimmedName.length < VALIDATION_LIMITS.FULL_NAME_MIN ||
    trimmedName.length > VALIDATION_LIMITS.FULL_NAME_MAX
  ) {
    throw new Error('Patient name must be between 2 and 80 characters.');
  }
  if (!VALIDATION_LIMITS.EMAIL_PATTERN.test(trimmedEmail)) {
    throw new Error('A valid patient email is required.');
  }
  if (!isValidCalendarDateString(params.appointmentDate)) {
    throw new Error('Please choose a valid appointment date.');
  }
  if (params.appointmentDate < getTodayDateString()) {
    throw new Error('Appointment date cannot be in the past.');
  }
  if (params.appointmentDate > getMaxBookingDateString(60)) {
    throw new Error('Appointments can only be scheduled up to 60 days in advance.');
  }
  if (
    trimmedReason.length < VALIDATION_LIMITS.REASON_MIN ||
    trimmedReason.length > VALIDATION_LIMITS.REASON_MAX
  ) {
    throw new Error(
      `Visit topic must be between ${VALIDATION_LIMITS.REASON_MIN} and ${VALIDATION_LIMITS.REASON_MAX} characters.`
    );
  }

  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.patientId) {
    throw new Error('Authentication session mismatch. Please sign in again.');
  }
  if (!currentUser.email || currentUser.email !== trimmedEmail) {
    throw new Error('Patient email must match your authenticated Firebase account.');
  }

  // Server-side Firebase ID token verification & booking window enforcement
  const idToken = await currentUser.getIdToken();
  const validationResponse = await fetch('/api/appointments/validate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      patientName: trimmedName,
      doctorId: params.doctor.id,
      doctorName: params.doctor.name,
      specialization: params.doctor.specialization,
      appointmentDate: params.appointmentDate,
      timeSlot: params.timeSlot,
      visitType: params.visitType,
      reasonForVisit: trimmedReason,
      tzOffsetMinutes: new Date().getTimezoneOffset(),
    }),
  });

  if (!validationResponse.ok) {
    const errPayload = (await validationResponse.json().catch(() => ({}))) as { error?: string };
    throw new Error(errPayload.error || 'Server appointment validation failed.');
  }

  const slotKey = buildSlotKey(params.doctor.id, params.appointmentDate, params.timeSlot);
  const slotRef = doc(db, 'bookedSlots', slotKey);

  try {
    const existingSlot = await getDoc(slotRef);
    if (existingSlot.exists()) {
      throw new Error(
        `The ${params.timeSlot} slot on ${params.appointmentDate} is already reserved. Please choose another available time.`
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('already reserved')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, `bookedSlots/${slotKey}`);
  }

  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const appointmentId = `appt_${Date.now()}_${randomSuffix}`;
  const appointmentRef = doc(db, 'appointments', appointmentId);

  const batch = writeBatch(db);
  batch.set(appointmentRef, {
    id: appointmentId,
    patientId: currentUser.uid,
    patientName: trimmedName,
    patientEmail: currentUser.email,
    doctorId: params.doctor.id,
    doctorName: params.doctor.name,
    specialization: params.doctor.specialization,
    clinicLocation: params.doctor.clinicLocation,
    appointmentDate: params.appointmentDate,
    timeSlot: params.timeSlot,
    slotKey,
    visitType: params.visitType,
    reasonForVisit: trimmedReason,
    status: 'upcoming',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(slotRef, {
    slotKey,
    doctorId: params.doctor.id,
    appointmentDate: params.appointmentDate,
    timeSlot: params.timeSlot,
    appointmentId,
    patientId: currentUser.uid,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return appointmentId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `appointments/${appointmentId}`);
  }
}

export async function updateAppointmentStatusAtomic(
  appointment: Appointment,
  nextStatus: 'cancelled' | 'completed'
): Promise<void> {
  if (appointment.status !== 'upcoming') {
    throw new Error('Only upcoming appointments can be updated.');
  }

  const appointmentRef = doc(db, 'appointments', appointment.id);
  const slotRef = doc(db, 'bookedSlots', appointment.slotKey);

  const batch = writeBatch(db);
  batch.update(appointmentRef, {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  batch.delete(slotRef);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `appointments/${appointment.id}`);
  }
}
