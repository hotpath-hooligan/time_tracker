import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { bootAuth } from './auth/auth';
import { isGoogleSignInPopup } from './auth/google';
import { applyAccent } from './ui/accent';
// The calendar's base styles, before the app's own, which restyle it.
import 'react-day-picker/style.css';
import './index.css';

applyAccent();

const root = createRoot(document.getElementById('root')!);

if (isGoogleSignInPopup()) {
  // The Google sign-in popup returned here. Importing the plugin (via ./auth/google) hands the
  // token to the app window and closes this one. Don't start the app in the popup.
  root.render(<p className="screen muted">Finishing sign-in…</p>);
} else {
  bootAuth().catch((err: unknown) => {
    console.error('Could not open the account', err);
    root.render(<p className="screen error">The app could not open your data. Reload to try again.</p>);
  });
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
