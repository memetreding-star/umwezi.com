import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Layout } from './components/layout/Layout';
import { HomePage } from './pages/HomePage';
import { AdminPage } from './pages/AdminPage';
import { NewsListingPage } from './pages/NewsPage';
import { NewsDetailPage } from './pages/NewsDetailPage';
import { OpportunitiesListingPage } from './pages/OpportunitiesPage';
import { JobsPage } from './pages/JobsPage';
import { OpportunityDetailPage } from './pages/OpportunityDetailPage';
import { SavedOpportunitiesPage } from './pages/SavedOpportunitiesPage';
import { ApplicationsPage } from './pages/ApplicationsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { ProfilePage } from './pages/ProfilePage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { AdminOverview } from './pages/admin/Overview';
import { NewsManagement } from './pages/admin/NewsManagement';
import { OpportunityManagement } from './pages/admin/OpportunityManagement';
import { ApplicationManagement } from './pages/admin/ApplicationManagement';
import { MessageManagement } from './pages/admin/MessageManagement';
import { HomepageManagement } from './pages/admin/HomepageManagement';
import { ReportsPage } from './pages/admin/Reports';
import { ActivityLogs } from './pages/admin/ActivityLogs';
import { PageManagement } from './pages/admin/PageManagement';
import { UserManagement } from './pages/admin/UserManagement';
import { NewsletterManagement } from './pages/admin/NewsletterManagement';
import { MediaManagement } from './pages/admin/MediaManagement';
import { SettingsManagement } from './pages/admin/Settings';
import { CategoryManagement } from './pages/admin/CategoryManagement';
import { SearchPage } from './pages/SearchPage';
import { StaticPage } from './pages/StaticPage';
import { ContactPage } from './pages/ContactPage';
import { OfflineIndicator } from './components/ui/OfflineIndicator';
import { CreatePasswordPage } from './pages/auth/CreatePasswordPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { VerifyIdentityPage } from './pages/auth/VerifyIdentityPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { PasswordUpdatedPage } from './pages/auth/PasswordUpdatedPage';

const routerBasename =
  typeof window !== 'undefined'&&
  (window.location.pathname === '/FRIDO'|| window.location.pathname.startsWith('/FRIDO/'))
    ? '/FRIDO': '/';

export default function App() {
  return (
    <Router basename={routerBasename}>
      <OfflineIndicator />
      <Routes>
        {/* Public Routes */}
        <Route path="/" element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="news" element={<NewsListingPage />} />
          <Route path="news/category/:category" element={<NewsListingPage />} />
          <Route path="news/:slug" element={<NewsDetailPage />} />

          <Route path="jobs" element={<JobsPage />} />
          <Route path="jobs/category/:subCategory" element={<JobsPage />} />
          <Route path="jobs/:slug" element={<OpportunityDetailPage />} />

          <Route path="scholarships" element={<OpportunitiesListingPage />} />
          <Route path="scholarships/category/:subCategory" element={<OpportunitiesListingPage />} />
          <Route path="scholarships/:slug" element={<OpportunityDetailPage />} />

          <Route path="tenders" element={<OpportunitiesListingPage />} />
          <Route path="tenders/category/:subCategory" element={<OpportunitiesListingPage />} />
          <Route path="tenders/:slug" element={<OpportunityDetailPage />} />

          <Route path="opportunities" element={<OpportunitiesListingPage />} />
          <Route path="opportunities/category/:subCategory" element={<OpportunitiesListingPage />} />
          <Route path="opportunities/:slug" element={<OpportunityDetailPage />} />

          <Route path="search" element={<SearchPage />} />
          <Route path="saved" element={<SavedOpportunitiesPage />} />
          <Route path="applications" element={<ApplicationsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="profile" element={<ProfilePage />} />

          <Route path="p/:slug" element={<StaticPage />} />
          <Route path="about" element={<StaticPage />} />
          <Route path="contact" element={<ContactPage />} />
          <Route path="privacy" element={<StaticPage />} />
          <Route path="terms" element={<StaticPage />} />
        </Route>

        {/* Admin Dashboard Routes */}
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<AdminOverview />} />
          <Route path="news" element={<NewsManagement />} />
          <Route path="jobs" element={<OpportunityManagement />} />
          <Route path="scholarships" element={<OpportunityManagement />} />
          <Route path="tenders" element={<OpportunityManagement />} />
          <Route path="opportunities" element={<OpportunityManagement />} />
          <Route path="applications" element={<ApplicationManagement />} />
          <Route path="messages" element={<MessageManagement />} />
          <Route path="categories" element={<CategoryManagement />} />
          <Route path="pages" element={<PageManagement />} />
          <Route path="users" element={<UserManagement />} />
          <Route path="newsletter" element={<NewsletterManagement />} />
          <Route path="media" element={<MediaManagement />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="logs" element={<ActivityLogs />} />
          <Route path="homepage" element={<HomepageManagement />} />
          <Route path="settings" element={<SettingsManagement />} />
          <Route path="*" element={<AdminOverview />} />
        </Route>

        {/* Unified Login, Sign Up & Auth Routes */}
        <Route path="/login" element={<AdminPage initialMode="login" />} />
        <Route path="/signup" element={<AdminPage initialMode="register" />} />
        <Route path="/register" element={<AdminPage initialMode="register" />} />
        <Route path="/admin/login" element={<AdminPage initialMode="login" />} />
        <Route path="/create-password" element={<CreatePasswordPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/verify-identity" element={<VerifyIdentityPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/password-updated" element={<PasswordUpdatedPage />} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}
