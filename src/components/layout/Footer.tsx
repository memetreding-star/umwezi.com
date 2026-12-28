import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Home,
  Newspaper,
  Briefcase,
  GraduationCap,
  MoreHorizontal,
} from 'lucide-react';
import { Facebook, Twitter, Linkedin, Youtube } from '../ui/SocialIcons';
import { PWAInstallButton } from '../ui/PWAInstallButton';
import { cn } from '@/src/lib/utils';
import { useSettings } from '@/src/lib/SettingsContext';
import { useLanguage } from '@/src/lib/LanguageContext';

export function Footer() {
  const { settings } = useSettings();
  const { t } = useLanguage();

  const rawBrand = (settings.websiteName || 'Umwezi').trim();
  const displayBrand = rawBrand.toUpperCase();

  const socialItems = [
    { href: settings.socialLinks?.facebook, Icon: Facebook, label: 'Facebook' },
    { href: settings.socialLinks?.twitter, Icon: Twitter, label: 'X' },
    { href: settings.socialLinks?.linkedin, Icon: Linkedin, label: 'LinkedIn' },
    { href: settings.socialLinks?.youtube, Icon: Youtube, label: 'YouTube' },
  ].filter((s) => Boolean(s.href && s.href.trim() && s.href.trim() !== '#'));

  return (
    <footer className="mt-auto bg-white border-t border-[#DCE5F2]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col md:flex-row items-center justify-between gap-4">
        {/* Left: Brand */}
        <NavLink to="/" className="flex items-center gap-2.5 shrink-0">
          <div className="w-8 h-8 bg-[#083D91] rounded-full flex items-center justify-center p-1 overflow-hidden">
            <img
              src={settings.logoUrl}
              alt={rawBrand}
              className="w-full h-full object-contain"
            />
          </div>
          <span className="text-base font-extrabold text-[#083D91] tracking-tight">
            {displayBrand}
          </span>
        </NavLink>

        {/* Middle: Clean Horizontal Links */}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs font-semibold text-slate-600">
          <NavLink to="/about" className="hover:text-[#083D91] transition-colors">
            {t('footer.aboutUs')}
          </NavLink>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <NavLink to="/contact" className="hover:text-[#083D91] transition-colors">
            Contact Us
          </NavLink>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <NavLink to="/privacy" className="hover:text-[#083D91] transition-colors">
            {t('footer.privacy')}
          </NavLink>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <NavLink to="/terms" className="hover:text-[#083D91] transition-colors">
            {t('footer.terms')}
          </NavLink>
          <span className="hidden sm:inline text-slate-300" aria-hidden="true">|</span>
          <div className="hidden sm:inline-flex">
            <PWAInstallButton variant="footer" />
          </div>
        </div>

        {/* Right: Social Icons + Copyright */}
        <div className="flex flex-wrap items-center justify-center gap-4 shrink-0">
          {socialItems.length > 0 && (
            <div className="flex items-center gap-2">
              {socialItems.map(({ href, Icon, label }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={label}
                  className="w-7 h-7 rounded-full bg-[#083D91] hover:bg-[#062E6E] text-white flex items-center justify-center transition-colors"
                >
                  <Icon size={13} />
                </a>
              ))}
            </div>
          )}
          <p className="text-xs text-slate-500 font-medium">
            © {new Date().getFullYear()} {displayBrand}. {t('footer.rights')}
          </p>
        </div>
      </div>
    </footer>
  );
}

export function MobileBottomNav() {
  const { t } = useLanguage();
  const [hiddenByDetailCta, setHiddenByDetailCta] = React.useState(false);

  React.useEffect(() => {
    const onToggle = (e: Event) => {
      const detail = (e as CustomEvent<{ hidden?: boolean }>).detail;
      setHiddenByDetailCta(Boolean(detail?.hidden));
    };
    window.addEventListener('toggle-mobile-bottom-nav', onToggle);
    return () => window.removeEventListener('toggle-mobile-bottom-nav', onToggle);
  }, []);

  if (hiddenByDetailCta) return null;

  return (
    <nav
      aria-label={t('nav.mobileBottomAria')}
      className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1 pt-1 pb-safe flex justify-around items-center z-50 md:hidden shadow-[0_-4px_20px_rgba(0,0,0,0.06)]"
    >
      {[
        { to: '/', icon: Home, label: t('nav.home'), end: true },
        { to: '/news', icon: Newspaper, label: t('nav.news'), end: false },
        { to: '/jobs', icon: Briefcase, label: t('nav.jobs'), end: false },
        { to: '/scholarships', icon: GraduationCap, label: t('nav.scholarships'), end: false },
      ].map((link) => (
        <NavLink
          key={link.to}
          to={link.to}
          end={link.end}
          className={({ isActive }) =>
            cn(
              'flex flex-col items-center justify-center gap-0.5 transition-all px-1.5 py-1.5 min-h-[44px] rounded-xl relative flex-1 min-w-0',
              isActive ? 'text-[#083D91]' : 'text-slate-500'
            )
          }
        >
          {({ isActive }) => (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  'absolute inset-x-1 inset-y-0.5 rounded-xl z-[-1] transition-all duration-200',
                  isActive ? 'bg-blue-50/90 opacity-100 scale-100' : 'opacity-0 scale-95'
                )}
              />
              <link.icon
                size={19}
                className={cn(
                  'transition-transform duration-200',
                  isActive && 'text-[#083D91] scale-105'
                )}
              />
              <span
                className={cn(
                  'text-[10px] font-bold tracking-tight truncate w-full text-center',
                  isActive ? 'text-[#083D91]' : 'text-slate-500'
                )}
              >
                {link.label}
              </span>
            </>
          )}
        </NavLink>
      ))}
      <button
        type="button"
        onClick={() => window.dispatchEvent(new CustomEvent('open-mobile-menu'))}
        className="flex flex-col items-center justify-center gap-0.5 text-slate-500 px-1.5 py-1.5 min-h-[44px] rounded-xl flex-1 active:scale-95 transition-transform"
        aria-label={t('nav.more')}
      >
        <MoreHorizontal size={19} />
        <span className="text-[10px] font-bold tracking-tight">{t('nav.more')}</span>
      </button>
    </nav>
  );
}
