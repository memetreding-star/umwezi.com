import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Navbar } from './Header';
import { Footer, MobileBottomNav } from './Footer';
import { trackPageView } from '../../lib/services';

export function Layout() {
  const location = useLocation();

  React.useEffect(() => {
    trackPageView(location.pathname);
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-[#F4F7FC] flex flex-col overflow-x-clip">
      <Navbar />
      <main className="flex-grow pb-20 md:pb-0">
        <Outlet />
      </main>
      <Footer />
      <MobileBottomNav />
    </div>
  );
}
