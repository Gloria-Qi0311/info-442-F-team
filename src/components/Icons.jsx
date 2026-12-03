// Line icons used across the UI. Decorative: screen readers read the text next to them.

function Svg({ children, size = 24 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function BorrowIcon(props) {
  return (
    <Svg {...props}>
      <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7M20 4v4.7h-4.7M20 12a8 8 0 0 1-13.7 5.6L4 15.3M4 20v-4.7h4.7" />
    </Svg>
  );
}

export function BuyIcon(props) {
  return (
    <Svg {...props}>
      <path d="M3 7h18l-2 12H5L3 7zM8 7V5a4 4 0 0 1 8 0v2" />
    </Svg>
  );
}

export function FreeIcon(props) {
  return (
    <Svg {...props}>
      <path d="M4 11h16v9H4zM2 7h20v4H2zM12 7v13M12 7c-2-4-6-4-6-1s6 1 6 1zm0 0c2-4 6-4 6-1s-6 1-6 1z" />
    </Svg>
  );
}

export function MapIcon(props) {
  return (
    <Svg {...props}>
      <path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" />
    </Svg>
  );
}

export function ManageIcon(props) {
  return (
    <Svg {...props}>
      <path d="M4 5h16v14H4zM4 13h5l1 2h4l1-2h5" />
    </Svg>
  );
}

export function AccountIcon(props) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </Svg>
  );
}

export function PlusIcon(props) {
  return (
    <Svg {...props}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

// Icon for each listing type, keyed the same way as the listing data.
export const TYPE_ICONS = { lend: BorrowIcon, sell: BuyIcon, give: FreeIcon };
