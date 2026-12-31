import type { ReactElement } from 'react'
import type { RouteObject } from 'react-router'
import HabitationPage from '../features/habitation/HabitationPage'
import AppShell from '../components/AppShell'
import AtlasPage from '../features/atlas/AtlasPage'
import DashboardPage from '../features/dashboard/DashboardPage'
import DamagePage from '../features/damage/DamagePage'
import PriorityPage from '../features/priority/PriorityPage'
import ProposalsPage from '../features/proposals/ProposalsPage'
import QualityPage from '../features/quality/QualityPage'
import LoginPage from '../features/auth/LoginPage'
import RequireAuth, { RequireRole } from '../features/auth/RequireAuth'
import { SCREENS, type Screen } from '../features/auth/roles'
import ReviewPage from '../features/review/ReviewPage'
import WorkPage from '../features/work/WorkPage'
import { NotFoundPage, PageCrash } from './pages'

const screen = (name: Screen, page: ReactElement): RouteObject => ({
  path: SCREENS[name].path,
  element: <RequireRole screen={name}>{page}</RequireRole>,
  errorElement: <PageCrash />, // a fault in one page keeps the menu working
})

export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage />, errorElement: <PageCrash /> },
  {
    element: <RequireAuth><AppShell /></RequireAuth>,
    errorElement: <PageCrash />,
    children: [
      screen('atlas', <AtlasPage />), screen('habitation', <HabitationPage />), screen('work', <WorkPage />), screen('dashboard', <DashboardPage />), screen('review', <ReviewPage />),
      screen('priority', <PriorityPage />), screen('proposals', <ProposalsPage />), screen('damage', <DamagePage />), screen('dataQuality', <QualityPage />),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
