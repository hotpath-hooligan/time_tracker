import { useEffect, useState } from 'react';
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../auth/auth';
import { usePwaUpdate } from './pwa';
import { SignInForm, SignInScreen } from '../features/auth/SignInScreen';
import { Modal } from '../ui/Modal';
import { TodayScreen } from '../features/today/TodayScreen';
import { TimerScreen } from '../features/timer/TimerScreen';
import { RoutineScreen } from '../features/routine/RoutineScreen';
import { ApplyScreen } from '../features/apply/ApplyScreen';
import { GoalScreen } from '../features/goals/GoalScreen';
import { GoalsScreen } from '../features/goals/GoalsScreen';
import { LabelScreen } from '../features/statistics/LabelScreen';
import { preloadCharts } from '../features/statistics/preloadCharts';
import { StatisticsScreen } from '../features/statistics/StatisticsScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { TimerBar } from '../features/timer/TimerBar';
import { TodoItemScreen } from '../features/todo/TodoItemScreen';
import { TodoListScreen } from '../features/todo/TodoListScreen';
import { TodoListsScreen } from '../features/todo/TodoListsScreen';
import { GoalsIcon, RoutineIcon, StatsIcon, TodayIcon, TodoIcon } from '../ui/icons';

/** The bottom bar. `also`: screens opened from that tab, so the tab stays lit there. */
const NAV = [
  // Settings opens from the gear on the Today screen.
  { to: '/today', label: 'Today', icon: <TodayIcon />, also: ['/settings'] },
  { to: '/statistics', label: 'Stats', icon: <StatsIcon />, also: ['/labels'] },
  { to: '/todo', label: 'Todo', icon: <TodoIcon />, also: [] },
  { to: '/routine', label: 'Routine', icon: <RoutineIcon />, also: ['/apply'] },
  { to: '/goals', label: 'Goals', icon: <GoalsIcon />, also: [] },
];

export function App() {
  const applyUpdate = usePwaUpdate();
  const auth = useAuth();

  return (
    <>
      {applyUpdate && (
        <div className="update-banner" role="status">
          Update available. <button onClick={applyUpdate}>Reload</button>
        </div>
      )}
      {auth.status === 'loading' && <main className="screen" aria-busy="true" />}
      {auth.status === 'signedOut' && <SignInScreen />}
      {/* Keyed by account, so nothing from one account's screens carries over to the next. */}
      {auth.status === 'signedIn' && <SignedInApp key={auth.session.user.id} expired={auth.session.expired} />}
    </>
  );
}

function SignedInApp({ expired }: { expired: boolean }) {
  useEffect(preloadCharts, []);
  return (
    <HashRouter>
      {expired && <SessionEndedBanner />}
      <main className="screen">
        <Routes>
          <Route path="/" element={<Navigate to="/today" replace />} />
          <Route path="/today" element={<TodayScreen />} />
          <Route path="/timer" element={<TimerScreen />} />
          <Route path="/day/:date" element={<DayRedirect />} />
          <Route path="/routine" element={<RoutineScreen />} />
          <Route path="/apply" element={<ApplyScreen />} />
          <Route path="/goals" element={<GoalsScreen />} />
          <Route path="/goals/:goalId" element={<GoalScreen />} />
          <Route path="/goals/:listId/:itemId" element={<TodoItemScreen />} />
          <Route path="/statistics" element={<StatisticsScreen />} />
          <Route path="/labels/:labelId" element={<LabelScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/todo" element={<TodoListsScreen />} />
          <Route path="/todo/:listId" element={<TodoListScreen />} />
          <Route path="/todo/:listId/:itemId" element={<TodoItemScreen />} />
          <Route path="*" element={<Navigate to="/today" replace />} />
        </Routes>
      </main>
      <TimerBar />
      <TabBar />
    </HashRouter>
  );
}

function TabBar() {
  const { pathname } = useLocation();
  // The Timer screen is a focus mode, with nothing else on screen.
  if (pathname === '/timer') return null;
  const under = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  return (
    <nav className="tab-bar" aria-label="Main">
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} className={({ isActive }) => (isActive || n.also.some(under) ? 'active' : undefined)}>
          {n.icon}
          <span>{n.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

/** FR-10.4: the app keeps working on local data and asks the user to sign in again to sync. */
function SessionEndedBanner() {
  const [open, setOpen] = useState(false);
  // Signing in again clears `expired`, which unmounts this banner and its dialog.
  return (
    <div className="update-banner warn" role="status">
      Your session ended. Changes are saved on this device and will sync after you sign in.{' '}
      <button onClick={() => setOpen(true)}>Sign in</button>
      {open && (
        <Modal title="Sign in to sync" onClose={() => setOpen(false)}>
          <SignInForm />
          <div className="actions">
            <span className="spacer" />
            <button onClick={() => setOpen(false)}>Not now</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Tasks are now edited on Today (hold a task), so the old Edit day links land there. */
function DayRedirect() {
  const { date } = useParams();
  return <Navigate to={`/today?date=${date}`} replace />;
}
