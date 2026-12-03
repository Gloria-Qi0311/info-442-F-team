import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { watchUnviewedRequestCount } from '../data/requests';
import { AccountIcon, BorrowIcon, ManageIcon, MapIcon } from './Icons';

const LINKS = [
  { to: '/map', label: 'Map', Icon: MapIcon },
  { to: '/manage', label: 'Manage', Icon: ManageIcon },
  { to: '/account', label: 'My Account', Icon: AccountIcon },
];

export default function HomeBar() {
  const { user } = useAuth();
  const [unviewedCount, setUnviewedCount] = useState(0);

  // H4: number of unviewed requests on the user's listings, shown on "Manage".
  useEffect(() => {
    if (!user) {
      setUnviewedCount(0);
      return undefined;
    }
    return watchUnviewedRequestCount(user.uid, setUnviewedCount);
  }, [user]);

  return (
    <nav className="home-bar" aria-label="Main">
      {/* Shown on wider screens only, where the home bar sits at the top. */}
      <Link to="/map" className="home-bar-brand" tabIndex={-1} aria-hidden="true">
        <span className="home-bar-brand-mark"><BorrowIcon size={20} /></span>
        Husky Share
      </Link>
      {LINKS.map((link) => {
        const { to, label, Icon } = link;
        return (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) => (isActive ? 'home-bar-link active' : 'home-bar-link')}
        >
          <span className="home-bar-icon">
            <Icon />
            {to === '/manage' && unviewedCount > 0 && (
              <span className="home-bar-badge" aria-label={`${unviewedCount} unviewed requests`}>
                {unviewedCount}
              </span>
            )}
          </span>
          {label}
        </NavLink>
        );
      })}
    </nav>
  );
}
