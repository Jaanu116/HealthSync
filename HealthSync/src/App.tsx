import React, { useState, useCallback } from 'react';
import { AuthProvider } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { LandingPage } from './components/LandingPage';
import { DoctorDirectory } from './components/DoctorDirectory';
import { NearbyDoctorsPage } from './components/NearbyDoctorsPage';
import { BookingModal } from './components/BookingModal';
import { PatientDashboard } from './components/PatientDashboard';
import { AuthGate } from './components/AuthGate';
import { AiAssistantWidget } from './components/AiAssistantWidget';
import { AppView, Clinic, Doctor } from './types/healthsync';

export default function App() {
  const [currentView, setCurrentView] = useState<AppView>('landing');
  const [selectedBooking, setSelectedBooking] = useState<{
    doctor: Doctor;
    clinic?: Clinic;
  } | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);

  const handleNavigate = useCallback((view: AppView, sectionId?: string) => {
    setCurrentView(view);
    if (sectionId) {
      setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth' });
        }
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleBookingSuccess = useCallback(() => {
    setSelectedBooking(null);
    handleNavigate('dashboard');
  }, [handleNavigate]);

  return (
    <ErrorBoundary>
      <AuthProvider>
        <div className="min-h-screen flex flex-col bg-white text-slate-900">
          <Navbar currentView={currentView} onNavigate={handleNavigate} />

          <main className="flex-1">
            {currentView === 'landing' && (
              <LandingPage
                onNavigate={handleNavigate}
                onOpenAssistant={() => setAssistantOpen(true)}
              />
            )}

            {currentView === 'doctors' && (
              <DoctorDirectory onSelectDoctor={(doc) => setSelectedBooking({ doctor: doc })} />
            )}

            {currentView === 'nearby' && (
              <NearbyDoctorsPage
                onSelectDoctor={(doc, clinic) => setSelectedBooking({ doctor: doc, clinic })}
              />
            )}

            {currentView === 'dashboard' && (
              <PatientDashboard onNavigate={handleNavigate} />
            )}

            {currentView === 'auth' && (
              <AuthGate onAuthSuccess={() => handleNavigate('dashboard')} />
            )}
          </main>

          <BookingModal
            doctor={selectedBooking?.doctor ?? null}
            clinicOverride={selectedBooking?.clinic ?? null}
            onClose={() => setSelectedBooking(null)}
            onBookingSuccess={handleBookingSuccess}
          />

          <AiAssistantWidget
            isOpen={assistantOpen}
            onToggle={setAssistantOpen}
          />
        </div>
      </AuthProvider>
    </ErrorBoundary>
  );
}
