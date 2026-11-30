import { BrowserRouter as Router } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { ThemeModeProvider } from './context/ThemeModeContext';
import { ThemeSync } from './components/shared/ThemeSync';
import { AppRouter } from './components/navigation/AppRouter';
import { ErrorBoundary } from './components/shared/ErrorBoundary';

function App() {
  return (
    <ThemeModeProvider>
      <ErrorBoundary>
        <Router>
          <AuthProvider>
            <ThemeSync />
            <ToastProvider>
              <AppRouter />
            </ToastProvider>
          </AuthProvider>
        </Router>
      </ErrorBoundary>
    </ThemeModeProvider>
  );
}

export default App;
