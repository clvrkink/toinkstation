import { useCallback, useEffect, useState } from 'react';
import { AdminApp } from './components/AdminApp';
import { DeveloperApp } from './components/DeveloperApp';
import { StationApp } from './station/StationApp';

type RouteTarget = 'admin' | 'station' | 'developer';

function resolveRoute(pathname: string): RouteTarget {
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/developer')) return 'developer';
  return 'station';
}

export default function App() {
  const [route, setRoute] = useState<RouteTarget>(() =>
    resolveRoute(window.location.pathname)
  );

  useEffect(() => {
    if (window.location.pathname.startsWith('/station')) {
      window.history.replaceState(null, '', '/');
    }
    const onPopState = () => {
      setRoute(resolveRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.title =
      route === 'admin'
        ? 'Toink Admin'
        : route === 'developer'
          ? 'Toink Developer'
          : 'Toink Station — Daily Report';
  }, [route]);

  const navigate = useCallback((target: RouteTarget) => {
    const nextPath =
      target === 'admin' ? '/admin' : target === 'developer' ? '/developer' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    setRoute(target);
    window.scrollTo({ top: 0 });
  }, []);

  if (route === 'admin') {
    return (
      <AdminApp
        onOpenToinkStation={() => navigate('station')}
        onOpenToinkDeveloper={() => navigate('developer')}
      />
    );
  }

  if (route === 'developer') {
    return (
      <DeveloperApp
        onOpenToinkStation={() => navigate('station')}
        onOpenToinkAdmin={() => navigate('admin')}
      />
    );
  }

  return <StationApp />;
}
