import fs from 'fs';
import path from 'path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let testEnv: RulesTestEnvironment;

function formatDateOffset(daysOffset: number): string {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + daysOffset);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildValidAppointmentPayload(overrides: Record<string, unknown> = {}) {
  const appointmentDate =
    typeof overrides.appointmentDate === 'string'
      ? overrides.appointmentDate
      : formatDateOffset(5);
  const doctorId =
    typeof overrides.doctorId === 'string' ? overrides.doctorId : 'dr-vikram-sharma';
  const id = typeof overrides.id === 'string' ? overrides.id : 'appt_valid_1';
  const patientId =
    typeof overrides.patientId === 'string' ? overrides.patientId : 'user-a';
  const patientEmail =
    typeof overrides.patientEmail === 'string'
      ? overrides.patientEmail
      : 'a@example.com';
  const slotKey =
    typeof overrides.slotKey === 'string'
      ? overrides.slotKey
      : `${doctorId}_${appointmentDate}_0900am`;

  return {
    id,
    patientId,
    patientName: 'Alice Patient',
    patientEmail,
    doctorId,
    doctorName: 'Dr. Vikram Sharma',
    specialization: 'Cardiology',
    clinicLocation: 'Wing A · Suite 204',
    appointmentDate,
    timeSlot: '09:00 AM',
    slotKey,
    visitType: 'In-Person Clinic Visit',
    reasonForVisit: 'Routine annual checkup',
    status: 'upcoming',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function buildValidBookedSlotPayload(overrides: Record<string, unknown> = {}) {
  const appointmentDate =
    typeof overrides.appointmentDate === 'string'
      ? overrides.appointmentDate
      : formatDateOffset(5);
  const doctorId =
    typeof overrides.doctorId === 'string' ? overrides.doctorId : 'dr-vikram-sharma';
  const slotKey =
    typeof overrides.slotKey === 'string'
      ? overrides.slotKey
      : `${doctorId}_${appointmentDate}_0900am`;

  return {
    slotKey,
    doctorId,
    appointmentDate,
    timeSlot: '09:00 AM',
    appointmentId: 'appt_valid_1',
    patientId: 'user-a',
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

describe('HealthSync Firestore Security Rules', () => {
  beforeAll(async () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: 'healthsync-security-test',
      firestore: {
        rules,
        host: '127.0.0.1',
        port: 8080,
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  it('01. Unauthenticated read on appointments is denied', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, 'appointments', 'appt-1'),
        buildValidAppointmentPayload({
          id: 'appt-1',
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        })
      );
    });

    const unauthDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(unauthDb, 'appointments', 'appt-1')));
  });

  it('02. Unverified email user write on patients is denied', async () => {
    const unverifiedDb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: false,
      })
      .firestore();

    await assertFails(
      setDoc(doc(unverifiedDb, 'patients', 'user-a'), {
        uid: 'user-a',
        fullName: 'Alice Patient',
        email: 'a@example.com',
        preferredContact: 'Email',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('03. Identity spoofing on appointment create is denied', async () => {
    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    const date = formatDateOffset(5);
    const slotKey = `dr-vikram-sharma_${date}_0900am`;
    const batch = writeBatch(userADb);
    batch.set(
      doc(userADb, 'appointments', 'appt-spoof'),
      buildValidAppointmentPayload({
        id: 'appt-spoof',
        patientId: 'user-b',
        appointmentDate: date,
        slotKey,
      })
    );
    batch.set(
      doc(userADb, 'bookedSlots', slotKey),
      buildValidBookedSlotPayload({
        slotKey,
        appointmentDate: date,
        appointmentId: 'appt-spoof',
        patientId: 'user-b',
      })
    );

    await assertFails(batch.commit());
  });

  it('04. Cross-patient profile read is denied', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'patients', 'user-b'), {
        uid: 'user-b',
        fullName: 'Bob Patient',
        email: 'b@example.com',
        preferredContact: 'Email',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
    });

    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    await assertFails(getDoc(doc(userADb, 'patients', 'user-b')));
  });

  it('05. Unfiltered list on appointments is denied', async () => {
    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    await assertFails(getDocs(collection(userADb, 'appointments')));
    await assertFails(
      getDocs(query(collection(userADb, 'appointments'), where('patientId', '==', 'user-b')))
    );
  });

  it('06. Shadow field injection (isAdmin) on patient profile is denied', async () => {
    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    await assertFails(
      setDoc(doc(userADb, 'patients', 'user-a'), {
        uid: 'user-a',
        fullName: 'Alice Patient',
        email: 'a@example.com',
        preferredContact: 'Email',
        isAdmin: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('07. Orphaned bookedSlot without matching appointment is denied', async () => {
    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    const date = formatDateOffset(5);
    const slotKey = `dr-vikram-sharma_${date}_0900am`;
    await assertFails(
      setDoc(
        doc(userADb, 'bookedSlots', slotKey),
        buildValidBookedSlotPayload({
          slotKey,
          appointmentDate: date,
          appointmentId: 'appt-missing',
        })
      )
    );
  });

  it('08. Appointment create without atomic bookedSlot is denied', async () => {
    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    await assertFails(
      setDoc(
        doc(userADb, 'appointments', 'appt-no-lock'),
        buildValidAppointmentPayload({ id: 'appt-no-lock' })
      )
    );
  });

  it('09. Terminal state resurrection (cancelled -> upcoming) is denied', async () => {
    const date = formatDateOffset(5);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, 'appointments', 'appt-cancelled'),
        buildValidAppointmentPayload({
          id: 'appt-cancelled',
          appointmentDate: date,
          status: 'cancelled',
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        })
      );
    });

    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    await assertFails(
      updateDoc(doc(userADb, 'appointments', 'appt-cancelled'), {
        status: 'upcoming',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('10. Immutable field tampering (doctorId) during cancellation is denied', async () => {
    const date = formatDateOffset(5);
    const slotKey = `dr-vikram-sharma_${date}_0900am`;

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, 'appointments', 'appt-upcoming'),
        buildValidAppointmentPayload({
          id: 'appt-upcoming',
          appointmentDate: date,
          slotKey,
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        })
      );
      await setDoc(
        doc(db, 'bookedSlots', slotKey),
        buildValidBookedSlotPayload({
          slotKey,
          appointmentDate: date,
          appointmentId: 'appt-upcoming',
          createdAt: Timestamp.now(),
        })
      );
    });

    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    const batch = writeBatch(userADb);
    batch.update(doc(userADb, 'appointments', 'appt-upcoming'), {
      status: 'cancelled',
      doctorId: 'dr-sarah-jenkins',
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(userADb, 'bookedSlots', slotKey));

    await assertFails(batch.commit());
  });

  it('11. Oversized document ID or payload string is denied', async () => {
    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    const longId = 'a'.repeat(200);
    const date = formatDateOffset(5);
    const slotKey = `dr-vikram-sharma_${date}_0900am`;

    const batchLongId = writeBatch(userADb);
    batchLongId.set(
      doc(userADb, 'appointments', longId),
      buildValidAppointmentPayload({ id: longId, appointmentDate: date, slotKey })
    );
    batchLongId.set(
      doc(userADb, 'bookedSlots', slotKey),
      buildValidBookedSlotPayload({ slotKey, appointmentDate: date, appointmentId: longId })
    );
    await assertFails(batchLongId.commit());

    const batchLongReason = writeBatch(userADb);
    batchLongReason.set(
      doc(userADb, 'appointments', 'appt-long-reason'),
      buildValidAppointmentPayload({
        id: 'appt-long-reason',
        appointmentDate: date,
        slotKey,
        reasonForVisit: 'x'.repeat(250),
      })
    );
    batchLongReason.set(
      doc(userADb, 'bookedSlots', slotKey),
      buildValidBookedSlotPayload({
        slotKey,
        appointmentDate: date,
        appointmentId: 'appt-long-reason',
      })
    );
    await assertFails(batchLongReason.commit());
  });

  it('12. Client-spoofed createdAt timestamp is denied', async () => {
    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    await assertFails(
      setDoc(doc(userADb, 'patients', 'user-a'), {
        uid: 'user-a',
        fullName: 'Alice Patient',
        email: 'a@example.com',
        preferredContact: 'Email',
        createdAt: Timestamp.fromDate(new Date('2020-01-01T00:00:00Z')),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('13. Successful patient registration, read, and profile update', async () => {
    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    await assertSucceeds(
      setDoc(doc(userADb, 'patients', 'user-a'), {
        uid: 'user-a',
        fullName: 'Alice Patient',
        email: 'a@example.com',
        preferredContact: 'Email',
        schedulingNote: 'Morning visits preferred',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await assertSucceeds(getDoc(doc(userADb, 'patients', 'user-a')));

    await assertSucceeds(
      updateDoc(doc(userADb, 'patients', 'user-a'), {
        fullName: 'Alice P.',
        preferredContact: 'SMS Reminder (Demo)',
        schedulingNote: 'Afternoon also fine',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('14. Spoofed email mismatched with authenticated Firebase token is denied', async () => {
    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    await assertFails(
      setDoc(doc(userADb, 'patients', 'user-a'), {
        uid: 'user-a',
        fullName: 'Alice Patient',
        email: 'impersonator@example.com',
        preferredContact: 'Email',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    const date = formatDateOffset(5);
    const slotKey = `dr-vikram-sharma_${date}_0900am`;
    const batch = writeBatch(userADb);
    batch.set(
      doc(userADb, 'appointments', 'appt-email-spoof'),
      buildValidAppointmentPayload({
        id: 'appt-email-spoof',
        patientEmail: 'impersonator@example.com',
        appointmentDate: date,
        slotKey,
      })
    );
    batch.set(
      doc(userADb, 'bookedSlots', slotKey),
      buildValidBookedSlotPayload({
        slotKey,
        appointmentDate: date,
        appointmentId: 'appt-email-spoof',
      })
    );
    await assertFails(batch.commit());
  });

  it('15. Successful atomic appointment creation, owner query, double-booking block, cancellation, and slot release', async () => {
    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();
    const userBDb = testEnv
      .authenticatedContext('user-b', {
        email: 'b@example.com',
        email_verified: true,
      })
      .firestore();

    const date = formatDateOffset(7);
    const slotKey = `dr-vikram-sharma_${date}_1030am`;

    // User A books slot
    const bookBatchA = writeBatch(userADb);
    bookBatchA.set(
      doc(userADb, 'appointments', 'appt-user-a-1'),
      buildValidAppointmentPayload({
        id: 'appt-user-a-1',
        patientId: 'user-a',
        patientEmail: 'a@example.com',
        appointmentDate: date,
        timeSlot: '10:30 AM',
        slotKey,
      })
    );
    bookBatchA.set(
      doc(userADb, 'bookedSlots', slotKey),
      buildValidBookedSlotPayload({
        slotKey,
        appointmentDate: date,
        timeSlot: '10:30 AM',
        appointmentId: 'appt-user-a-1',
        patientId: 'user-a',
      })
    );
    await assertSucceeds(bookBatchA.commit());

    // Owner filtered list succeeds
    await assertSucceeds(
      getDocs(query(collection(userADb, 'appointments'), where('patientId', '==', 'user-a')))
    );

    // User B cannot reserve the same slot while User A holds it
    const bookBatchBConflict = writeBatch(userBDb);
    bookBatchBConflict.set(
      doc(userBDb, 'appointments', 'appt-user-b-1'),
      buildValidAppointmentPayload({
        id: 'appt-user-b-1',
        patientId: 'user-b',
        patientName: 'Bob Patient',
        patientEmail: 'b@example.com',
        appointmentDate: date,
        timeSlot: '10:30 AM',
        slotKey,
      })
    );
    bookBatchBConflict.set(
      doc(userBDb, 'bookedSlots', slotKey),
      buildValidBookedSlotPayload({
        slotKey,
        appointmentDate: date,
        timeSlot: '10:30 AM',
        appointmentId: 'appt-user-b-1',
        patientId: 'user-b',
      })
    );
    await assertFails(bookBatchBConflict.commit());

    // User A cancels and atomically releases the slot
    const cancelBatchA = writeBatch(userADb);
    cancelBatchA.update(doc(userADb, 'appointments', 'appt-user-a-1'), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
    cancelBatchA.delete(doc(userADb, 'bookedSlots', slotKey));
    await assertSucceeds(cancelBatchA.commit());

    // User B can now reserve the released slot
    const bookBatchBSuccess = writeBatch(userBDb);
    bookBatchBSuccess.set(
      doc(userBDb, 'appointments', 'appt-user-b-2'),
      buildValidAppointmentPayload({
        id: 'appt-user-b-2',
        patientId: 'user-b',
        patientName: 'Bob Patient',
        patientEmail: 'b@example.com',
        appointmentDate: date,
        timeSlot: '10:30 AM',
        slotKey,
      })
    );
    bookBatchBSuccess.set(
      doc(userBDb, 'bookedSlots', slotKey),
      buildValidBookedSlotPayload({
        slotKey,
        appointmentDate: date,
        timeSlot: '10:30 AM',
        appointmentId: 'appt-user-b-2',
        patientId: 'user-b',
      })
    );
    await assertSucceeds(bookBatchBSuccess.commit());
  });

  it('16. Past-date, out-of-window date, invalid calendar date, and doctor mismatch are denied', async () => {
    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    // Past date
    const pastDate = '2024-01-10';
    const pastSlot = `dr-vikram-sharma_${pastDate}_0900am`;
    const pastBatch = writeBatch(userADb);
    pastBatch.set(
      doc(userADb, 'appointments', 'appt-past'),
      buildValidAppointmentPayload({
        id: 'appt-past',
        appointmentDate: pastDate,
        slotKey: pastSlot,
      })
    );
    pastBatch.set(
      doc(userADb, 'bookedSlots', pastSlot),
      buildValidBookedSlotPayload({
        slotKey: pastSlot,
        appointmentDate: pastDate,
        appointmentId: 'appt-past',
      })
    );
    await assertFails(pastBatch.commit());

    // Beyond 60-day booking window (+120 days)
    const farDate = formatDateOffset(120);
    const farSlot = `dr-vikram-sharma_${farDate}_0900am`;
    const farBatch = writeBatch(userADb);
    farBatch.set(
      doc(userADb, 'appointments', 'appt-far'),
      buildValidAppointmentPayload({
        id: 'appt-far',
        appointmentDate: farDate,
        slotKey: farSlot,
      })
    );
    farBatch.set(
      doc(userADb, 'bookedSlots', farSlot),
      buildValidBookedSlotPayload({
        slotKey: farSlot,
        appointmentDate: farDate,
        appointmentId: 'appt-far',
      })
    );
    await assertFails(farBatch.commit());

    // Invalid calendar date (Feb 30)
    const badDate = '2027-02-30';
    const badSlot = `dr-vikram-sharma_${badDate}_0900am`;
    const badDateBatch = writeBatch(userADb);
    badDateBatch.set(
      doc(userADb, 'appointments', 'appt-bad-date'),
      buildValidAppointmentPayload({
        id: 'appt-bad-date',
        appointmentDate: badDate,
        slotKey: badSlot,
      })
    );
    badDateBatch.set(
      doc(userADb, 'bookedSlots', badSlot),
      buildValidBookedSlotPayload({
        slotKey: badSlot,
        appointmentDate: badDate,
        appointmentId: 'appt-bad-date',
      })
    );
    await assertFails(badDateBatch.commit());

    // Mismatched doctorId vs specialization
    const validDate = formatDateOffset(6);
    const validSlot = `dr-vikram-sharma_${validDate}_0900am`;
    const mismatchBatch = writeBatch(userADb);
    mismatchBatch.set(
      doc(userADb, 'appointments', 'appt-mismatch'),
      buildValidAppointmentPayload({
        id: 'appt-mismatch',
        appointmentDate: validDate,
        slotKey: validSlot,
        doctorId: 'dr-vikram-sharma',
        specialization: 'Pediatrics',
      })
    );
    mismatchBatch.set(
      doc(userADb, 'bookedSlots', validSlot),
      buildValidBookedSlotPayload({
        slotKey: validSlot,
        appointmentDate: validDate,
        appointmentId: 'appt-mismatch',
      })
    );
    await assertFails(mismatchBatch.commit());
  });

  it('17. Past-dated upcoming appointment can still be cancelled or completed and then becomes terminally locked', async () => {
    const pastDate = '2025-05-10';
    const slotKey = `dr-vikram-sharma_${pastDate}_0900am`;

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, 'appointments', 'appt-past-upcoming'),
        buildValidAppointmentPayload({
          id: 'appt-past-upcoming',
          appointmentDate: pastDate,
          slotKey,
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        })
      );
      await setDoc(
        doc(db, 'bookedSlots', slotKey),
        buildValidBookedSlotPayload({
          slotKey,
          appointmentDate: pastDate,
          appointmentId: 'appt-past-upcoming',
          createdAt: Timestamp.now(),
        })
      );
    });

    const userADb = testEnv
      .authenticatedContext('user-a', {
        email: 'a@example.com',
        email_verified: true,
      })
      .firestore();

    const completeBatch = writeBatch(userADb);
    completeBatch.update(doc(userADb, 'appointments', 'appt-past-upcoming'), {
      status: 'completed',
      updatedAt: serverTimestamp(),
    });
    completeBatch.delete(doc(userADb, 'bookedSlots', slotKey));
    await assertSucceeds(completeBatch.commit());

    // Terminal state lock: cannot modify a completed appointment
    await assertFails(
      updateDoc(doc(userADb, 'appointments', 'appt-past-upcoming'), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      })
    );
  });
});
