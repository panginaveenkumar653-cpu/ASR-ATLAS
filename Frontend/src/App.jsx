import { Navigate, Route, Routes } from 'react-router'
import AuthProvider, { useAuth } from './auth/AuthProvider.jsx'
import RequireRole from './auth/RequireRole.jsx'
import Layout from './components/Layout.jsx'
import { startPage } from './config/roles.js'
import LiveProvider from './live/LiveProvider.jsx'
import AtlasPage from './pages/AtlasPage.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import DataQualityPage from './pages/DataQualityPage.jsx'
import ComparisonPage from './pages/ComparisonPage.jsx'
import MyWorksPage from './pages/MyWorksPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import ProposalPage from './pages/ProposalPage.jsx'
import ProposalsPage from './pages/ProposalsPage.jsx'
import ProposePage from './pages/ProposePage.jsx'
import ReconciliationPage from './pages/ReconciliationPage.jsx'
import ReconciliationRowsPage from './pages/ReconciliationRowsPage.jsx'
import ReviewPage from './pages/ReviewPage.jsx'
import ReviewsPage from './pages/ReviewsPage.jsx'
import StaffListPage from './pages/StaffListPage.jsx'
import StaffPage from './pages/StaffPage.jsx'
import VillagePage from './pages/VillagePage.jsx'
import WorkPage from './pages/WorkPage.jsx'

const guard = (section, page) => <RequireRole section={section}>{page}</RequireRole>

function StartPage() {
  return <Navigate to={startPage(useAuth().user.role)} replace />
}

export default function App() {
  return (
    <AuthProvider>
      <LiveProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<StartPage />} />
            <Route path="dashboard" element={guard('dashboard', <DashboardPage />)} />
            <Route path="my-works" element={guard('my-works', <MyWorksPage />)} />
            <Route path="reviews" element={guard('reviews', <ReviewsPage />)} />
            <Route path="reviews/:id" element={guard('reviews', <ReviewPage />)} />
            <Route path="atlas" element={guard('atlas', <AtlasPage />)} />
            <Route path="villages/:id" element={guard('atlas', <VillagePage />)} />
            <Route path="works/:id" element={guard('atlas', <WorkPage />)} />
            <Route path="comparisons/:id" element={guard('atlas', <ComparisonPage />)} />
            <Route path="proposals" element={guard('proposals', <ProposalsPage />)} />
            <Route path="proposals/new" element={guard('proposals', <ProposePage />)} />
            <Route path="proposals/:id" element={guard('proposals', <ProposalPage />)} />
            <Route path="staff" element={guard('staff', <StaffListPage />)} />
            <Route path="staff/:id" element={guard('staff', <StaffPage />)} />
            <Route path="reconciliation" element={guard('reconciliation', <ReconciliationPage />)} />
            <Route path="reconciliation/:key" element={guard('reconciliation', <ReconciliationRowsPage />)} />
            <Route path="data-quality" element={guard('data-quality', <Navigate to="/data-quality/repeated-structure-ids" replace />)} />
            <Route path="data-quality/:key" element={guard('data-quality', <DataQualityPage />)} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </LiveProvider>
    </AuthProvider>
  )
}
