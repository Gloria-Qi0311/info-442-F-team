import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BorrowIcon } from './Icons';
import './PageTransition.css';

// Page transitions, decorative only (hidden from screen readers, never block
// clicks, all off when the system asks for reduced motion).
//
// - Switching between the main tabs (Map / Manage / My Account): slanted UW
//   purple bands sweep in from the left to cover the old page, then sweep out
//   to the right to reveal the new one, top band first.
// - Going one level deeper (list -> details -> form): the new page slides in
//   from the right. Going back up: it slides in from the left.
// - Only the URL's search or filter changing (the map's filters): no transition.

const TAB_PATHS = ['/map', '/manage', '/account', '/verify'];
const BANDS = [1.4, 0.7, 1.1, 1.9, 0.6, 1.3, 0.8, 1.7, 0.9, 1.2];
const COVER_MS = 360;

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// How deep a page sits, so moving between pages can read as "in" or "out".
function depth(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] === 'post') return parts.length + 1; // Post is opened from the map
  if (parts[0] === 'transactions') return 3;
  return parts.length;
}

function navKind(from, to) {
  if (from === to) return null;
  if (TAB_PATHS.includes(from) && TAB_PATHS.includes(to)) return 'tab';
  const a = depth(from);
  const b = depth(to);
  if (b > a) return 'push';
  if (b < a) return 'pop';
  return 'fade';
}

export default function PageTransition() {
  const location = useLocation();
  const navigate = useNavigate();
  const [phase, setPhase] = useState(null); // 'cover' | 'reveal' | null
  const [run, setRun] = useState(0);
  const previousPath = useRef(location.pathname);
  const covering = useRef(false);
  const timer = useRef(null);

  // Tab links: play the cover half first, then change page.
  useEffect(() => {
    function onClick(event) {
      if (prefersReducedMotion() || covering.current) return;
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest && event.target.closest('a[href]');
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (navKind(window.location.pathname, url.pathname) !== 'tab') return;

      event.preventDefault(); // React Router's Link skips its own navigation
      covering.current = true;
      setRun((count) => count + 1);
      setPhase('cover');
      timer.current = setTimeout(() => {
        navigate(url.pathname + url.search + url.hash);
      }, COVER_MS);
    }
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      clearTimeout(timer.current);
    };
  }, [navigate]);

  // On every page change: pick the motion for the new page before it paints.
  useLayoutEffect(() => {
    const kind = navKind(previousPath.current, location.pathname);
    previousPath.current = location.pathname;
    if (!kind) return;
    const root = document.documentElement;
    if (prefersReducedMotion()) {
      root.removeAttribute('data-nav');
      return;
    }
    root.setAttribute('data-nav', kind);
    if (kind === 'tab') {
      // Covered by a click: reveal now. Otherwise (back button, sign-in) the
      // bands start in place and only reveal.
      if (!covering.current) setRun((count) => count + 1);
      covering.current = false;
      setPhase('reveal');
    }
  }, [location.pathname]);

  if (!phase) return null;

  return (
    <div
      key={`${run}-${phase}`}
      className={`page-wipe page-wipe-${phase}`}
      aria-hidden="true"
      onAnimationEnd={(event) => {
        if (phase === 'reveal' && event.target.classList.contains('page-wipe-last')) setPhase(null);
      }}
    >
      <div className="page-wipe-bands">
        {BANDS.map((grow, i) => (
          <span
            key={i}
            className={`page-wipe-band page-wipe-shade-${i % 4}${i === BANDS.length - 1 ? ' page-wipe-last' : ''}`}
            style={{ '--i': i, '--grow': grow }}
          />
        ))}
      </div>
      <span className="page-wipe-logo"><BorrowIcon size={30} /></span>
    </div>
  );
}
