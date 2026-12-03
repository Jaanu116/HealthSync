import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { AppView } from '../types/healthsync';
import { useAuth } from '../context/AuthContext';

interface NavbarProps {
  currentView: AppView;
  onNavigate: (view: AppView, sectionId?: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ currentView, onNavigate }) => {
  const { user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLinkClick = (view: AppView, sectionId?: string) => {
    setMobileMenuOpen(false);
    onNavigate(view, sectionId);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => handleLinkClick('landing')}
          className="text-xl font-bold tracking-tight text-[#0F2942] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded"
        >
          HealthSync
        </button>

        {/* Zone 2: 4 clean single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => handleLinkClick('landing')}
            className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-[#0F2942] ${
              currentView === 'landing'
                ? 'text-[#0F2942] underline decoration-teal-600 decoration-2 underline-offset-8'
                : ''
            }`}
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => handleLinkClick('doctors')}
            className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-[#0F2942] ${
              currentView === 'doctors'
                ? 'text-[#0F2942] underline decoration-teal-600 decoration-2 underline-offset-8'
                : ''
            }`}
          >
            Find Doctors
          </button>
          <button
            type="button"
            onClick={() => handleLinkClick('nearby')}
            className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-[#0F2942] ${
              currentView === 'nearby'
                ? 'text-[#0F2942] underline decoration-teal-600 decoration-2 underline-offset-8'
                : ''
            }`}
          >
            Nearby Doctors
          </button>
          <button
            type="button"
            onClick={() => handleLinkClick('landing', 'how-it-works')}
            className="py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-[#0F2942]"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => handleLinkClick('dashboard')}
            className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-[#0F2942] ${
              currentView === 'dashboard'
                ? 'text-[#0F2942] underline decoration-teal-600 decoration-2 underline-offset-8'
                : ''
            }`}
          >
            Dashboard
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="hidden md:flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => handleLinkClick('dashboard')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
            >
              Patient Portal
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleLinkClick('auth')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
            >
              Patient Sign In
            </button>
          )}
        </div>

        {/* Mobile menu toggle */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="md:hidden p-2 text-slate-700 hover:text-[#0F2942] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-2">
          <button
            type="button"
            onClick={() => handleLinkClick('landing')}
            className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => handleLinkClick('doctors')}
            className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            Find Doctors
          </button>
          <button
            type="button"
            onClick={() => handleLinkClick('nearby')}
            className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            Nearby Doctors
          </button>
          <button
            type="button"
            onClick={() => handleLinkClick('landing', 'how-it-works')}
            className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => handleLinkClick('dashboard')}
            className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            Dashboard
          </button>
          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => handleLinkClick(user ? 'dashboard' : 'auth')}
              className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors cursor-pointer"
            >
              {user ? 'Open Patient Portal' : 'Patient Sign In'}
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
