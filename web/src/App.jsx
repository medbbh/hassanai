import { useEffect, useState } from 'react';
import Home from './pages/Home.jsx';
import Hassan from './pages/Hassan.jsx';
import HassanScreen from './pages/HassanScreen.jsx';
import Admin from './pages/Admin.jsx';
import Game from './pages/Game.jsx';
import Best from './pages/Best.jsx';
import GameHost, { PhotoHost } from './pages/GameHost.jsx';
import PhotoGame from './pages/PhotoGame.jsx';
import Record from './pages/Record.jsx';
import { HASSAN_ON } from './features.js';

// while Hassan is off, its addresses show the home page
const HASSAN_PAGES = {
  '/hassan': { title: 'حسان', Page: Hassan },
  '/hassan/screen': { title: 'حسان · الشاشة', Page: HassanScreen },
};

// addresses look like  site/#/game  so any static host works without extra settings
const PAGES = {
  '/': { title: 'بالحسانية', Page: Home },
  ...(HASSAN_ON ? HASSAN_PAGES : {}),
  '/admin': { title: 'الإدارة', Page: Admin },
  '/game': { title: 'لعبة الأمثال', Page: Game },
  '/game/best': { title: 'أحسن اللاعبين', Page: Best },
  '/game/host': { title: 'لعبة الأمثال · الشاشة', Page: GameHost },
  '/photo': { title: 'حليلك ذ اسمو', Page: PhotoGame },
  '/photo/host': { title: 'حليلك ذ اسمو · الشاشة', Page: PhotoHost },
  '/record': { title: 'التسجيل', Page: Record },  // not linked from the home page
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
