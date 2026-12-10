import { useEffect, useState } from 'react';
import Home from './pages/Home.jsx';

// addresses look like  site/#/game  so any static host works without extra settings
const PAGES = {
  '/': { title: 'بالحسانية', Page: Home },
};

function currentPath() {
  return window.location.hash.replace(/^#/, '') || '/';
}

export default function App() {
  const [path, setPath] = useState(currentPath);

  useEffect(() => {
    const changed = () => setPath(currentPath());
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);

  const { title, Page } = PAGES[path] || PAGES['/'];
  useEffect(() => {
    document.title = title;
    window.scrollTo(0, 0);
  }, [title]);

  return <Page />;
}
