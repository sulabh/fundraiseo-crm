import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/montserrat/wght.css';
import '@fontsource-variable/montserrat/wght-italic.css';
import '@fontsource-variable/roboto/wght.css';
import '@fontsource-variable/roboto/wght-italic.css';
import './look.css';
import { ask, go, place, usePath } from './lib.ts';
import { HereBar } from './Here.tsx';
import { FrontDoor, type Hello } from './FrontDoor.tsx';
import { Shell } from './Shell.tsx';
import { StopPage } from './Extras.tsx';
import { Offline } from './PhoneApp.tsx';
import { buzzOff, forgetAll, isPhone, sendKept, waitingCalls } from './offline.ts';
import { Letter, PracticeBar } from './Practice.tsx';

const OUTSIDE = ['/', '/sign-in', '/ask', '/forgot', '/connect-phone'];
const LINKS = ['/open-my-door', '/new-password'];

function App() {
  const [hello, setHello] = useState<Hello | null>(null), [down, setDown] = useState(false), path = usePath();
  const refresh = useCallback(async () => {
    try {
      const h = await ask<Hello>('/api/hello'); place.here = !!h.here; setHello(h); setDown(false);
      if (h.stage === 'in' && OUTSIDE.includes(location.pathname)) go('/', true);
    } catch { setDown(true); }
  }, []);
  useEffect(() => { void refresh(); const on = () => { void refresh(); }; window.addEventListener('signed-out', on); return () => window.removeEventListener('signed-out', on); }, [refresh]);
  const inside = hello?.stage === 'in';
  useEffect(() => { if (hello && !inside) document.documentElement.dataset.night = 'false'; }, [hello, inside]);
  if (down) return <div className="app"><div className="backdrop" aria-hidden><div /></div><Offline again={refresh} /></div>;
  if (!hello) return <main className="wait full">One moment…</main>;
  const leave = async (id: number, sure = false) => { // today's list leaves the phone; calls that were not sent are asked about first
    if (!sure && waitingCalls().some((k) => k.who === id)) { await sendKept(id); if (waitingCalls().some((k) => k.who === id)) return false; }
    if (isPhone()) await buzzOff().catch(() => {}); forgetAll(true); await ask('/api/sign-out', {}).catch(() => {}); await refresh(); go('/sign-in'); return true;
  };
  if (path === '/stop') return <div className="app"><div className="backdrop" aria-hidden><div /></div><StopPage /></div>;
  const letter = hello.practice && /^\/practice-letter\/(\d+)$/.exec(path);
  return <div className={hello.practice || hello.here ? 'app practice' : 'app'}>
    <div className="backdrop" aria-hidden><div /></div>
    {letter ? <Letter id={letter[1]!} /> : inside && !LINKS.includes(path) ? <Shell practice={hello.practice} leave={leave} /> : <FrontDoor hello={hello} refresh={refresh} />}
    {hello.practice ? <PracticeBar stage={hello.stage} restart={async () => { await refresh(); go('/sign-in'); }} /> : hello.here ? <HereBar readAt={hello.here.readAt} /> : null}
  </div>;
}
if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
