import React from 'react';
import { Routes, Route, Navigate, Outlet, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { LoginPage } from '../auth/LoginPage';
import { MainLayout } from '../layout/MainLayout';
import { LoadingScreen } from '../shared/LoadingScreen';
import { PageLoader } from '../shared/PageLoader';
import { ErrorBoundary } from '../shared/ErrorBoundary';
import { VerifyEmailPage } from '../auth/VerifyEmailPage';
import { auth } from '../../services/firebase';
import { REQUIRE_EMAIL_VERIFICATION } from '../../utils/authConfig';


// Each page is its own chunk, so phones download only what they open.
const RegisterPage = React.lazy(() => import('../auth/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const ClubDiscovery = React.lazy(() => import('../clubs/ClubDiscovery').then((m) => ({ default: m.ClubDiscovery })));
const ClubDetails = React.lazy(() => import('../clubs/ClubDetails').then((m) => ({ default: m.ClubDetails })));
const StudentAwardsPage = React.lazy(() => import('../certificates/StudentAwardsPage').then((m) => ({ default: m.StudentAwardsPage })));
const StudentFeedback = React.lazy(() => import('../feedback/StudentFeedback').then((m) => ({ default: m.StudentFeedback })));
const StudentLeaderboard = React.lazy(() => import('../leaderboard/StudentLeaderboard').then((m) => ({ default: m.StudentLeaderboard })));
const EventDiscovery = React.lazy(() => import('../events/EventDiscovery').then((m) => ({ default: m.EventDiscovery })));
const EventDetails = React.lazy(() => import('../events/EventDetails').then((m) => ({ default: m.EventDetails })));
const InviteResponsePage = React.lazy(() => import('../clubs/InviteResponsePage').then((m) => ({ default: m.InviteResponsePage })));
const ClubApprovalsPage = React.lazy(() => import('../officer/ClubApprovalsPage').then((m) => ({ default: m.ClubApprovalsPage })));
const ClubPrivateDocumentsPage = React.lazy(() => import('../officer/ClubPrivateDocumentsPage').then((m) => ({ default: m.ClubPrivateDocumentsPage })));
const ClubAwardsPage = React.lazy(() => import('../officer/ClubAwardsPage').then((m) => ({ default: m.ClubAwardsPage })));
const NotificationCenter = React.lazy(() => import('../notifications/NotificationCenter').then((m) => ({ default: m.NotificationCenter })));
const MessagingCenter = React.lazy(() => import('../messaging/MessagingCenter').then((m) => ({ default: m.MessagingCenter })));
const OfficerDashboard = React.lazy(() => import('../officer/OfficerDashboard').then((m) => ({ default: m.OfficerDashboard })));
const MemberManagement = React.lazy(() => import('../officer/MemberManagement').then((m) => ({ default: m.MemberManagement })));
const EventManagement = React.lazy(() => import('../officer/EventManagement').then((m) => ({ default: m.EventManagement })));
const AttendanceTracking = React.lazy(() => import('../officer/AttendanceTracking').then((m) => ({ default: m.AttendanceTracking })));
const QuizStudio = React.lazy(() => import('../quiz/QuizStudio').then((m) => ({ default: m.QuizStudio })));
const QuizHost = React.lazy(() => import('../quiz/QuizHost').then((m) => ({ default: m.QuizHost })));
const QuizPlay = React.lazy(() => import('../quiz/QuizPlay').then((m) => ({ default: m.QuizPlay })));
const AdminDashboard = React.lazy(() => import('../admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminRequestsPage = React.lazy(() => import('../admin/AdminDashboard').then((m) => ({ default: m.AdminRequestsPage })));
const AdminEventsMonitorPage = React.lazy(() => import('../admin/AdminDashboard').then((m) => ({ default: m.AdminEventsMonitorPage })));
const AdminClubsPage = React.lazy(() => import('../admin/AdminDashboard').then((m) => ({ default: m.AdminClubsPage })));
const AdminUsersPage = React.lazy(() => import('../admin/AdminDashboard').then((m) => ({ default: m.AdminUsersPage })));
const VenueManagement = React.lazy(() => import('../admin/VenueManagement').then((m) => ({ default: m.VenueManagement })));
const CreateContent = React.lazy(() => import('../officer/CreateContent').then((m) => ({ default: m.CreateContent })));
const UserProfilePage = React.lazy(() => import('../profile/UserProfilePage').then((m) => ({ default: m.UserProfilePage })));
const ReportsPage = React.lazy(() => import('../reports/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const HelpPage = React.lazy(() => import('../help/HelpPage').then((m) => ({ default: m.HelpPage })));
const Dashboard = React.lazy(() => import('../dashboard/Dashboard').then((m) => ({ default: m.Dashboard })));
const VerifyCertificatePage = React.lazy(() => import('../certificates/VerifyCertificatePage').then((m) => ({ default: m.VerifyCertificatePage })));
const AdminCertificatesPage = React.lazy(() => import('../admin/AdminCertificatesPage').then((m) => ({ default: m.AdminCertificatesPage })));
const AdminDocumentsPage = React.lazy(() => import('../admin/AdminDocumentsPage').then((m) => ({ default: m.AdminDocumentsPage })));
const FormsPage = React.lazy(() => import('../forms/FormsPage').then((m) => ({ default: m.FormsPage })));
const FormPage = React.lazy(() => import('../forms/FormPage').then((m) => ({ default: m.FormPage })));
const AdminFormsPage = React.lazy(() => import('../admin/AdminFormsPage').then((m) => ({ default: m.AdminFormsPage })));
const AdminFormEditor = React.lazy(() => import('../admin/AdminFormEditor').then((m) => ({ default: m.AdminFormEditor })));

// Role-aware Home Redirection
const Home: React.FC = () => {
    const { user } = useAuth();
    if (user?.role === 'CLUB_OFFICER') {
        return <Navigate to="/officer/dashboard" replace />;
    }
    if (user?.role === 'ADMINISTRATOR') {
        return <Navigate to="/admin/dashboard" replace />;
    }
    return <Navigate to="/dashboard" replace />;
};

// Role-aware Dashboard Route
const DashboardRoute: React.FC = () => {
    const { user } = useAuth();
    if (user?.role === 'CLUB_OFFICER') {
        return <Navigate to="/officer/dashboard" replace />;
    }
    if (user?.role === 'ADMINISTRATOR') {
        return <Navigate to="/admin/dashboard" replace />;
    }
    return <Dashboard />;
};

const Forbidden = () => {
    const { user } = useAuth();
    const home = user?.role === 'ADMINISTRATOR' ? '/admin/dashboard' : user?.role === 'CLUB_OFFICER' ? '/officer/dashboard' : user ? '/dashboard' : '/login';
    return (
        <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
            <div style={{ maxWidth: 440, width: '100%', textAlign: 'center', padding: '40px 32px', borderRadius: 20, background: 'var(--bg-card)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-card), var(--card-inset)', backdropFilter: 'blur(18px)' }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--accent-text)', marginBottom: 8 }}>Error 403</div>
                <h1 style={{ fontSize: 28, lineHeight: 1.15, margin: '0 0 10px' }}>This page is <span className="font-serif-accent" style={{ color: 'var(--accent-text)' }}>off limits</span></h1>
                <p style={{ color: 'var(--text-secondary)', fontSize: 15, margin: '0 0 24px' }}>
                    Your account doesn't have permission to open it. If you should have access, ask a campus administrator to update your role.
                </p>
                <Link to={home} style={{ display: 'inline-block', padding: '10px 20px', borderRadius: 10, background: 'var(--crimson)', color: '#fff', fontWeight: 500, boxShadow: 'var(--shadow-accent)' }}>
                    {user ? 'Back to my dashboard' : 'Go to sign in'}
                </Link>
            </div>
        </div>
    );
};

interface ProtectedRouteProps {
    allowedRoles?: string[];
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ allowedRoles }) => {
    const { user, loading } = useAuth();
    const location = useLocation();

    if (loading) return <LoadingScreen />;
    // Remember where they were going (e.g. an invitation link from an email) and come back after login.
    if (!user) return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;

    // Block unverified students/officers (admins are exempt so they can't lock themselves out)
    if (
        REQUIRE_EMAIL_VERIFICATION &&
        auth.currentUser &&
        !auth.currentUser.emailVerified &&
        user.role !== 'ADMINISTRATOR'
    ) {
        return <VerifyEmailPage />;
    }

    if (allowedRoles && !allowedRoles.includes(user.role)) {
        return <Navigate to="/forbidden" replace />;
    }

    return <Outlet />;
};

const PublicRoute: React.FC = () => {
    const { user, loading } = useAuth();
    const location = useLocation();
    // Return to the page they were heading for (e.g. an invitation link), but never to a role-restricted area.
    const rawFrom = (location.state as any)?.from;
    const from = typeof rawFrom === 'string' && !/^\/(officer|admin)(\/|$)/.test(rawFrom) ? rawFrom : undefined;

    // During sign-up the account exists before the profile is saved: keep the sign-up page mounted
    // (no loading screen, no redirect) until it finishes and shows its result.
    const signingUp = sessionStorage.getItem('cc_signup_in_progress') === '1';
    if (loading && !signingUp) return <LoadingScreen />;
    if (user && !signingUp) return <Navigate to={typeof from === 'string' && from.startsWith('/') ? from : '/dashboard'} replace />;

    return <Outlet />;
};

const LayoutWrapper: React.FC = () => (
    <MainLayout>
        <ErrorBoundary>
            <React.Suspense fallback={<PageLoader />}>
                <Outlet />
            </React.Suspense>
        </ErrorBoundary>
    </MainLayout>
);

export const AppRouter: React.FC = () => {
    return (
        <React.Suspense fallback={<LoadingScreen />}>
        <Routes>
            {/* Public Routes */}
            <Route element={<PublicRoute />}>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/login/clubofficer" element={<LoginPage mode="officer" />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/register/clubofficer" element={<RegisterPage mode="officer" />} />
            </Route>
            <Route path="/forbidden" element={<Forbidden />} />
            <Route path="/verify/:certificateId" element={<VerifyCertificatePage />} />

            {/* Protected Routes inside MainLayout */}
            <Route element={<ProtectedRoute />}>
                <Route element={<LayoutWrapper />}>
                    <Route path="/" element={<Home />} />
                    <Route path="/dashboard" element={<DashboardRoute />} />
                    <Route path="/clubs" element={<ClubDiscovery />} />
                    <Route path="/clubs/:clubId" element={<ClubDetails />} />
                    <Route path="/certificates" element={<StudentAwardsPage />} />
                    <Route path="/feedback" element={<StudentFeedback />} />
                    <Route path="/forms" element={<FormsPage />} />
                    <Route path="/forms/:formId" element={<FormPage />} />
                    <Route path="/leaderboard" element={<StudentLeaderboard />} />
                    <Route path="/events" element={<EventDiscovery />} />
                    <Route path="/events/:eventId" element={<EventDetails />} />
                    <Route path="/messages" element={<MessagingCenter />} />
                    <Route path="/notifications" element={<NotificationCenter />} />
                    <Route path="/invites/:inviteId" element={<InviteResponsePage />} />
                    <Route path="/profile" element={<UserProfilePage />} />
                    <Route path="/reports" element={<ReportsPage />} />
                    <Route path="/help" element={<HelpPage />} />
                    <Route path="/quiz/:quizId" element={<QuizPlay />} />

                    {/* Officer Specific Routes */}
                    <Route element={<ProtectedRoute allowedRoles={['CLUB_OFFICER', 'ADMINISTRATOR']} />}>
                        <Route path="/officer/dashboard" element={<OfficerDashboard />} />
                        <Route path="/officer/create-content" element={<CreateContent />} />
                        <Route path="/officer/members" element={<MemberManagement />} />
                        <Route path="/officer/events" element={<EventManagement />} />
                        <Route path="/officer/events/new" element={<EventManagement />} />
                        <Route path="/officer/events/:eventId" element={<EventManagement />} />
                        <Route path="/officer/attendance/:eventId" element={<AttendanceTracking />} />
                        <Route path="/officer/approvals" element={<ClubApprovalsPage />} />
                        <Route path="/officer/documents" element={<ClubPrivateDocumentsPage />} />
                        <Route path="/officer/certificates" element={<ClubAwardsPage />} />
                        <Route path="/officer/quiz/:eventId" element={<QuizStudio />} />
                        <Route path="/quiz/:quizId/host" element={<QuizHost />} />
                    </Route>

                    {/* Admin Only Routes */}
                    <Route element={<ProtectedRoute allowedRoles={['ADMINISTRATOR']} />}>
                        <Route path="/admin/dashboard" element={<AdminDashboard />} />
                        <Route path="/admin/requests" element={<AdminRequestsPage />} />
                        <Route path="/admin/events" element={<AdminEventsMonitorPage />} />
                        <Route path="/admin/clubs" element={<AdminClubsPage />} />
                        <Route path="/admin/users" element={<AdminUsersPage />} />
                        <Route path="/admin/venues" element={<VenueManagement />} />
                        <Route path="/admin/certificates" element={<AdminCertificatesPage />} />
                        <Route path="/admin/documents" element={<AdminDocumentsPage />} />
                        <Route path="/admin/forms" element={<AdminFormsPage />} />
                        <Route path="/admin/forms/:formId" element={<AdminFormEditor />} />
                    </Route>
                </Route>
            </Route>

            {/* Redirect unknown routes */}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
        </React.Suspense>
    );
};
