import { Link } from 'react-router-dom';
import { TYPE_ICONS } from '../components/Icons';

const OPTIONS = [
  { to: '/post/lend', label: 'Lend', hint: 'Someone borrows it and gives it back. You earn 10 points.', className: 'lend' },
  { to: '/post/sell', label: 'Sell', hint: 'Set a price. Buyers send you a request.', className: 'sell' },
  { to: '/post/give', label: 'Give', hint: 'Free to another Husky. You earn 15 points once it is picked up.', className: 'give' },
];

export default function PostItem() {
  return (
    <main className="page">
      <h1>Post an item</h1>
      <p className="post-intro">Choose one transaction type</p>
      <ul className="post-options">
        {OPTIONS.map((option) => {
          const Icon = TYPE_ICONS[option.className];
          return (
            <li key={option.to}>
              <Link to={option.to} className="post-option">
                <span className={`post-option-label ${option.className}`}>
                  <Icon />
                </span>
                <span className="post-option-text">
                  <span className={`post-option-title ${option.className}`}>{option.label}</span>
                  <span className="post-option-hint">{option.hint}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
