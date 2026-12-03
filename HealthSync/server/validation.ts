import type { VerifiedFirebaseUser } from './firebaseAuth.ts';

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface CanonicalDoctorSpec {
  id: string;
  name: string;
  specialization: string;
  clinicLocation: string;
}

export const DOCTOR_CATALOG: Record<string, CanonicalDoctorSpec> = {
  'dr-vikram-sharma': {
    id: 'dr-vikram-sharma',
    name: 'Dr. Vikram Sharma',
    specialization: 'Cardiology',
    clinicLocation: 'Wing A · Suite 204',
  },
  'dr-sarah-jenkins': {
    id: 'dr-sarah-jenkins',
    name: 'Dr. Sarah Jenkins',
    specialization: 'Dermatology',
    clinicLocation: 'Wing B · Suite 112',
  },
  'dr-david-adebayo': {
    id: 'dr-david-adebayo',
    name: 'Dr. David Adebayo',
    specialization: 'General Medicine',
    clinicLocation: 'Wing A · Suite 105',
  },
  'dr-priya-nair': {
    id: 'dr-priya-nair',
    name: 'Dr. Priya Nair',
    specialization: 'Pediatrics',
    clinicLocation: 'Wing C · Suite 301',
  },
  'dr-samuel-chen': {
    id: 'dr-samuel-chen',
    name: 'Dr. Samuel Chen',
    specialization: 'Orthopedics',
    clinicLocation: 'Wing B · Suite 218',
  },
};

export const TIME_SLOT_CODES: Record<string, string> = {
  '09:00 AM': '0900am',
  '09:30 AM': '0930am',
  '10:30 AM': '1030am',
  '11:30 AM': '1130am',
  '02:00 PM': '0200pm',
  '03:00 PM': '0300pm',
  '04:00 PM': '0400pm',
  '04:30 PM': '0430pm',
};

export const VALID_VISIT_TYPES = new Set([
  'In-Person Clinic Visit',
  'Video Consultation (Demo)',
]);

export function validateChatPayload(
  rawBody: unknown
): { ok: true; message: string; history: ChatHistoryTurn[] } | { ok: false; error: string } {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const body = rawBody as { message?: unknown; history?: unknown };

  if (typeof body.message !== 'string') {
    return { ok: false, error: 'Please enter a message before sending.' };
  }

  const trimmedMessage = body.message.trim();
  if (trimmedMessage.length === 0) {
    return { ok: false, error: 'Please enter a message before sending.' };
  }
  if (trimmedMessage.length > 600) {
    return { ok: false, error: 'Message must be 600 characters or fewer.' };
  }

  if (body.history !== undefined && !Array.isArray(body.history)) {
    return { ok: false, error: 'Conversation history must be an array.' };
  }

  const rawHistory = Array.isArray(body.history) ? body.history : [];
  if (rawHistory.length > 24) {
    return { ok: false, error: 'Conversation history exceeds maximum allowed turns.' };
  }

  const sanitizedHistory: ChatHistoryTurn[] = [];
  for (const item of rawHistory.slice(-8)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'Each history entry must be an object.' };
    }
    const turn = item as { role?: unknown; text?: unknown };
    if (turn.role !== 'user' && turn.role !== 'assistant') {
      return { ok: false, error: 'Invalid conversation history role.' };
    }
    if (typeof turn.text !== 'string' || turn.text.trim().length === 0 || turn.text.trim().length > 600) {
      return { ok: false, error: 'Each conversation history message must be 1 to 600 characters.' };
    }
    sanitizedHistory.push({
      role: turn.role,
      text: turn.text.trim(),
    });
  }

  return { ok: true, message: trimmedMessage, history: sanitizedHistory };
}

export function isValidCalendarDateString(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [yStr, mStr, dStr] = dateStr.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function formatServerDateWithOffset(nowMs: number, tzOffsetMinutes: number): string {
  const clampedOffset = Math.max(-720, Math.min(840, Math.trunc(tzOffsetMinutes)));
  const localMs = nowMs - clampedOffset * 60_000;
  const dt = new Date(localMs);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function validateAppointmentPayload(
  rawBody: unknown,
  authUser: VerifiedFirebaseUser,
  nowMs = Date.now()
):
  | {
      ok: true;
      validated: {
        patientId: string;
        patientEmail: string;
        patientName: string;
        doctor: CanonicalDoctorSpec;
        appointmentDate: string;
        timeSlot: string;
        slotKey: string;
        visitType: string;
        reasonForVisit: string;
      };
    }
  | { ok: false; status: number; error: string } {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
  }

  const body = rawBody as Record<string, unknown>;

  // Never trust client-supplied UID or email if it differs from verified Firebase token
  if (typeof body.patientId === 'string' && body.patientId !== authUser.uid) {
    return { ok: false, status: 403, error: 'Patient UID does not match authenticated user.' };
  }
  if (typeof body.patientEmail === 'string' && body.patientEmail !== authUser.email) {
    return { ok: false, status: 403, error: 'Patient email does not match authenticated Firebase account.' };
  }

  const patientName = typeof body.patientName === 'string' ? body.patientName.trim() : '';
  if (patientName.length < 2 || patientName.length > 80) {
    return { ok: false, status: 400, error: 'Patient name must be between 2 and 80 characters.' };
  }

  const doctorId = typeof body.doctorId === 'string' ? body.doctorId : '';
  const doctor = DOCTOR_CATALOG[doctorId];
  if (!doctor) {
    return { ok: false, status: 400, error: 'Selected specialist does not exist.' };
  }

  if (typeof body.specialization === 'string' && body.specialization !== doctor.specialization) {
    return { ok: false, status: 400, error: 'Specialization does not match the selected doctor.' };
  }
  if (typeof body.doctorName === 'string' && body.doctorName !== doctor.name) {
    return { ok: false, status: 400, error: 'Doctor name does not match the selected doctor.' };
  }

  const appointmentDate = typeof body.appointmentDate === 'string' ? body.appointmentDate.trim() : '';
  if (!isValidCalendarDateString(appointmentDate)) {
    return { ok: false, status: 400, error: 'Please select a valid calendar date (YYYY-MM-DD).' };
  }

  const tzOffsetMinutes =
    typeof body.tzOffsetMinutes === 'number' && Number.isFinite(body.tzOffsetMinutes)
      ? body.tzOffsetMinutes
      : 0;
  const serverToday = formatServerDateWithOffset(nowMs, tzOffsetMinutes);
  const maxAllowedDate = addDaysToDateString(serverToday, 60);

  if (appointmentDate < serverToday) {
    return { ok: false, status: 400, error: 'Appointment date cannot be in the past.' };
  }
  if (appointmentDate > maxAllowedDate) {
    return {
      ok: false,
      status: 400,
      error: 'Appointments can only be scheduled up to 60 days in advance.',
    };
  }

  const timeSlot = typeof body.timeSlot === 'string' ? body.timeSlot : '';
  const slotCode = TIME_SLOT_CODES[timeSlot];
  if (!slotCode) {
    return { ok: false, status: 400, error: 'Selected time slot is invalid.' };
  }

  const visitType = typeof body.visitType === 'string' ? body.visitType : '';
  if (!VALID_VISIT_TYPES.has(visitType)) {
    return { ok: false, status: 400, error: 'Selected visit type is invalid.' };
  }

  const reasonForVisit = typeof body.reasonForVisit === 'string' ? body.reasonForVisit.trim() : '';
  if (reasonForVisit.length < 3 || reasonForVisit.length > 200) {
    return {
      ok: false,
      status: 400,
      error: 'Visit topic must be between 3 and 200 characters.',
    };
  }

  return {
    ok: true,
    validated: {
      patientId: authUser.uid,
      patientEmail: authUser.email,
      patientName,
      doctor,
      appointmentDate,
      timeSlot,
      slotKey: `${doctor.id}_${appointmentDate}_${slotCode}`,
      visitType,
      reasonForVisit,
    },
  };
}

export interface ValidatedGeocodePayload {
  latitude: number;
  longitude: number;
  displayName: string;
}

export function validateGeocodeQuery(
  rawQuery: unknown
): { ok: true; query: string } | { ok: false; error: string } {
  if (typeof rawQuery !== 'string') {
    return { ok: false, error: 'Please enter a city, area, or PIN code.' };
  }
  const trimmed = rawQuery.trim();
  if (trimmed.length < 2) {
    return { ok: false, error: 'Location search must be at least 2 characters.' };
  }
  if (trimmed.length > 120) {
    return { ok: false, error: 'Location search must be 120 characters or fewer.' };
  }
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return { ok: false, error: 'Location query contains invalid characters.' };
  }
  return { ok: true, query: trimmed };
}

export function validateNominatimResponse(
  rawPayload: unknown
): { ok: true; result: ValidatedGeocodePayload } | { ok: false; status: number; error: string } {
  if (!Array.isArray(rawPayload)) {
    return { ok: false, status: 502, error: 'Unexpected response format from geocoding provider.' };
  }
  if (rawPayload.length === 0) {
    return {
      ok: false,
      status: 404,
      error: 'No matching city, area, or PIN code was found. Please check your spelling or try a nearby area.',
    };
  }

  const first = rawPayload[0];
  if (!first || typeof first !== 'object' || Array.isArray(first)) {
    return { ok: false, status: 502, error: 'Invalid location entry returned by geocoding provider.' };
  }

  const item = first as { lat?: unknown; lon?: unknown; display_name?: unknown };
  const latitude = typeof item.lat === 'string' || typeof item.lat === 'number' ? Number(item.lat) : NaN;
  const longitude = typeof item.lon === 'string' || typeof item.lon === 'number' ? Number(item.lon) : NaN;

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return { ok: false, status: 502, error: 'Geocoding provider returned out-of-range coordinates.' };
  }

  const displayName =
    typeof item.display_name === 'string' ? item.display_name.trim().slice(0, 240) : '';
  if (!displayName) {
    return { ok: false, status: 502, error: 'Geocoding provider returned an incomplete location label.' };
  }

  return {
    ok: true,
    result: {
      latitude,
      longitude,
      displayName,
    },
  };
}

