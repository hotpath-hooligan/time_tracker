import type { ReactNode } from 'react';

/** Small line icons, drawn inline so they work offline and take the text color. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

export const TodayIcon = () => (
  <Icon>
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
    <path d="m9 15 2 2 4-4" />
  </Icon>
);

export const GoalsIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="1.5" fill="currentColor" />
  </Icon>
);

export const StatsIcon = () => (
  <Icon>
    <path d="M4 20h16" />
    <rect x="5.5" y="11" width="3" height="6" rx="1" />
    <rect x="10.5" y="6" width="3" height="11" rx="1" />
    <rect x="15.5" y="9" width="3" height="8" rx="1" />
  </Icon>
);

export const SettingsIcon = () => (
  <Icon>
    <path d="M10.3 3.5h3.4l.5 2.4 1.7 1 2.3-.8 1.7 2.9-1.8 1.6v2l1.8 1.6-1.7 2.9-2.3-.8-1.7 1-.5 2.4h-3.4l-.5-2.4-1.7-1-2.3.8-1.7-2.9 1.8-1.6v-2L4.1 9l1.7-2.9 2.3.8 1.7-1z" />
    <circle cx="12" cy="12" r="2.8" />
  </Icon>
);

export const ChevronDownIcon = () => (
  <Icon>
    <path d="m6 9 6 6 6-6" />
  </Icon>
);

/** Opens a list to choose from. */
export const SelectorIcon = () => (
  <Icon>
    <path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4" />
  </Icon>
);

export const ChevronLeftIcon = () => (
  <Icon>
    <path d="m15 6-6 6 6 6" />
  </Icon>
);

export const ChevronRightIcon = () => (
  <Icon>
    <path d="m9 6 6 6-6 6" />
  </Icon>
);

export const PlayIcon = () => (
  <Icon>
    <path d="M8 5.8v12.4a.8.8 0 0 0 1.2.7l10-6.2a.8.8 0 0 0 0-1.4l-10-6.2a.8.8 0 0 0-1.2.7z" fill="currentColor" />
  </Icon>
);

export const PauseIcon = () => (
  <Icon>
    <rect x="6.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
    <rect x="13.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
  </Icon>
);

export const CheckIcon = () => (
  <Icon>
    <path d="m5.5 12.5 4.5 4.5 8.5-9.5" />
  </Icon>
);

/** A streak. */
export const FlameIcon = () => (
  <Icon>
    <path
      d="M12.4 2.5c.4 3 2 4.7 3.8 6.4 1.9 1.8 3 3.7 3 5.9a7.2 7.2 0 0 1-14.4 0c0-2.2.9-3.9 2.2-5.2.1 2 .9 3.4 2.2 3.7 1.6.4 2.5-1 2-2.8-.9-3-.9-5.6 1.2-8z"
      fill="currentColor"
      stroke="none"
    />
  </Icon>
);

export const PlusIcon = () => (
  <Icon>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);

/** Opens a menu of more actions. */
export const MoreIcon = () => (
  <Icon>
    <circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none" />
  </Icon>
);

export const TodoIcon = () => (
  <Icon>
    <rect x="3.5" y="4.5" width="5" height="5" rx="1.2" />
    <path d="m4.8 7 1 1 1.6-1.8" />
    <rect x="3.5" y="14.5" width="5" height="5" rx="1.2" />
    <path d="M12 7h8.5M12 17h8.5" />
  </Icon>
);

export const EditIcon = () => (
  <Icon>
    <path d="M4.5 19.5h4L19 9l-4-4L4.5 15.5zM12.5 7.5l4 4" />
  </Icon>
);

export const UndoIcon = () => (
  <Icon>
    <path d="M8.5 13.5 4 9l4.5-4.5" />
    <path d="M4 9h10.5a5 5 0 0 1 0 10H11" />
  </Icon>
);

export const RedoIcon = () => (
  <Icon>
    <path d="M15.5 13.5 20 9l-4.5-4.5" />
    <path d="M20 9H9.5a5 5 0 0 0 0 10H13" />
  </Icon>
);

/** An item that has a description. */
export const NoteIcon = () => (
  <Icon>
    <path d="M5 7h14M5 12h14M5 17h8" />
  </Icon>
);

export const BulletListIcon = () => (
  <Icon>
    <path d="M10 6.5h10M10 12h10M10 17.5h10" />
    <circle cx="5" cy="6.5" r="1" fill="currentColor" />
    <circle cx="5" cy="12" r="1" fill="currentColor" />
    <circle cx="5" cy="17.5" r="1" fill="currentColor" />
  </Icon>
);

export const NumberedListIcon = () => (
  <Icon>
    <path d="M11 6.5h9M11 12h9M11 17.5h9" />
    <path d="m4 5.5 1.5-1V10M3.8 14.8c.6-1.2 2.9-1 2.7.4-.1.9-1.6 1.6-2.7 3.3h2.9" />
  </Icon>
);

export const CodeIcon = () => (
  <Icon>
    <path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14" />
  </Icon>
);

export const LinkIcon = () => (
  <Icon>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" />
  </Icon>
);
