import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { BorrowIcon, BuyIcon, FreeIcon } from '../components/Icons';
import './Verification.css';

function getErrorMessage(error) {
  if (error.message?.includes('UW email') || error.message?.includes('not verified')) {
    return error.message;
  }

  switch (error.code) {
    case 'auth/popup-closed-by-user':
      return 'The sign-in window was closed. Please try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Please allow pop-ups and try again.';
    case 'auth/unauthorized-domain':
      return 'This website domain has not been added to Firebase authorized domains.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-in has not been enabled in Firebase Authentication yet.';
    case 'auth/network-request-failed':
      return 'A network error occurred. Check your connection and try again.';
    default:
      return error.code ? `Sign-in failed (${error.code}). Please try again.` : `Sign-in failed: ${error.message || 'Unknown error'}`;
  }
}

function CampusMap() {
  return (
    <div className="lp-map" aria-hidden="true">
      <svg className="lp-map-streets" viewBox="0 0 1000 520" preserveAspectRatio="xMidYMid slice">
        <rect width="1000" height="520" fill="#eceee8" />
        <path d="M0 360 C 220 330, 420 420, 640 380 S 900 300, 1000 320" stroke="#fff" strokeWidth="26" fill="none" />
        <path d="M300 0 C 320 160, 260 300, 330 520" stroke="#fff" strokeWidth="20" fill="none" />
        <path d="M720 0 L 690 520" stroke="#fff" strokeWidth="16" fill="none" />
        <path d="M0 140 L 1000 110" stroke="#fff" strokeWidth="12" fill="none" />
        <rect x="430" y="170" width="170" height="120" rx="14" fill="#dde3d6" />
        <rect x="90" y="190" width="140" height="110" rx="14" fill="#dde3d6" />
        <rect x="780" y="160" width="150" height="100" rx="14" fill="#dde3d6" />
        <circle cx="515" cy="230" r="34" fill="#cfd8c6" />
        <path d="M0 470 C 200 450, 380 500, 560 480 S 860 440, 1000 470 L 1000 520 L 0 520 Z" fill="#d6e4ef" />
      </svg>

      <div className="lp-pin lend" style={{ left: '22%', top: '30%' }}>
        <span className="lp-pin-dot" />
        <span className="lp-pin-card"><BorrowIcon /><span><b>Desk lamp</b><small>Borrow · Odegaard</small></span></span>
      </div>
      <div className="lp-pin sell" style={{ left: '58%', top: '20%' }}>
        <span className="lp-pin-dot" />
        <span className="lp-pin-card"><BuyIcon /><span><b>Mini fridge</b><small>$40 · West Campus</small></span></span>
      </div>
      <div className="lp-pin give lp-pin-hide-sm" style={{ left: '68%', top: '58%' }}>
        <span className="lp-pin-dot" />
        <span className="lp-pin-card"><FreeIcon /><span><b>INFO 201 textbook</b><small>Free · The Ave</small></span></span>
      </div>
      <div className="lp-pin give" style={{ left: '34%', top: '64%' }}>
        <span className="lp-pin-dot" />
        <span className="lp-pin-card"><FreeIcon /><span><b>Desk chair</b><small>Free · Red Square</small></span></span>
      </div>
    </div>
  );
}

// Fades landing sections up as they scroll into view (styles in motion.css).
function useScrollReveal(ready) {
  useEffect(() => {
    if (!ready) return undefined;
    const items = document.querySelectorAll('.lp-reveal');
    if (!('IntersectionObserver' in window)) {
      items.forEach((item) => item.classList.add('is-visible'));
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.15 });
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [ready]);
}

export default function Verification() {
  const { user, loading, signInWithGoogle } = useAuth();
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  useScrollReveal(!loading && !user);

  if (loading) {
    return <main className="verification-page"><p>Checking your sign-in...</p></main>;
  }

  if (user) {
    return <Navigate to="/map" replace />;
  }

  async function handleGoogleSignIn() {
    setError('');
    setSubmitting(true);

    try {
      await signInWithGoogle();
    } catch (signInError) {
      console.error('Google sign-in failed:', signInError);
      setError(getErrorMessage(signInError));
    } finally {
      setSubmitting(false);
    }
  }

  const signInLabel = submitting ? 'Signing in...' : 'Continue with Google';

  return (
    <div className="verification-page landing">
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <span className="lp-wordmark">Husky Share</span>
          <nav aria-label="Landing">
            <a href="#ways">Ways to share</a>
            <a href="#how">How it works</a>
          </nav>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <h1>Welcome to Husky Share</h1>
          <p className="lp-display">Borrow it. Buy it. Pass it on.</p>
          <p className="lp-lead">The campus marketplace for UW students. Lend what you are not using, find what you need, and pick it up a few minutes from class.</p>
          <div className="lp-cta">
            <button type="button" className="google-sign-in lp-button" onClick={handleGoogleSignIn} disabled={submitting}>
              {signInLabel}
            </button>
            <a className="lp-link" href="#how">How it works <span aria-hidden="true">›</span></a>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <p className="verification-note">Only verified UW email accounts ending in @uw.edu can access Husky Share.</p>
          <CampusMap />
        </section>

        <section className="lp-section" id="ways" aria-labelledby="lp-ways-title">
          <h2 id="lp-ways-title" className="lp-reveal">Three ways to share.</h2>
          <p className="lp-section-lead lp-reveal">Every listing is one of three kinds, each with its own color on the map.</p>
          <ul className="lp-tiles">
            <li className="lp-tile lend lp-reveal">
              <span className="lp-tile-icon"><BorrowIcon /></span>
              <p className="lp-tile-kind">Borrow</p>
              <h3>Use it for a weekend. Give it back.</h3>
              <p>Need a lamp for the quarter or a tripod for a shoot? Borrow it from another Husky and return it when you are done.</p>
              <p className="lp-tile-fact">Lenders earn 10 points, borrowers 5</p>
            </li>
            <li className="lp-tile sell lp-reveal">
              <span className="lp-tile-icon"><BuyIcon /></span>
              <p className="lp-tile-kind">Buy</p>
              <h3>Student prices. Campus pickup.</h3>
              <p>Furniture, textbooks and dorm gear from students nearby, at a price the seller sets.</p>
              <p className="lp-tile-fact">Send a request, meet at a pickup spot</p>
            </li>
            <li className="lp-tile give lp-reveal">
              <span className="lp-tile-icon"><FreeIcon /></span>
              <p className="lp-tile-kind">Free</p>
              <h3>Moving out? Pass it on.</h3>
              <p>Give things to someone who needs them instead of leaving them on the curb.</p>
              <p className="lp-tile-fact">Givers earn 15 points</p>
            </li>
          </ul>
        </section>

        <section className="lp-band" id="how" aria-labelledby="lp-how-title">
          <div className="lp-band-inner">
            <h2 id="lp-how-title" className="lp-reveal">How it works.</h2>
            <ol className="lp-steps">
              <li className="lp-reveal">
                <span className="lp-step-number" aria-hidden="true">01</span>
                <h3>Sign in with your UW account</h3>
                <p>Only @uw.edu accounts can join, so everyone you meet is part of the UW community.</p>
              </li>
              <li className="lp-reveal">
                <span className="lp-step-number" aria-hidden="true">02</span>
                <h3>Find or post on the campus map</h3>
                <p>Every item sits at a campus pickup area. Search by name or filter by Borrow, Buy or Free.</p>
              </li>
              <li className="lp-reveal">
                <span className="lp-step-number" aria-hidden="true">03</span>
                <h3>Meet up and rate each other</h3>
                <p>The owner approves your request and sets a pickup time. Ratings and points help reliable Huskies show up first.</p>
              </li>
            </ol>
          </div>
        </section>

        <section className="lp-final" aria-labelledby="lp-final-title">
          <h2 id="lp-final-title" className="lp-reveal">Your next desk chair is already on campus.</h2>
          <button type="button" className="google-sign-in lp-button" onClick={handleGoogleSignIn} disabled={submitting}>
            {signInLabel}
          </button>
        </section>
      </main>

      <footer className="lp-footer">
        <span>Husky Share</span>
        <span>Made by UW students, for the UW community.</span>
      </footer>
    </div>
  );
}
