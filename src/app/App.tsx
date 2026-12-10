import { HashRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { usePwaUpdate } from './pwa';
import { TodayScreen } from '../features/today/TodayScreen';
import { TimerScreen } from '../features/timer/TimerScreen';
import { DayEditorScreen } from '../features/day-editor/DayEditorScreen';
import { RoutineScreen } from '../features/routine/RoutineScreen';
import { ApplyScreen } from '../features/apply/ApplyScreen';
import { GoalsScreen } from '../features/goals/GoalsScreen';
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

  return (
    <HashRouter>
      {applyUpdate && (
        <div className="update-banner" role="status">
          Update available. <button onClick={applyUpdate}>Reload</button>
        </div>
      )}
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
