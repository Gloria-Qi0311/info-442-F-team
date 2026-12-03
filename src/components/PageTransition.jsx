import { useLayoutEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import './PageTransition.css';

const STRIPES = 7;

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Page change transition: UW purple stripes cover the screen, then slide away
// one after another to reveal the new page. Runs when the path changes (not
// when only the map's search or filter in the URL changes). Decorative only:
// hidden from screen readers, never blocks clicks, off with reduced motion.
export default function PageTransition() {
  const { pathname } = useLocation();
  const [run, setRun] = useState(0);

  // Layout effect so the stripes are already in place on the first paint of
  // the new page, with no flash of the page before the wipe.
  useLayoutEffect(() => {
    if (!prefersReducedMotion()) setRun((count) => count + 1);
  }, [pathname]);

  if (run === 0) return null;

  return (
    <div
      key={run}
      className="page-wipe"
      aria-hidden="true"
      onAnimationEnd={(event) => {
        if (event.target.classList.contains('page-wipe-last')) setRun(0);
      }}
    >
      {Array.from({ length: STRIPES }, (_, i) => (
        <span
          key={i}
          className={i === STRIPES - 1 ? 'page-wipe-stripe page-wipe-last' : 'page-wipe-stripe'}
          style={{ '--i': i }}
        />
      ))}
      <span className="page-wipe-mark">Husky Share</span>
    </div>
  );
}
