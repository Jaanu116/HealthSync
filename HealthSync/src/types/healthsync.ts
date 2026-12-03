import { Timestamp } from 'firebase/firestore';

export type Specialization =
  | 'Cardiology'
  | 'Dermatology'
  | 'General Medicine'
  | 'Pediatrics'
  | 'Orthopedics';

export type DoctorId =
  | 'dr-vikram-sharma'
  | 'dr-sarah-jenkins'
  | 'dr-david-adebayo'
  | 'dr-priya-nair'
  | 'dr-samuel-chen';

export type ClinicId =
  | 'clinic-central-mg'
  | 'clinic-indiranagar-skin'
  | 'clinic-koramangala-family'
  | 'clinic-whitefield-ortho'
  | 'clinic-jayanagar-walkin'
  | 'clinic-hyd-madhapur'
  | 'clinic-hyd-banjara'
  | 'clinic-hyd-gachibowli'
  | 'clinic-hyd-secunderabad-walkin'
  | 'clinic-vad-alkapuri'
  | 'clinic-vad-akota'
  | 'clinic-vad-fatehgunj'
  | 'clinic-vad-manjalpur-walkin'
  | 'clinic-mum-andheri'
  | 'clinic-mum-bandra'
  | 'clinic-mum-powai'
  | 'clinic-mum-dadar-walkin'
  | 'clinic-del-cp'
  | 'clinic-del-karolbagh'
  | 'clinic-del-saket'
  | 'clinic-del-dwarka-walkin';

export type DemoCity = 'Bengaluru' | 'Hyderabad' | 'Vadodara' | 'Mumbai' | 'Delhi';

export type DistanceRadiusKm = 2 | 5 | 10 | 25;

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface Clinic {
  clinicId: ClinicId;
  clinicName: string;
  fullAddress: string;
  city: DemoCity | string;
  areaLabel: string;
  latitude: number;
  longitude: number;
  phoneNumber?: string;
  contactVerified: boolean;
  onlineBookingEnabled: boolean;
  isDemo: true;
  demoLabel?: 'Fictional Demo Profile';
  demoNote: string;
  walkInSummary?: string;
  doctorIds?: DoctorId[];
}

export interface NearbyClinicResult {
  clinic: Clinic;
  doctors: Doctor[];
  distanceKm: number;
}

export interface GeocodeResult {
  latitude: number;
  longitude: number;
  displayName: string;
  cached?: boolean;
}

export type TimeSlot =
  | '09:00 AM'
  | '09:30 AM'
  | '10:30 AM'
  | '11:30 AM'
  | '02:00 PM'
  | '03:00 PM'
  | '04:00 PM'
  | '04:30 PM';

export type VisitType = 'In-Person Clinic Visit' | 'Video Consultation (Demo)';
export type PreferredContact = 'Email' | 'Phone Call (Demo)' | 'SMS Reminder (Demo)';
export type AppointmentStatus = 'upcoming' | 'completed' | 'cancelled';

export const VALIDATION_LIMITS = {
  FULL_NAME_MIN: 2,
  FULL_NAME_MAX: 80,
  EMAIL_MIN: 5,
  EMAIL_MAX: 120,
  SCHEDULING_NOTE_MAX: 160,
  REASON_MIN: 3,
  REASON_MAX: 200,
  DATE_PATTERN: /^\d{4}-\d{2}-\d{2}$/,
  EMAIL_PATTERN: /^[^@\s]+@[^@\s]+\.[^@\s]+$/,
} as const;

export const CLINIC_TIME_SLOTS: TimeSlot[] = [
  '09:00 AM',
  '09:30 AM',
  '10:30 AM',
  '11:30 AM',
  '02:00 PM',
  '03:00 PM',
  '04:00 PM',
  '04:30 PM',
];

export const SPECIALIZATIONS: Specialization[] = [
  'Cardiology',
  'Dermatology',
  'General Medicine',
  'Pediatrics',
  'Orthopedics',
];

export const DISTANCE_RADII_KM: DistanceRadiusKm[] = [2, 5, 10, 25];

export function timeSlotToCode(slot: TimeSlot): string {
  const map: Record<TimeSlot, string> = {
    '09:00 AM': '0900am',
    '09:30 AM': '0930am',
    '10:30 AM': '1030am',
    '11:30 AM': '1130am',
    '02:00 PM': '0200pm',
    '03:00 PM': '0300pm',
    '04:00 PM': '0400pm',
    '04:30 PM': '0430pm',
  };
  return map[slot];
}

export function buildSlotKey(doctorId: DoctorId, date: string, timeSlot: TimeSlot): string {
  return `${doctorId}_${date}_${timeSlotToCode(timeSlot)}`;
}

export interface Doctor {
  id: DoctorId;
  clinicId: ClinicId;
  name: string;
  credentials: string;
  specialization: Specialization;
  department: string;
  clinicLocation: string;
  experienceYears: number;
  languages: string[];
  availableDays: string;
  defaultAvailableSlots: TimeSlot[];
  portraitUrl: string;
  bio: string;
}

export interface PatientProfile {
  uid: string;
  fullName: string;
  email: string;
  preferredContact: PreferredContact;
  schedulingNote?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Appointment {
  id: string;
  patientId: string;
  patientName: string;
  patientEmail: string;
  doctorId: DoctorId;
  doctorName: string;
  specialization: Specialization;
  clinicLocation: string;
  appointmentDate: string;
  timeSlot: TimeSlot;
  slotKey: string;
  visitType: VisitType;
  reasonForVisit: string;
  status: AppointmentStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export type AppView = 'landing' | 'doctors' | 'nearby' | 'dashboard' | 'auth';
