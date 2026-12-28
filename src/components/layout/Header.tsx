import React from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Search, ChevronDown, MapPin, Calendar as CalendarIcon, X } from 'lucide-react';
import { Facebook, Twitter, Linkedin, Youtube } from '../ui/SocialIcons';
import { cn } from '@/src/lib/utils';
import { useSettings } from '@/src/lib/SettingsContext';
import { useLanguage } from '@/src/lib/LanguageContext';
import { translateSubCategory } from '@/src/lib/i18n';
import { fetchPublicPortalData, PUBLIC_DATA_UPDATED_EVENT } from '@/src/lib/publicData';
import { CategoryItem } from '@/src/types';

export function TopBar() {
  const { settings } = useSettings();
  const { language, formatToday, t } = useLanguage();
  const [dateLabel, setDateLabel] = React.useState(() => formatToday());

  React.useEffect(() => {
    setDateLabel(formatToday());
    const interval = setInterval(() => {
      setDateLabel(formatToday());
    }, 60_000);
    return () => clearInterval(interval);
  }, [language, formatToday]);

  const socialItems = [
    { href: settings.socialLinks?.facebook, Icon: Facebook, label: 'Facebook' },
    { href: settings.socialLinks?.twitter, Icon: Twitter, label: 'X' },
    { href: settings.socialLinks?.linkedin, Icon: Linkedin, label: 'LinkedIn' },
    { href: settings.socialLinks?.youtube, Icon: Youtube, label: 'YouTube' },
  ].filter((s) => Boolean(s.href && s.href.trim() && s.href.trim() !== '#'));

  return (
    <div className="bg-[#083D91] text-white py-2 px-4 hidden md:block border-b border-white/10">
      <div className="max-w-7xl mx-auto flex justify-between items-center text-xs gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <span className="font-medium flex items-center gap-1.5 whitespace-nowrap">
            <CalendarIcon size={12} className="text-teal-300" aria-hidden="true" />
            {dateLabel}
          </span>
          <span className="opacity-30">|</span>
          <span className="flex items-center gap-1 opacity-90 truncate">
            <MapPin size={12} className="text-teal-300 flex-shrink-0" aria-hidden="true" />
            {settings.address || t('common.kigaliRwanda')}
          </span>
        </div>
        <div className="flex items-center gap-4 flex-shrink-0">
          {socialItems.length > 0 && (
            <div className="flex items-center gap-3.5">
              {socialItems.map(({ href, Icon, label }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={label}
                  className="text-white/85 hover:text-[#14B8A6] transition-colors"
                >
                  <Icon size={14} />
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface SubLink {
  name: string;
  path: string;
}

interface NavItem {
  key: string;
  name: string;
  path: string;
  matchPrefix?: string;
  subLinks?: SubLink[];
}

function mergeDynamicSubLinks(
  base: SubLink[],
  dbCats: CategoryItem[],
  moduleName: CategoryItem['module'],
  routeBase: string,
  language: ReturnType<typeof useLanguage>['language']
): SubLink[] {
  const existingPaths = new Set(base.map((b) => b.path.toLowerCase()));
  const extras: SubLink[] = dbCats
    .filter((c) => c.module === moduleName)
    .map((c) => ({
      name: translateSubCategory(language, c.name),
      path: `${routeBase}/category/${c.slug}`,
    }))
    .filter((item) => !existingPaths.has(item.path.toLowerCase()));
  return [...base, ...extras];
}

import { useUserAuth } from '@/src/lib/UserAuthContext';
import { Bell, Bookmark, Briefcase, LogIn, LogOut, LayoutDashboard, User as UserIcon, UserPlus } from 'lucide-react';

export function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { settings } = useSettings();
  const { language, t } = useLanguage();
  const {
    user,
    profile,
    isStaff,
    savedCount,
    applicationsCount,
    unreadNotificationsCount,
    signOutUser,
  } = useUserAuth();
  const [isMenuOpen, setMenuOpen] = React.useState(false);
  const [isSearchOpen, setSearchOpen] = React.useState(false);
  const [isUserMenuOpen, setUserMenuOpen] = React.useState(false);
  const [searchInput, setSearchInput] = React.useState('');
  const [dbCategories, setDbCategories] = React.useState<CategoryItem[]>([]);
  const [expandedMobileKey, setExpandedMobileKey] = React.useState<string | null>(null);
  const userMenuRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const loadCategories = async () => {
      try {
        const data = await fetchPublicPortalData();
        setDbCategories(data.categories);
      } catch {
        // fallback cleanly to default sublinks
      }
    };
    loadCategories();
    const onUpdated = () => loadCategories();
    window.addEventListener(PUBLIC_DATA_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(PUBLIC_DATA_UPDATED_EVENT, onUpdated);
  }, []);

  React.useEffect(() => {
    const handleOpenMenu = () => setMenuOpen(true);
    window.addEventListener('open-mobile-menu', handleOpenMenu);
    return () => window.removeEventListener('open-mobile-menu', handleOpenMenu);
  }, []);

  React.useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const navLinks: NavItem[] = React.useMemo(() => {
    const baseSubLinks: Record<string, SubLink[]> = {
      News: [
        { name: t('sublink.allNews'), path: '/news' },
        { name: t('subcategory.business'), path: '/news/category/business' },
        { name: t('subcategory.economy'), path: '/news/category/economy' },
        { name: t('subcategory.technology'), path: '/news/category/technology' },
        { name: t('subcategory.international'), path: '/news/category/international' },
      ],
      Jobs: [
        { name: t('sublink.allJobs'), path: '/jobs' },
        { name: t('sublink.govJobs'), path: '/jobs/category/government' },
        { name: t('sublink.privateJobs'), path: '/jobs/category/private-sector' },
        { name: t('sublink.ngoJobs'), path: '/jobs/category/ngo' },
        { name: t('sublink.intlJobs'), path: '/jobs/category/international' },
        { name: t('sublink.remoteJobs'), path: '/jobs/category/remote-jobs' },
      ],
      Scholarships: [
        { name: t('sublink.allScholarships'), path: '/scholarships' },
        { name: t('sublink.localScholarships'), path: '/scholarships/category/local' },
        { name: t('sublink.intlScholarships'), path: '/scholarships/category/international' },
        { name: t('subcategory.undergraduate'), path: '/scholarships/category/undergraduate' },
        { name: t('subcategory.masters'), path: '/scholarships/category/masters' },
        { name: t('subcategory.phd'), path: '/scholarships/category/phd' },
      ],
      Tenders: [
        { name: t('sublink.allTenders'), path: '/tenders' },
        { name: t('sublink.govTenders'), path: '/tenders/category/government' },
        { name: t('sublink.privateTenders'), path: '/tenders/category/private-sector' },
        { name: t('sublink.ngoTenders'), path: '/tenders/category/ngo' },
      ],
      Opportunities: [
        { name: t('sublink.allOpportunities'), path: '/opportunities' },
        { name: t('subcategory.internships'), path: '/opportunities/category/internships' },
        { name: t('subcategory.fellowships'), path: '/opportunities/category/fellowships' },
        { name: t('subcategory.grants'), path: '/opportunities/category/grants' },
        { name: t('subcategory.training'), path: '/opportunities/category/training' },
        { name: t('subcategory.conferences'), path: '/opportunities/category/conferences' },
        { name: t('subcategory.workshops'), path: '/opportunities/category/workshops' },
      ],
    };

    return [
      { key: 'home', name: t('nav.home'), path: '/' },
      {
        key: 'news',
        name: t('nav.news'),
        path: '/news',
        matchPrefix: '/news',
        subLinks: mergeDynamicSubLinks(baseSubLinks.News, dbCategories, 'News', '/news', language),
      },
      {
        key: 'jobs',
        name: t('nav.jobs'),
        path: '/jobs',
        matchPrefix: '/jobs',
        subLinks: mergeDynamicSubLinks(baseSubLinks.Jobs, dbCategories, 'Jobs', '/jobs', language),
      },
      {
        key: 'scholarships',
        name: t('nav.scholarships'),
        path: '/scholarships',
        matchPrefix: '/scholarships',
        subLinks: mergeDynamicSubLinks(
          baseSubLinks.Scholarships,
          dbCategories,
          'Scholarships',
          '/scholarships',
          language
        ),
      },
      {
        key: 'tenders',
        name: t('nav.tenders'),
        path: '/tenders',
        matchPrefix: '/tenders',
        subLinks: mergeDynamicSubLinks(baseSubLinks.Tenders, dbCategories, 'Tenders', '/tenders', language),
      },
      {
        key: 'opportunities',
        name: t('cat.others.title'),
        path: '/opportunities',
        matchPrefix: '/opportunities',
        subLinks: mergeDynamicSubLinks(
          baseSubLinks.Opportunities,
          dbCategories,
          'Others',
          '/opportunities',
          language
        ),
      },
    ];
  }, [dbCategories, language, t]);

  const handleHeaderSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    setSearchOpen(false);
    setMenuOpen(false);
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
  };

  const rawBrand = (settings.websiteName || 'Umwezi').trim();
  const displayBrand = rawBrand.toUpperCase();

  const socialItems = [
    { href: settings.socialLinks?.facebook, Icon: Facebook, label: 'Facebook' },
    { href: settings.socialLinks?.twitter, Icon: Twitter, label: 'X' },
    { href: settings.socialLinks?.linkedin, Icon: Linkedin, label: 'LinkedIn' },
    { href: settings.socialLinks?.youtube, Icon: Youtube, label: 'YouTube' },
  ].filter((s) => Boolean(s.href && s.href.trim() && s.href.trim() !== '#'));

  const isAuthenticated = Boolean(user && user.emailVerified && profile?.status === 'active');
  const displayUserName = (profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Account').trim();

  return (
    <>
      <header className="bg-white/95 backdrop-blur-md border-b border-[#E6ECF5] sticky top-0 z-50 shadow-[0_2px_12px_rgba(8,61,145,0.04)] transition-all">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-[70px] flex justify-between items-center gap-3">
          {/* Left: Brand */}
          <NavLink
            to="/"
            className="flex items-center gap-2.5 group active:scale-95 transition-transform min-w-0 shrink-0"
          >
            <div className="w-9 h-9 md:w-10 md:h-10 bg-[#083D91] rounded-full flex items-center justify-center p-1.5 overflow-hidden flex-shrink-0 shadow-xs">
              <img
                src={settings.logoUrl}
                alt={rawBrand}
                className="w-full h-full object-contain"
              />
            </div>
            <span className="text-lg md:text-[20px] font-extrabold text-[#083D91] leading-none tracking-tight truncate">
              {displayBrand}
            </span>
          </NavLink>

          {/* Center: Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-2 xl:gap-4" aria-label={t('nav.mainAria')}>
            {navLinks.map((link) => {
              const isCurrent =
                link.path === '/'
                  ? location.pathname === '/'
                  : Boolean(link.matchPrefix && location.pathname.startsWith(link.matchPrefix));

              return (
                <div key={link.key} className="relative group">
                  <NavLink
                    to={link.path}
                    end={link.path === '/'}
                    className={cn(
                      'text-[13px] xl:text-[13.5px] font-semibold flex items-center gap-1 px-3.5 py-2 rounded-full transition-all whitespace-nowrap',
                      isCurrent
                        ? 'bg-[#083D91] text-white shadow-xs'
                        : 'text-[#0F2B5B] hover:text-[#083D91] hover:bg-[#EAF2FF]/70'
                    )}
                  >
                    {link.name}
                    {link.subLinks && (
                      <ChevronDown
                        size={14}
                        className={cn(
                          'transition-transform group-hover:rotate-180',
                          isCurrent ? 'text-white/80' : 'opacity-55'
                        )}
                        aria-hidden="true"
                      />
                    )}
                  </NavLink>

                  {link.subLinks && (
                    <div
                      className={cn(
                        'absolute top-full pt-2 w-60 max-w-[calc(100vw-2rem)] opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50',
                        link.key === 'opportunities' || link.key === 'tenders' ? 'right-0' : 'left-0'
                      )}
                    >
                      <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 py-2 overflow-hidden">
                        {link.subLinks.map((sub) => (
                          <NavLink
                            key={sub.path}
                            to={sub.path}
                            className="block px-4 py-2.5 text-xs font-bold text-[#0F2B5B] hover:bg-[#EAF2FF] hover:text-[#083D91] transition-colors"
                          >
                            {sub.name}
                          </NavLink>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Right: Search & Auth / Saved Actions (Desktop) */}
          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen((prev) => !prev)}
              className="w-10 h-10 flex items-center justify-center text-[#083D91] hover:bg-[#EAF2FF] rounded-full transition-colors cursor-pointer"
              aria-label={t('nav.search')}
              aria-expanded={isSearchOpen}
            >
              <Search size={19} />
            </button>

            {isAuthenticated ? (
              <div className="flex items-center gap-2">
                <NavLink
                  to="/saved"
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold border transition-colors whitespace-nowrap',
                    location.pathname === '/saved'
                      ? 'bg-[#EAF2FF] border-[#083D91]/40 text-[#083D91]'
                      : 'bg-white border-[#DCE5F2] text-[#0F2B5B] hover:bg-[#EAF2FF]'
                  )}
                >
                  <Bookmark size={14} className="text-[#083D91]" />
                  <span>Saved</span>
                  {savedCount > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#083D91] text-white text-[10px] font-bold">
                      {savedCount}
                    </span>
                  )}
                </NavLink>

                <div ref={userMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setUserMenuOpen((prev) => !prev)}
                    className="inline-flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-full bg-[#083D91] hover:bg-[#062E6E] text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <span className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center text-[11px] font-extrabold uppercase">
                      {displayUserName.charAt(0)}
                    </span>
                    <span className="max-w-[100px] truncate">{displayUserName}</span>
                    <ChevronDown size={13} />
                  </button>

                  {isUserMenuOpen && (
                    <div className="absolute right-0 top-full mt-2 w-52 bg-white rounded-2xl shadow-2xl border border-slate-200 py-1.5 z-50">
                      <NavLink
                        to="/profile"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2.5 px-4 py-2.5 text-xs font-bold text-[#0F2B5B] hover:bg-[#EAF2FF] hover:text-[#083D91]"
                      >
                        <UserIcon size={14} />
                        <span>My Profile</span>
                      </NavLink>
                      <NavLink
                        to="/saved"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2.5 px-4 py-2.5 text-xs font-bold text-[#0F2B5B] hover:bg-[#EAF2FF] hover:text-[#083D91]"
                      >
                        <Bookmark size={14} />
                        <span>Saved Opportunities ({savedCount})</span>
                      </NavLink>
                      <NavLink
                        to="/applications"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2.5 px-4 py-2.5 text-xs font-bold text-[#0F2B5B] hover:bg-[#EAF2FF] hover:text-[#083D91]"
                      >
                        <Briefcase size={14} />
                        <span>My Applications ({applicationsCount})</span>
                      </NavLink>
                      <NavLink
                        to="/notifications"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs font-bold text-[#0F2B5B] hover:bg-[#EAF2FF] hover:text-[#083D91]"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <Bell size={14} />
                          <span>Notifications</span>
                        </span>
                        {unreadNotificationsCount > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0D8A4E] text-white text-[10px] font-bold inline-flex items-center justify-center">
                            {unreadNotificationsCount}
                          </span>
                        )}
                      </NavLink>
                      {isStaff && (
                        <NavLink
                          to="/admin"
                          onClick={() => setUserMenuOpen(false)}
                          className="flex items-center gap-2.5 px-4 py-2.5 text-xs font-bold text-[#0F2B5B] hover:bg-[#EAF2FF] hover:text-[#083D91]"
                        >
                          <LayoutDashboard size={14} />
                          <span>Dashboard</span>
                        </NavLink>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          signOutUser();
                        }}
                        className="w-full text-left flex items-center gap-2.5 px-4 py-2.5 text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <LogOut size={14} />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <NavLink
                  to="/login"
                  className="inline-flex items-center justify-center px-4 py-2 rounded-full border border-[#DCE5F2] bg-white hover:bg-[#EAF2FF] text-[#083D91] text-xs xl:text-[13px] font-bold transition-colors whitespace-nowrap"
                >
                  Login
                </NavLink>
                <NavLink
                  to="/signup"
                  className="inline-flex items-center justify-center px-4 py-2 rounded-full bg-[#083D91] hover:bg-[#062E6E] text-white text-xs xl:text-[13px] font-bold transition-colors whitespace-nowrap shadow-xs"
                >
                  Sign Up
                </NavLink>
              </div>
            )}
          </div>

          {/* Mobile & Tablet Actions (< 1024px) */}
          <div className="flex items-center gap-1.5 lg:hidden">
            {isAuthenticated && (
              <NavLink
                to="/saved"
                aria-label="Saved Opportunities"
                className="relative min-h-[44px] min-w-[44px] flex items-center justify-center text-[#083D91] rounded-full hover:bg-slate-100"
              >
                <Bookmark size={19} />
                {savedCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#083D91] text-white text-[9px] font-bold flex items-center justify-center">
                    {savedCount}
                  </span>
                )}
              </NavLink>
            )}
            <button
              type="button"
              onClick={() => setSearchOpen((prev) => !prev)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#0F2B5B] active:bg-slate-100 rounded-full transition-colors"
              aria-label={t('nav.search')}
            >
              <Search size={20} />
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#0F2B5B] active:bg-slate-100 rounded-full transition-colors"
              aria-label={t('nav.openMenu')}
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
          </div>
        </div>

        {/* Expandable Quick Search Bar */}
        {isSearchOpen && (
          <div className="border-t border-slate-100 bg-slate-50/95 px-3 sm:px-4 py-3">
            <form
              onSubmit={handleHeaderSearch}
              className="max-w-3xl mx-auto flex items-center gap-1.5 sm:gap-2"
            >
              <div className="relative flex-1 min-w-0">
                <Search
                  size={16}
                  className="absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  autoFocus
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={t('search.placeholder')}
                  className="w-full min-h-[44px] pl-9 sm:pl-10 pr-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-[#0F2B5B] focus:outline-none focus:border-[#083D91]"
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] bg-[#083D91] hover:bg-[#062E6E] text-white px-3.5 sm:px-5 py-2.5 rounded-xl text-xs font-bold transition-colors flex-shrink-0"
              >
                {t('search.button')}
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600 flex-shrink-0"
                aria-label={t('nav.closeSearch')}
              >
                <X size={18} />
              </button>
            </form>
          </div>
        )}
      </header>

      {/* Mobile & Tablet Sidebar Drawer */}
      {isMenuOpen && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <div
            className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="absolute right-0 top-0 h-full w-[300px] max-w-[85vw] bg-white shadow-2xl flex flex-col p-5 overflow-y-auto pb-safe">
            <div className="flex justify-between items-center mb-4 pb-3 border-b border-slate-100">
              <span className="font-bold text-[#083D91] uppercase tracking-widest text-xs">
                {t('nav.menu')}
              </span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600"
                aria-label={t('nav.closeMenu')}
              >
                <X size={22} />
              </button>
            </div>

            <nav className="flex flex-col gap-1" aria-label={t('nav.mobileAria')}>
              {navLinks.map((link) => {
                const isExpanded = expandedMobileKey === link.key;
                return (
                  <div key={link.key} className="border-b border-slate-100 py-1">
                    <div className="flex items-center justify-between">
                      <NavLink
                        to={link.path}
                        onClick={() => setMenuOpen(false)}
                        className={({ isActive }) =>
                          cn(
                            'text-sm font-bold py-2.5 flex-1',
                            isActive ? 'text-[#083D91]' : 'text-[#0F2B5B]'
                          )
                        }
                      >
                        {link.name}
                      </NavLink>
                      {link.subLinks && (
                        <button
                          type="button"
                          onClick={() => setExpandedMobileKey(isExpanded ? null : link.key)}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400"
                          aria-label={t('nav.toggleSub', { name: link.name })}
                        >
                          <ChevronDown
                            size={16}
                            className={cn('transition-transform', isExpanded && 'rotate-180')}
                          />
                        </button>
                      )}
                    </div>
                    {link.subLinks && isExpanded && (
                      <div className="pl-3 pb-2 space-y-1">
                        {link.subLinks.map((sub) => (
                          <NavLink
                            key={sub.path}
                            to={sub.path}
                            onClick={() => setMenuOpen(false)}
                            className="block text-xs font-medium text-slate-500 hover:text-[#083D91] py-1.5"
                          >
                            {sub.name}
                          </NavLink>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              <NavLink
                to="/saved"
                onClick={() => setMenuOpen(false)}
                className="text-sm font-bold text-[#0F2B5B] py-3 border-b border-slate-100 flex items-center justify-between"
              >
                <span className="inline-flex items-center gap-2">
                  <Bookmark size={15} className="text-[#083D91]" />
                  Saved Opportunities
                </span>
                {savedCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#EAF2FF] text-[#083D91] text-xs font-bold">
                    {savedCount}
                  </span>
                )}
              </NavLink>

              <NavLink
                to="/applications"
                onClick={() => setMenuOpen(false)}
                className="text-sm font-bold text-[#0F2B5B] py-3 border-b border-slate-100 flex items-center justify-between"
              >
                <span className="inline-flex items-center gap-2">
                  <Briefcase size={15} className="text-[#083D91]" />
                  My Applications
                </span>
                {applicationsCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#EAF2FF] text-[#083D91] text-xs font-bold">
                    {applicationsCount}
                  </span>
                )}
              </NavLink>

              <NavLink
                to="/notifications"
                onClick={() => setMenuOpen(false)}
                className="text-sm font-bold text-[#0F2B5B] py-3 border-b border-slate-100 flex items-center justify-between"
              >
                <span className="inline-flex items-center gap-2">
                  <Bell size={15} className="text-[#083D91]" />
                  Notifications
                </span>
                {unreadNotificationsCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#0D8A4E] text-white text-xs font-bold">
                    {unreadNotificationsCount}
                  </span>
                )}
              </NavLink>

              <NavLink
                to="/about"
                onClick={() => setMenuOpen(false)}
                className="text-sm font-bold text-[#0F2B5B] py-3 border-b border-slate-100"
              >
                {t('nav.about')}
              </NavLink>
              <NavLink
                to="/contact"
                onClick={() => setMenuOpen(false)}
                className="text-sm font-bold text-[#0F2B5B] py-3 border-b border-slate-100"
              >
                {t('nav.contact')}
              </NavLink>
              <NavLink
                to="/search"
                onClick={() => setMenuOpen(false)}
                className="text-sm font-bold text-[#083D91] py-3 border-b border-slate-100 flex items-center gap-2"
              >
                <Search size={15} /> {t('nav.search')}
              </NavLink>

              <div className="pt-4">
                {isAuthenticated ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-700 px-1">
                      <UserIcon size={14} className="text-[#083D91]" />
                      <span className="truncate">{displayUserName}</span>
                    </div>
                    <NavLink
                      to="/profile"
                      onClick={() => setMenuOpen(false)}
                      className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-[#0F2B5B] text-xs font-bold flex items-center justify-center gap-2"
                    >
                      <UserIcon size={14} />
                      My Profile
                    </NavLink>
                    {isStaff && (
                      <NavLink
                        to="/admin"
                        onClick={() => setMenuOpen(false)}
                        className="w-full py-2.5 px-4 rounded-xl bg-[#EAF2FF] text-[#083D91] text-xs font-bold flex items-center justify-center gap-2"
                      >
                        <LayoutDashboard size={14} />
                        Dashboard
                      </NavLink>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        signOutUser();
                      }}
                      className="w-full py-2.5 px-4 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <LogOut size={14} />
                      Sign Out
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <NavLink
                      to="/login"
                      onClick={() => setMenuOpen(false)}
                      className="w-full py-2.5 px-3 rounded-xl border border-[#DCE5F2] bg-white text-[#083D91] text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <LogIn size={14} />
                      Login
                    </NavLink>
                    <NavLink
                      to="/signup"
                      onClick={() => setMenuOpen(false)}
                      className="w-full py-2.5 px-3 rounded-xl bg-[#083D91] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <UserPlus size={14} />
                      Sign Up
                    </NavLink>
                  </div>
                )}
              </div>

              <div className="flex gap-4 pt-3 text-xs text-slate-500">
                <NavLink
                  to="/privacy"
                  onClick={() => setMenuOpen(false)}
                  className="hover:text-[#083D91]"
                >
                  {t('footer.privacy')}
                </NavLink>
                <NavLink
                  to="/terms"
                  onClick={() => setMenuOpen(false)}
                  className="hover:text-[#083D91]"
                >
                  {t('footer.terms')}
                </NavLink>
              </div>
            </nav>

            {socialItems.length > 0 && (
              <div className="mt-auto pt-6 border-t border-slate-100 flex gap-4">
                {socialItems.map(({ href, Icon, label }) => (
                  <a
                    key={label}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={label}
                    className="p-2 rounded-full bg-slate-100 text-slate-600 hover:text-[#083D91]"
                  >
                    <Icon size={18} />
                  </a>
                ))}
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  );
}

