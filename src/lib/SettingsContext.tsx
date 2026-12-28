import React, { createContext, useContext, useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { STATIC_ASSETS, resolveAssetUrl } from './assets';
import { ArticleAdBanner, HeroSlide, HomepageConfig, HomepageSectionConfig } from '../types';
import { invalidatePublicCache } from './publicData';
import { useLanguage } from './LanguageContext';
import { localizeDefaultSettingText } from './i18n';

export interface WebsiteSettings {
  websiteName: string;
  logoUrl: string;
  faviconUrl: string;
  contactEmail: string;
  contactPhone: string;
  address: string;
  timezone?: string;
  socialLinks: {
    facebook: string;
    twitter: string;
    linkedin: string;
    youtube: string;
  };
  seo: {
    defaultTitle: string;
    defaultDescription: string;
  };
  heroSlides: HeroSlide[];
  homepage: HomepageConfig;
  articleSidebarAds?: ArticleAdBanner[];
  demoContentRemoved?: boolean;
}

export const DEFAULT_HOMEPAGE_SECTIONS: HomepageSectionConfig[] = [
  {
    id: 'featured',
    enabled: true,
    title: 'Featured Opportunities',
    description: 'Hand-picked verified openings across jobs, scholarships, and tenders.',
    limit: 5,
    order: 1,
  },
  {
    id: 'search',
    enabled: true,
    title: 'Search Verified News & Active Opportunities',
    description: 'Filter live opportunities and news across categories, locations, and languages.',
    limit: 6,
    order: 2,
  },
  {
    id: 'news',
    enabled: true,
    title: 'Latest News from Rwanda',
    description: 'Verified reporting across economy, education, and technology.',
    limit: 4,
    order: 3,
  },
  {
    id: 'jobs',
    enabled: true,
    title: 'Find Your Next Career Opportunity',
    description: 'Active vacancies from public institutions, NGOs, and private sector employers.',
    limit: 4,
    order: 4,
  },
  {
    id: 'promos',
    enabled: true,
    title: 'Spotlight Categories',
    description: 'Quick portals into education funding and business tenders.',
    limit: 2,
    order: 5,
  },
  {
    id: 'scholarships',
    enabled: true,
    title: 'Latest Scholarships & Study Programs',
    description: 'Local and international undergraduate, Master’s, and PhD funding opportunities.',
    limit: 4,
    order: 6,
  },
  {
    id: 'tenders',
    enabled: true,
    title: 'Latest Tenders & Business Notices',
    description: 'Government procurement and private-sector business opportunities.',
    limit: 4,
    order: 7,
  },
  {
    id: 'others',
    enabled: true,
    title: 'Internships, Fellowships & Grants',
    description: 'Capacity building, fellowships, workshops, and funding grants.',
    limit: 4,
    order: 8,
  },
  {
    id: 'cta',
    enabled: true,
    title: 'Your Future Starts With the Right Opportunity.',
    description: 'Explore verified jobs, scholarships, tenders, and development programs tailored for Rwanda.',
    limit: 1,
    order: 9,
  },
];

export const DEFAULT_SETTINGS: WebsiteSettings = {
  websiteName: 'Umwezi',
  logoUrl: STATIC_ASSETS.rwandaLogoGraphic,
  faviconUrl: '',
  contactEmail: 'info@umwezi.com',
  contactPhone: '+250 788 000 000',
  address: 'Kigali, Rwanda',
  timezone: 'Africa/Kigali',
  socialLinks: {
    facebook: 'https://facebook.com',
    twitter: 'https://twitter.com',
    linkedin: 'https://linkedin.com',
    youtube: 'https://youtube.com',
  },
  seo: {
    defaultTitle: 'Umwezi - More Opportunities. A Stronger Rwanda.',
    defaultDescription: 'Your trusted source for verified news, job vacancies, scholarships, tenders, and opportunities in Rwanda and beyond.',
  },
  heroSlides: [
    {
      id: 'slide-platform-2',
      category: 'RWANDA CAREERS & TENDERS',
      title: 'Accelerate Your Career & Business Growth',
      description: 'Connect directly with verified employers, international academic funding, and public procurement tenders.',
      buttonText: 'Browse Active Jobs',
      link: '/jobs',
      secondaryButtonText: 'View Tenders',
      secondaryLink: '/tenders',
      image: STATIC_ASSETS.rwandaInfrastructure,
      status: 'published',
      order: 1,
      featuredType: 'custom',
    },
    {
      id: 'slide-platform-1',
      category: 'UMWEZI',
      title: 'Discover Opportunities. Build Your Future.',
      description: 'Explore the latest verified news, jobs, scholarships, tenders and opportunities in Rwanda and around the world.',
      buttonText: 'Explore Opportunities',
      link: '/opportunities',
      secondaryButtonText: 'Latest News',
      secondaryLink: '/news',
      image: STATIC_ASSETS.kigaliPanoramaHero,
      status: 'published',
      order: 2,
      featuredType: 'custom',
    },
  ],
  homepage: {
    sections: DEFAULT_HOMEPAGE_SECTIONS,
    featuredNewsIds: [],
    featuredOpportunityIds: [],
    promoBanners: {
      education: {
        title: 'Invest in Your Education',
        description: 'Explore verified local and international scholarships for your academic journey.',
        buttonText: 'View Scholarships',
        link: '/scholarships',
        image: STATIC_ASSETS.rwandaGraduation,
      },
      tenders: {
        title: 'Latest Tenders & Business Opportunities',
        description: 'Discover active government procurement notices and private-sector business tenders.',
        buttonText: 'View Tenders',
        link: '/tenders',
        image: STATIC_ASSETS.rwandaInfrastructure,
      },
      cta: {
        title: 'Your Future Starts With the Right Opportunity.',
        description: 'Browse verified jobs, scholarships, tenders, fellowships, and national news updated daily.',
        buttonText: 'Explore Opportunities',
        link: '/opportunities',
        image: STATIC_ASSETS.rwandaEducationBanner,
      },
    },
  },
  articleSidebarAds: [
    {
      id: 'ad-slot-1',
      title: 'Advertise With Umwezi',
      imageUrl: STATIC_ASSETS.rwandaEducationBanner,
      linkUrl: '/contact',
      label: 'Advertisement',
      enabled: true,
      order: 1,
    },
    {
      id: 'ad-slot-2',
      title: 'Explore Active Tenders & Opportunities',
      imageUrl: STATIC_ASSETS.rwandaInfrastructure,
      linkUrl: '/opportunities',
      label: 'Advertisement',
      enabled: true,
      order: 2,
    },
  ],
  demoContentRemoved: false,
};

const SettingsContext = createContext<{
  settings: WebsiteSettings;
  updateSettings: (newSettings: WebsiteSettings) => Promise<void>;
  loading: boolean;
}>({
  settings: DEFAULT_SETTINGS,
  updateSettings: async () => {},
  loading: true,
});

function mergeSections(incoming?: HomepageSectionConfig[]): HomepageSectionConfig[] {
  if (!Array.isArray(incoming) || incoming.length === 0) {
    return DEFAULT_HOMEPAGE_SECTIONS;
  }
  const byId = new Map(incoming.map((s) => [s.id, s]));
  const merged = DEFAULT_HOMEPAGE_SECTIONS.map((def) => {
    const custom = byId.get(def.id);
    return custom ? { ...def, ...custom } : def;
  });
  return merged.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
}

function replaceLegacyBrand(value?: string): string {
  if (!value) return '';
  return value
    .replace(/\bRWANDA OPPORTUNITIES\b/g, 'UMWEZI')
    .replace(/Rwanda Opportunities/gi, 'Umwezi')
    .replace(/\bUMWEZI\.COM\b/g, 'UMWEZI')
    .replace(/\bUmwezi\.com\b/g, 'Umwezi');
}

function replaceLegacyDomain(value?: string): string {
  if (!value) return '';
  return value.replace(/rwandaopportunities\.com/gi, 'umwezi.com');
}

function normalizeSettings(raw: Partial<WebsiteSettings>): WebsiteSettings {
  const merged = { ...DEFAULT_SETTINGS, ...raw } as WebsiteSettings;
  const rawSlides = Array.isArray(raw.heroSlides) && raw.heroSlides.length > 0
    ? raw.heroSlides
    : DEFAULT_SETTINGS.heroSlides;
  const normalizedWebsiteName = replaceLegacyBrand(merged.websiteName) || DEFAULT_SETTINGS.websiteName;
  const normalizedContactEmail = replaceLegacyDomain(merged.contactEmail) || DEFAULT_SETTINGS.contactEmail;
  const rawSeoDefaultTitle = raw.seo?.defaultTitle ?? DEFAULT_SETTINGS.seo.defaultTitle;

  return {
    ...merged,
    websiteName: normalizedWebsiteName,
    contactEmail: normalizedContactEmail,
    timezone: (merged.timezone || DEFAULT_SETTINGS.timezone || 'Africa/Kigali').trim(),
    socialLinks: {
      ...DEFAULT_SETTINGS.socialLinks,
      ...(raw.socialLinks || {}),
    },
    seo: {
      ...DEFAULT_SETTINGS.seo,
      ...(raw.seo || {}),
      defaultTitle: replaceLegacyBrand(rawSeoDefaultTitle) || DEFAULT_SETTINGS.seo.defaultTitle,
    },
    logoUrl: resolveAssetUrl(merged.logoUrl, STATIC_ASSETS.rwandaLogoGraphic),
    heroSlides: rawSlides
      .map((slide, idx) => ({
        ...slide,
        id: slide.id || `slide-${idx + 1}`,
        category: replaceLegacyBrand(slide.category) || slide.category,
        title: replaceLegacyBrand(slide.title) || slide.title,
        status: slide.status || 'published',
        order: typeof slide.order === 'number'? slide.order : idx + 1,
        image: resolveAssetUrl(slide.image, STATIC_ASSETS.kigaliPanoramaHero),
      }))
      .sort((a, b) => (a.order ?? 99) - (b.order ?? 99)),
    homepage: {
      sections: mergeSections(raw.homepage?.sections),
      featuredNewsIds: raw.homepage?.featuredNewsIds || [],
      featuredOpportunityIds: raw.homepage?.featuredOpportunityIds || [],
      promoBanners: {
        education: {
          ...DEFAULT_SETTINGS.homepage.promoBanners!.education,
          ...(raw.homepage?.promoBanners?.education || {}),
          image: resolveAssetUrl(
            raw.homepage?.promoBanners?.education?.image,
            STATIC_ASSETS.rwandaGraduation
          ),
        },
        tenders: {
          ...DEFAULT_SETTINGS.homepage.promoBanners!.tenders,
          ...(raw.homepage?.promoBanners?.tenders || {}),
          image: resolveAssetUrl(
            raw.homepage?.promoBanners?.tenders?.image,
            STATIC_ASSETS.rwandaInfrastructure
          ),
        },
        cta: {
          ...DEFAULT_SETTINGS.homepage.promoBanners!.cta,
          ...(raw.homepage?.promoBanners?.cta || {}),
          image: resolveAssetUrl(
            raw.homepage?.promoBanners?.cta?.image,
            STATIC_ASSETS.rwandaEducationBanner
          ),
        },
      },
    },
    articleSidebarAds: Array.isArray(raw.articleSidebarAds)
      ? raw.articleSidebarAds
          .map((ad, idx) => ({
            id: ad.id || `ad-${idx + 1}`,
            title: replaceLegacyBrand(ad.title) || `Advertisement ${idx + 1}`,
            imageUrl: resolveAssetUrl(ad.imageUrl, STATIC_ASSETS.rwandaEducationBanner),
            linkUrl: ad.linkUrl || '/contact',
            label: ad.label ?? 'Advertisement',
            enabled: ad.enabled !== false,
            order: typeof ad.order === 'number' ? ad.order : idx + 1,
          }))
          .sort((a, b) => a.order - b.order)
      : DEFAULT_SETTINGS.articleSidebarAds,
  };
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { language } = useLanguage();
  const [settings, setSettings] = useState<WebsiteSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'global'),
      (snap) => {
        if (snap.exists()) {
          const merged = normalizeSettings(snap.data() as Partial<WebsiteSettings>);
          setSettings(merged);
          if (merged.faviconUrl) {
            let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement | null;
            if (!link) {
              link = document.createElement('link');
              link.rel = 'icon';
              document.head.appendChild(link);
            }
            link.href = merged.faviconUrl;
          }
        }
        setLoading(false);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, 'settings/global');
        } catch {
          // Non-fatal on public layout if network/rules fail; falls back to DEFAULT_SETTINGS
        }
        setLoading(false);
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (document.documentElement.dataset.seoOverride === '1') return;

    const localizedTitle = localizeDefaultSettingText(
      language,
      settings.seo?.defaultTitle,
      'seo.defaultTitle'
    );
    const localizedDesc = localizeDefaultSettingText(
      language,
      settings.seo?.defaultDescription,
      'footer.descriptionDefault'
    );

    if (localizedTitle) {
      document.title = localizedTitle;
      const ogTitle = document.querySelector('meta[property="og:title"]');
      if (ogTitle) ogTitle.setAttribute('content', localizedTitle);
    }
    if (localizedDesc) {
      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc) metaDesc.setAttribute('content', localizedDesc);
      const ogDesc = document.querySelector('meta[property="og:description"]');
      if (ogDesc) ogDesc.setAttribute('content', localizedDesc);
    }
  }, [language, settings.seo?.defaultTitle, settings.seo?.defaultDescription]);

  const updateSettings = async (newSettings: WebsiteSettings) => {
    try {
      await setDoc(doc(db, 'settings', 'global'), newSettings);
      invalidatePublicCache();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/global');
    }
  };

  return (
    <SettingsContext.Provider value={{ settings, updateSettings, loading }}>
      {children}
    </SettingsContext.Provider>
  );
}

export const useSettings = () => useContext(SettingsContext);
