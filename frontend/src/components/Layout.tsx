import { useState, useEffect } from 'react';
import { Link, NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useUitloggen } from '../hooks/useUitloggen';
import { useModules } from '../context/ModulesContext';
import { isPathVisible } from '../utils/modules';
import { ROLES } from '../utils/constants';
import { OnboardingTour, resetOnboarding } from './OnboardingTour';
import { DarkModeToggle } from './DarkModeToggle';
import { Breadcrumbs } from './Breadcrumbs';
import { QuickActionsMenu } from './QuickActionsMenu';
import { GlobalSearch, useGlobalSearch } from './GlobalSearch';
import { NotificationBell } from './NotificationCenter';
import { RecentItems } from './RecentItems';
import { KeyboardShortcutsHelp, SequenceIndicator } from './KeyboardShortcutsHelp';
import { useKeyboardShortcuts, useShortcutEvent } from '../hooks/useKeyboardShortcuts';
import { getSettings } from '../api/settings';
import { Icon, type IconName } from './Icon';
import { PrivacyverklaringLink } from './PrivacyverklaringLink';
import { SyncStatusIndicator } from './SyncStatusIndicator';
import { AssociationSwitcher } from './AssociationSwitcher';
import { useIsSuperAdmin } from '../hooks/useMultiAssociation';
import { SectionErrorBoundary } from './SectionErrorBoundary';
import type { AssociationSettings } from '../types';

interface SidebarNavItem {
  path: string;
  labelKey: string;
  roles?: string[];
  /** Alleen voor een superbeheerder; dat is geen rol, maar een eigen tabel. */
  alleenSuperbeheerder?: boolean;
}

interface SidebarNavGroup {
  titleKey: string;
  icon: IconName;
  basePaths: string[];
  items: SidebarNavItem[];
}

const navGroups: SidebarNavGroup[] = [
  {
    titleKey: 'nav.dashboard',
    icon: 'home',
    basePaths: ['/'],
    items: [{ path: '/', labelKey: 'nav.dashboard' }],
  },
  {
    titleKey: 'nav.myMusic',
    icon: 'music',
    basePaths: ['/my-music'],
    items: [{ path: '/my-music', labelKey: 'nav.myMusic' }],
  },
  {
    titleKey: 'sidebar.agenda',
    icon: 'calendar',
    basePaths: [
      '/rehearsals',
      '/availability',
      '/concerts',
      '/my-tickets',
      '/ticket-sales',
      '/kortingscodes',
      '/ticket-scanner',
      '/holiday-settings',
      '/season-planner',
      '/attendance-analytics',
    ],
    items: [
      { path: '/rehearsals', labelKey: 'nav.rehearsals' },
      { path: '/availability', labelKey: 'nav.availability' },
      {
        path: '/attendance-analytics',
        labelKey: 'nav.attendanceAnalytics',
        roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR],
      },
      { path: '/concerts', labelKey: 'nav.concerts', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR] },
      {
        path: '/season-planner',
        labelKey: 'nav.seasonPlanner',
        roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR],
      },
      { path: '/holiday-settings', labelKey: 'nav.holidays', roles: [ROLES.ADMIN] },
      { path: '/my-tickets', labelKey: 'nav.myTickets' },
      { path: '/ticket-sales', labelKey: 'nav.ticketSales', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      { path: '/kortingscodes', labelKey: 'nav.kortingscodes', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      {
        path: '/ticket-scanner',
        labelKey: 'nav.ticketScanner',
        roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR],
      },
    ],
  },
  {
    titleKey: 'sidebar.members',
    icon: 'users',
    basePaths: ['/members', '/issues', '/practice-schedules', '/practice', '/contacts'],
    items: [
      { path: '/members', labelKey: 'nav.memberDirectory' },
      {
        path: '/contacts',
        labelKey: 'nav.contacts',
        // Leden zien de contacten niet (routes/contacts.ts).
        roles: [
          ROLES.ADMIN,
          ROLES.BOARD,
          ROLES.MUSIC_COMMITTEE,
          ROLES.EQUIPMENT_COMMITTEE,
          ROLES.UNIFORMS_COMMITTEE,
          ROLES.CONDUCTOR,
        ],
      },
      { path: '/issues', labelKey: 'nav.issues' },
      { path: '/practice-schedules', labelKey: 'nav.practiceSchedules' },
      { path: '/practice', labelKey: 'nav.practice' },
    ],
  },
  {
    titleKey: 'sidebar.communication',
    icon: 'message',
    basePaths: ['/polls', '/tasks', '/posts', '/email-campaigns'],
    items: [
      { path: '/posts', labelKey: 'nav.posts' },
      { path: '/polls', labelKey: 'nav.polls' },
      { path: '/tasks', labelKey: 'nav.tasks' },
      { path: '/email-campaigns', labelKey: 'nav.emailCampaigns', roles: [ROLES.ADMIN] },
    ],
  },
  {
    titleKey: 'sidebar.orchestra',
    icon: 'music2',
    basePaths: [
      '/seating',
      '/voice-parts',
      '/occupancy',
      '/neighbor-preferences',
      '/stage-designer',
      '/external-musicians',
      '/replacement-requests',
    ],
    items: [
      { path: '/seating', labelKey: 'nav.seating', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR] },
      {
        path: '/voice-parts',
        labelKey: 'nav.voiceParts',
        roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR],
      },
      { path: '/occupancy', labelKey: 'nav.occupancy', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR] },
      {
        path: '/neighbor-preferences',
        labelKey: 'nav.neighborPreferences',
        roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR],
      },
      {
        path: '/stage-designer',
        labelKey: 'nav.stageDesigner',
        roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR],
      },
      {
        path: '/external-musicians',
        labelKey: 'nav.externalMusicians',
        roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR],
      },
      {
        path: '/replacement-requests',
        labelKey: 'nav.replacementRequests',
        roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR],
      },
    ],
  },
  {
    titleKey: 'nav.tools',
    icon: 'wrench',
    basePaths: ['/tools'],
    items: [{ path: '/tools', labelKey: 'nav.tools' }],
  },
  {
    titleKey: 'sidebar.library',
    icon: 'book',
    basePaths: [
      '/lists',
      '/music-pieces',
      '/titles',
      '/upload',
      '/loans',
      '/genres',
      '/instrumenten',
      '/statistics',
      '/pdf-tools',
      '/imslp',
      '/music-sharing',
    ],
    items: [
      { path: '/music-pieces', labelKey: 'nav.pieces', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      { path: '/lists', labelKey: 'nav.lists', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      { path: '/titles', labelKey: 'nav.titles', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      { path: '/upload', labelKey: 'nav.upload', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      { path: '/imslp', labelKey: 'nav.imslp', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      { path: '/music-sharing', labelKey: 'nav.musicSharing', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      { path: '/loans', labelKey: 'nav.loans', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      { path: '/pdf-tools', labelKey: 'nav.pdfTools', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      { path: '/genres', labelKey: 'nav.genres', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      { path: '/instrumenten', labelKey: 'nav.instruments', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      { path: '/statistics', labelKey: 'nav.statistics', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE] },
      // De beheerder vindt het importeren onder Beheer.
      { path: '/importeren', labelKey: 'nav.importeren', roles: [ROLES.MUSIC_COMMITTEE] },
    ],
  },
  {
    titleKey: 'sidebar.inventory',
    icon: 'package',
    basePaths: ['/instrument-assets', '/uniforms', '/equipment'],
    items: [
      { path: '/instrument-assets', labelKey: 'nav.instrumentAssets', roles: [ROLES.ADMIN, ROLES.EQUIPMENT_COMMITTEE] },
      { path: '/uniforms', labelKey: 'nav.uniforms', roles: [ROLES.ADMIN, ROLES.UNIFORMS_COMMITTEE] },
      { path: '/equipment', labelKey: 'nav.equipment', roles: [ROLES.ADMIN, ROLES.EQUIPMENT_COMMITTEE] },
      // De beheerder vindt het importeren onder Beheer.
      {
        path: '/importeren',
        labelKey: 'nav.importeren',
        roles: [ROLES.EQUIPMENT_COMMITTEE, ROLES.UNIFORMS_COMMITTEE],
      },
    ],
  },
  {
    titleKey: 'sidebar.operations',
    icon: 'clipboard',
    basePaths: ['/projects', '/tours', '/resources'],
    items: [
      { path: '/projects', labelKey: 'nav.projects', roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE, ROLES.CONDUCTOR] },
      { path: '/tours', labelKey: 'nav.tours', roles: [ROLES.ADMIN, ROLES.BOARD] },
      { path: '/resources', labelKey: 'nav.resources', roles: [ROLES.ADMIN, ROLES.EQUIPMENT_COMMITTEE] },
    ],
  },
  {
    titleKey: 'sidebar.content',
    icon: 'fileText',
    basePaths: ['/wiki', '/outfits', '/performances', '/workflows'],
    items: [
      { path: '/wiki', labelKey: 'nav.wiki' },
      { path: '/outfits', labelKey: 'nav.outfits' },
      { path: '/performances', labelKey: 'nav.performances' },
      { path: '/workflows', labelKey: 'nav.workflows', roles: [ROLES.ADMIN] },
    ],
  },
  // Beheer was één blok van achttien onderdelen; wie een lid zocht, moest langs
  // de systeemstatus en het thema. Nu staat wat over de vereniging en haar
  // leden gaat apart van de instellingen van de applicatie.
  {
    titleKey: 'sidebar.association',
    icon: 'building',
    basePaths: [
      '/users',
      '/onboarding',
      '/uitnodigingen',
      '/orchestras',
      '/custom-fields',
      '/accounting',
      '/importeren',
      '/gdpr-admin',
    ],
    items: [
      { path: '/users', labelKey: 'nav.members', roles: [ROLES.ADMIN] },
      { path: '/onboarding', labelKey: 'nav.onboarding', roles: [ROLES.ADMIN] },
      { path: '/uitnodigingen', labelKey: 'nav.uitnodigingen', roles: [ROLES.ADMIN, ROLES.BOARD] },
      { path: '/orchestras', labelKey: 'nav.orchestras', roles: [ROLES.ADMIN] },
      { path: '/custom-fields', labelKey: 'nav.customFields', roles: [ROLES.ADMIN] },
      { path: '/accounting', labelKey: 'nav.accounting', roles: [ROLES.ADMIN] },
      { path: '/importeren', labelKey: 'nav.importeren', roles: [ROLES.ADMIN] },
      { path: '/gdpr-admin', labelKey: 'nav.gdprAdmin', roles: [ROLES.ADMIN] },
    ],
  },
  {
    titleKey: 'sidebar.admin',
    icon: 'settings',
    basePaths: [
      '/settings',
      '/modules',
      '/payment-settings',
      '/entra-sync',
      '/theme',
      '/changelog',
      '/audit-logs',
      '/health',
      '/multi-association',
    ],
    items: [
      { path: '/settings', labelKey: 'nav.settings', roles: [ROLES.ADMIN] },
      { path: '/modules', labelKey: 'nav.modules', roles: [ROLES.ADMIN] },
      { path: '/payment-settings', labelKey: 'nav.paymentSettings', roles: [ROLES.ADMIN] },
      { path: '/entra-sync', labelKey: 'nav.entraSync', roles: [ROLES.ADMIN] },
      { path: '/theme', labelKey: 'nav.theme', roles: [ROLES.ADMIN] },
      { path: '/changelog', labelKey: 'nav.changelog', roles: [ROLES.ADMIN] },
      { path: '/audit-logs', labelKey: 'nav.auditLogs', roles: [ROLES.ADMIN] },
      { path: '/health', labelKey: 'nav.health', roles: [ROLES.ADMIN] },
      {
        path: '/multi-association',
        labelKey: 'nav.multiAssociation',
        roles: [ROLES.ADMIN],
        alleenSuperbeheerder: true,
      },
    ],
  },
];

// Bottom tabs for mobile - the 4 most common sections + More
const mobileBottomTabs: { path: string; labelKey: string; icon: IconName; exact?: boolean }[] = [
  { path: '/', labelKey: 'nav.dashboard', icon: 'home', exact: true },
  { path: '/my-music', labelKey: 'nav.myMusic', icon: 'music' },
  { path: '/rehearsals', labelKey: 'nav.rehearsals', icon: 'calendar' },
  { path: '/members', labelKey: 'sidebar.members', icon: 'users' },
];

export default function Layout() {
  const { user } = useAuth();
  const uitloggen = useUitloggen();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation();
  const [brandSettings, setBrandSettings] = useState<AssociationSettings | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    return localStorage.getItem('sidebar-collapsed') === 'true';
  });

  // Initialize keyboard shortcuts
  useKeyboardShortcuts();

  // Global search state
  const { isOpen: isSearchOpen, open: openSearch, close: closeSearch } = useGlobalSearch();

  // Connect keyboard shortcuts to actions
  useShortcutEvent('openSearch', openSearch, [openSearch]);
  useShortcutEvent('close', closeSearch, [closeSearch]);

  // Close mobile menu on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  // Prevent body scroll when mobile menu is open
  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  // Persist sidebar collapsed state
  useEffect(() => {
    localStorage.setItem('sidebar-collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const handleRestartOnboarding = () => {
    if (user) {
      resetOnboarding(user.id);
      setShowOnboarding(true);
    }
  };

  // Wie eerst een eigen wachtwoord of tweestapsverificatie moet regelen, kan
  // alleen naar zijn profiel; de server weigert tot dan bijna elk verzoek.
  // Menu, zoeken, meldingen en de verenigingskiezer blijven dan weg: ze konden
  // niets laden en gaven elk een 403, en de huisstijl viel terug op "Tutti".
  const beperkt = !!user?.mustChangePassword || !!user?.tweestapInstellenVerplicht;

  const loadBrandSettings = () => {
    if (beperkt) return;
    getSettings()
      .then(setBrandSettings)
      .catch((error) => {
        console.warn('Failed to load brand settings:', error);
      });
  };

  useEffect(() => {
    loadBrandSettings();

    // Refresh brand when settings are updated from the Settings page
    const handler = () => loadBrandSettings();
    window.addEventListener('settings-updated', handler);
    return () => window.removeEventListener('settings-updated', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opnieuw laden zodra de beperking eraf is
  }, [beperkt]);

  const handleLogout = async () => {
    if (await uitloggen()) navigate('/login');
  };

  const userRole = user?.role || '';
  const { enabled: enabledModules } = useModules();
  const isSuperbeheerder = useIsSuperAdmin({ enabled: !beperkt }).data?.isSuperAdmin === true;

  // Filter nav groups op rol en op de modules die deze vereniging aan heeft.
  // Een groep waarvan alles wegvalt, verdwijnt zelf ook.
  const isItemVisible = (item: SidebarNavItem) => {
    if (item.roles && !item.roles.includes(userRole)) return false;
    if (item.alleenSuperbeheerder && !isSuperbeheerder) return false;
    return isPathVisible(item.path, enabledModules);
  };

  const visibleGroups = navGroups.filter((group) => group.items.some(isItemVisible));

  // Check if a group is active based on current path
  const isGroupActive = (group: SidebarNavGroup) => {
    // Special case for dashboard - exact match only
    if (group.basePaths.length === 1 && group.basePaths[0] === '/') {
      return location.pathname === '/';
    }
    return group.basePaths.some((p) => location.pathname.startsWith(p));
  };

  // Check if a bottom tab is active
  const isTabActive = (tab: (typeof mobileBottomTabs)[0]) => {
    if (tab.exact) return location.pathname === tab.path;
    return location.pathname.startsWith(tab.path);
  };

  // Check if current path is not covered by bottom tabs (for "More" highlight)
  const isMoreActive = !mobileBottomTabs.some((tab) => isTabActive(tab));

  return (
    <div className={`app app-with-sidebar ${sidebarCollapsed ? 'sidebar-is-collapsed' : ''}`}>
      <a href="#main-content" className="skip-to-content">
        {t('accessibility.skipToContent')}
      </a>

      {/* Top header bar */}
      <header className="app-header" aria-label={t('accessibility.mainNavigation')}>
        <div className="header-left">
          <button
            className="sidebar-toggle-btn desktop-only"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={
              sidebarCollapsed
                ? t('nav.expandSidebar', 'Zijbalk uitklappen')
                : t('nav.collapseSidebar', 'Zijbalk inklappen')
            }
          >
            <Icon name={sidebarCollapsed ? 'expand' : 'collapse'} size={20} />
          </button>
          <Link to="/" className="navbar-brand">
            {brandSettings?.logoUrl ? (
              <img
                src={brandSettings.logoUrl}
                alt=""
                style={{ width: '28px', height: '28px', objectFit: 'contain', borderRadius: '4px' }}
              />
            ) : (
              <Icon name="music" size={22} />
            )}
            <span className="navbar-naam">{brandSettings?.displayName || user?.associationName || 'Tutti'}</span>
          </Link>
        </div>

        <div className="header-right">
          <SyncStatusIndicator compact inHeader />
          {!beperkt && (
            <>
              <button
                className="header-search-btn"
                onClick={openSearch}
                title={t('search.placeholder', 'Zoeken (Cmd+K)')}
                aria-label={t('search.label', 'Zoeken')}
              >
                <Icon name="search" size={18} />
              </button>
              <NotificationBell />
              <RecentItems />
              <AssociationSwitcher />
            </>
          )}
          <DarkModeToggle />
          <Link
            to="/profile"
            className="user-info header-user-info"
            style={{ textDecoration: 'none', color: 'inherit' }}
          >
            <div className="user-name">
              {user?.firstName} {user?.lastName}
            </div>
            <div className="user-role">{user?.role && t(`roles.${user.role}`)}</div>
          </Link>
          <button className="btn btn-outline btn-sm" onClick={handleLogout}>
            {t('nav.logout')}
          </button>
        </div>
      </header>

      <div className="app-body">
        {/* Desktop sidebar navigation */}
        {!beperkt && (
          <aside
            className={`app-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}
            aria-label={t('accessibility.mainNavigation')}
          >
            <nav className="sidebar-main-nav">
              {visibleGroups.map((group) => {
                const active = isGroupActive(group);
                const isSingleItem = group.items.length === 1;
                const visibleItems = group.items.filter(isItemVisible);

                if (isSingleItem) {
                  // Single-item groups render as direct links
                  return (
                    <NavLink
                      key={group.titleKey}
                      to={visibleItems[0].path}
                      end={visibleItems[0].path === '/'}
                      className={({ isActive }) => `sidebar-direct-link ${isActive ? 'active' : ''}`}
                      title={sidebarCollapsed ? t(group.titleKey) : undefined}
                    >
                      <span className="sidebar-item-icon" aria-hidden="true">
                        <Icon name={group.icon} size={20} />
                      </span>
                      <span className="sidebar-item-label">{t(group.titleKey)}</span>
                    </NavLink>
                  );
                }

                // Multi-item groups render as collapsible sections
                return (
                  <div key={group.titleKey} className={`sidebar-group ${active ? 'active' : ''}`}>
                    <NavLink
                      to={visibleItems[0].path}
                      className={`sidebar-group-header ${active ? 'active' : ''}`}
                      title={sidebarCollapsed ? t(group.titleKey) : undefined}
                    >
                      <span className="sidebar-item-icon" aria-hidden="true">
                        <Icon name={group.icon} size={20} />
                      </span>
                      <span className="sidebar-item-label">{t(group.titleKey)}</span>
                      {visibleItems.length > 1 && (
                        <span className="sidebar-group-arrow" aria-hidden="true">
                          <Icon name={active ? 'chevronDown' : 'chevronRight'} size={14} />
                        </span>
                      )}
                    </NavLink>
                    {active && !sidebarCollapsed && (
                      <ul className="sidebar-group-items">
                        {visibleItems.map((item) => (
                          <li key={item.path}>
                            <NavLink
                              to={item.path}
                              className={({ isActive }) => `sidebar-sub-link ${isActive ? 'active' : ''}`}
                            >
                              {t(item.labelKey)}
                            </NavLink>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </nav>

            {/* Sidebar footer with secondary links */}
            <div className="sidebar-footer">
              <NavLink
                to="/user-guide"
                className={({ isActive }) => `sidebar-direct-link sidebar-footer-link ${isActive ? 'active' : ''}`}
                title={sidebarCollapsed ? t('nav.userGuide') : undefined}
              >
                <span className="sidebar-item-icon" aria-hidden="true">
                  <Icon name="book" size={18} />
                </span>
                <span className="sidebar-item-label">{t('nav.userGuide')}</span>
              </NavLink>
              <NavLink
                to="/profile"
                className={({ isActive }) => `sidebar-direct-link sidebar-footer-link ${isActive ? 'active' : ''}`}
                title={sidebarCollapsed ? t('nav.profile') : undefined}
              >
                <span className="sidebar-item-icon" aria-hidden="true">
                  <Icon name="user" size={18} />
                </span>
                <span className="sidebar-item-label">{t('nav.profile')}</span>
              </NavLink>
              <NavLink
                to="/privacy-settings"
                className={({ isActive }) => `sidebar-direct-link sidebar-footer-link ${isActive ? 'active' : ''}`}
                title={sidebarCollapsed ? t('nav.privacySettings') : undefined}
              >
                <span className="sidebar-item-icon" aria-hidden="true">
                  <Icon name="shield" size={18} />
                </span>
                <span className="sidebar-item-label">{t('nav.privacySettings')}</span>
              </NavLink>
              <NavLink
                to="/data-export"
                className={({ isActive }) => `sidebar-direct-link sidebar-footer-link ${isActive ? 'active' : ''}`}
                title={sidebarCollapsed ? t('nav.dataExport') : undefined}
              >
                <span className="sidebar-item-icon" aria-hidden="true">
                  <Icon name="download" size={18} />
                </span>
                <span className="sidebar-item-label">{t('nav.dataExport')}</span>
              </NavLink>
              <button
                className="sidebar-direct-link sidebar-footer-link"
                onClick={handleRestartOnboarding}
                title={sidebarCollapsed ? t('onboarding.menuItem') : undefined}
              >
                <span className="sidebar-item-icon" aria-hidden="true">
                  <Icon name="graduationCap" size={18} />
                </span>
                <span className="sidebar-item-label">{t('onboarding.menuItem')}</span>
              </button>
            </div>
          </aside>
        )}

        {/* Main content area */}
        <main id="main-content" className="main-content">
          <SectionErrorBoundary sectionName="Breadcrumbs" compact>
            <Breadcrumbs />
          </SectionErrorBoundary>
          {/*
            Deze grens vergeet zijn fout bij een paginawissel. Dat zit sinds
            #177 in SectionErrorBoundary zelf, die het huidige pad als resetKey
            oppikt - een sleutel hier zou hetzelfde doen, maar dan alleen voor
            deze ene plek en met een volledige hermontage in plaats van een
            reset. Zonder dat vergeten kreeg wie op een kapotte pagina belandde
            en daarna in het menu iets anders aanklikte, opnieuw "kon niet
            worden geladen" voor een pagina die niets mankeerde - terwijl dat
            menu juist de ontsnapping is die de grens hoort te bieden.
          */}
          <SectionErrorBoundary sectionName="Page Content">
            <Outlet />
          </SectionErrorBoundary>
        </main>
      </div>

      {/* Mobile bottom tab bar */}
      {!beperkt && (
        <nav className="mobile-bottom-tabs" aria-label={t('nav.mobileNavigation', 'Navigatie')}>
          {mobileBottomTabs.map((tab) => (
            <NavLink
              key={tab.path}
              to={tab.path}
              end={tab.exact}
              className={`bottom-tab ${isTabActive(tab) ? 'active' : ''}`}
            >
              <span className="bottom-tab-icon" aria-hidden="true">
                <Icon name={tab.icon} size={22} />
              </span>
              <span className="bottom-tab-label">{t(tab.labelKey)}</span>
            </NavLink>
          ))}
          <button
            className={`bottom-tab ${mobileMenuOpen ? 'active' : ''} ${isMoreActive ? 'active' : ''}`}
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label={t('nav.more', 'Meer')}
            aria-expanded={mobileMenuOpen}
          >
            <span className="bottom-tab-icon" aria-hidden="true">
              <Icon name="menu" size={22} />
            </span>
            <span className="bottom-tab-label">{t('nav.more', 'Meer')}</span>
          </button>
        </nav>
      )}

      {/* Mobile full menu overlay */}
      {mobileMenuOpen && (
        <>
          <div
            className="mobile-menu-overlay"
            onClick={() => setMobileMenuOpen(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setMobileMenuOpen(false);
              }
            }}
            role="presentation"
            aria-hidden="true"
          />
          <div className="mobile-menu-panel" role="dialog" aria-modal="true" aria-label={t('nav.mobileMenu', 'Menu')}>
            <div className="mobile-menu-header">
              <div className="mobile-user-info">
                <div className="user-name">
                  {user?.firstName} {user?.lastName}
                </div>
                <div className="user-role">{user?.role && t(`roles.${user.role}`)}</div>
              </div>
              <button
                className="btn btn-outline btn-sm btn-icon"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={t('nav.closeMenu')}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <nav className="mobile-menu-nav">
              {visibleGroups.map((group) => {
                const visibleItems = group.items.filter(isItemVisible);

                if (visibleItems.length === 1) {
                  return (
                    <NavLink
                      key={group.titleKey}
                      to={visibleItems[0].path}
                      end={visibleItems[0].path === '/'}
                      className={({ isActive }) => `mobile-menu-link ${isActive ? 'active' : ''}`}
                      onClick={() => setMobileMenuOpen(false)}
                    >
                      <span className="mobile-menu-icon" aria-hidden="true">
                        <Icon name={group.icon} size={20} />
                      </span>
                      {t(group.titleKey)}
                    </NavLink>
                  );
                }

                return (
                  <div key={group.titleKey} className="mobile-menu-group">
                    <div className="mobile-menu-group-title">
                      <span className="mobile-menu-icon" aria-hidden="true">
                        <Icon name={group.icon} size={20} />
                      </span>
                      {t(group.titleKey)}
                    </div>
                    {visibleItems.map((item) => (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        className={({ isActive }) => `mobile-menu-sublink ${isActive ? 'active' : ''}`}
                        onClick={() => setMobileMenuOpen(false)}
                      >
                        {t(item.labelKey)}
                      </NavLink>
                    ))}
                  </div>
                );
              })}
            </nav>
            <div className="mobile-menu-footer">
              <NavLink to="/user-guide" className="mobile-menu-link" onClick={() => setMobileMenuOpen(false)}>
                <span className="mobile-menu-icon" aria-hidden="true">
                  <Icon name="book" size={20} />
                </span>
                {t('nav.userGuide')}
              </NavLink>
              <NavLink to="/profile" className="mobile-menu-link" onClick={() => setMobileMenuOpen(false)}>
                <span className="mobile-menu-icon" aria-hidden="true">
                  <Icon name="user" size={20} />
                </span>
                {t('nav.profile')}
              </NavLink>
              <NavLink to="/privacy-settings" className="mobile-menu-link" onClick={() => setMobileMenuOpen(false)}>
                <span className="mobile-menu-icon" aria-hidden="true">
                  <Icon name="shield" size={20} />
                </span>
                {t('nav.privacySettings')}
              </NavLink>
              <NavLink to="/data-export" className="mobile-menu-link" onClick={() => setMobileMenuOpen(false)}>
                <span className="mobile-menu-icon" aria-hidden="true">
                  <Icon name="download" size={20} />
                </span>
                {t('nav.dataExport')}
              </NavLink>
              <div className="mobile-menu-actions">
                <DarkModeToggle />
                <button className="btn btn-outline btn-sm" onClick={handleLogout}>
                  {t('nav.logout')}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      <footer className="app-footer">
        <Link to="/accessibility" className="feedback-link">
          {t('accessibility.statement', 'Toegankelijkheid')}
        </Link>
        <PrivacyverklaringLink
          associationId={user?.associationId}
          className="feedback-link"
          ervoor={
            <span aria-hidden="true" style={{ margin: '0 0.5rem', color: 'var(--text-muted)' }}>
              |
            </span>
          }
        />
        <span aria-hidden="true" style={{ margin: '0 0.5rem', color: 'var(--text-muted)' }}>
          |
        </span>
        <a
          href="https://github.com/ruudsl/tutti/issues"
          target="_blank"
          rel="noopener noreferrer"
          className="feedback-link"
        >
          {t('feedback.linkText')}
        </a>
      </footer>

      {!beperkt && (
        <>
          <SectionErrorBoundary sectionName="Quick Actions" compact>
            <QuickActionsMenu onOpenSearch={openSearch} />
          </SectionErrorBoundary>

          <SectionErrorBoundary sectionName="Global Search" compact>
            <GlobalSearch isOpen={isSearchOpen} onClose={closeSearch} />
          </SectionErrorBoundary>
        </>
      )}

      <SectionErrorBoundary sectionName="Keyboard Shortcuts" compact>
        <KeyboardShortcutsHelp />
        <SequenceIndicator />
      </SectionErrorBoundary>

      <OnboardingTour forceShow={showOnboarding || undefined} onClose={() => setShowOnboarding(false)} />
    </div>
  );
}
