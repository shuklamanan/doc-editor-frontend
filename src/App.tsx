import { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from './store';
import { logout } from './store/authSlice';
import { Login } from './components/Login';
import { Register } from './components/Register';
import { Dashboard } from './components/Dashboard';
import { Editor } from './components/Editor';

function App() {
  const dispatch = useDispatch();
  const { isAuthenticated } = useSelector((state: RootState) => state.auth);
  
  const [view, setView] = useState<'login' | 'register' | 'dashboard' | 'editor'>('login');
  const [activeDocId, setActiveDocId] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthenticated) {
      if (view === 'login' || view === 'register') {
        setView('dashboard');
      }
    } else {
      setView('login');
      setActiveDocId(null);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    const handleGlobalLogout = () => {
      dispatch(logout());
    };
    window.addEventListener('auth-logout', handleGlobalLogout);
    return () => {
      window.removeEventListener('auth-logout', handleGlobalLogout);
    };
  }, [dispatch]);

  const handleOpenDocument = (docId: string) => {
    setActiveDocId(docId);
    setView('editor');
  };

  const handleBackToDashboard = () => {
    setActiveDocId(null);
    setView('dashboard');
  };

  if (view === 'login') {
    return <Login onSwitchToRegister={() => setView('register')} />;
  }

  if (view === 'register') {
    return <Register onSwitchToLogin={() => setView('login')} />;
  }

  if (view === 'editor' && activeDocId) {
    return <Editor documentId={activeDocId} onBack={handleBackToDashboard} />;
  }

  return <Dashboard onOpenDocument={handleOpenDocument} />;
}

export default App;
