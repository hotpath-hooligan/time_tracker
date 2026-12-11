import { useState } from 'react';
import { HashRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '../auth/auth';
import { usePwaUpdate } from './pwa';
import { SignInForm, SignInScreen } from '../features/auth/SignInScreen';
import { Modal } from '../ui/Modal';
import { TodayScreen } from '../features/today/TodayScreen';
import { TimerScreen } from '../features/timer/TimerScreen';
import { DayEditorScreen } from '../features/day-editor/DayEditorScreen';
import { RoutineScreen } from '../features/routine/RoutineScreen';
import { ApplyScreen } from '../features/apply/ApplyScreen';
import { GoalsScreen } from '../features/goals/GoalsScreen';
import { LabelScreen } from '../features/statistics/LabelScreen';
import { StatisticsScreen } from '../features/statistics/StatisticsScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { TimerBar } from '../features/timer/TimerBar';

const NAV = [
  { to: '/today', label: 'Today' },
  { to: '/routine', label: 'Routine' },
  { to: '/goals', label: 'Goals' },
  { to: '/statistics', label: 'Statistics' },
  { to: '/settings', label: 'Settings' },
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
  return (
    <HashRouter>
      {expired && <SessionEndedBanner />}
      <main className="screen">
        <Routes>
          <Route path="/" element={<Navigate to="/today" replace />} />
          <Route path="/today" element={<TodayScreen />} />
          <Route path="/timer" element={<TimerScreen />} />
          <Route path="/day/:date" element={<DayEditorScreen />} />
          <Route path="/routine" element={<RoutineScreen />} />
          <Route path="/apply" element={<ApplyScreen />} />
          <Route path="/goals" element={<GoalsScreen />} />
          <Route path="/statistics" element={<StatisticsScreen />} />
          <Route path="/labels/:labelId" element={<LabelScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="*" element={<Navigate to="/today" replace />} />
        </Routes>
      </main>
      <TimerBar />
      <nav className="tab-bar" aria-label="Main">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to}>
            {n.label}
          </NavLink>
        ))}
      </nav>
    </HashRouter>
  );
}

/** FR-10.4: the app keeps working on local data and asks the user to sign in again to sync. */
function SessionEndedBanner() {
  const [open, setOpen] = useState(false);
  // Signing in again clears `expired`, which unmounts this banner and its dialog.
  return (
    <div className="update-banner" role="status">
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
