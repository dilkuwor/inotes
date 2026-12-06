import type { ReactNode } from 'react';

type Props = { size?: number; className?: string };

const icon = (paths: ReactNode) =>
  function Icon({ size = 20, className }: Props) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden
      >
        {paths}
      </svg>
    );
  };

export const BackIcon = icon(<path d="M15 18l-6-6 6-6" />);
export const UndoIcon = icon(
  <>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 010 11H11" />
  </>,
);
export const RedoIcon = icon(
  <>
    <path d="M15 14l5-5-5-5" />
    <path d="M20 9H9.5a5.5 5.5 0 000 11H13" />
  </>,
);
export const PenIcon = icon(
  <>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" />
  </>,
);
export const HighlighterIcon = icon(
  <>
    <path d="M9 11l-6 6v3h9l3-3" />
    <path d="M22 12l-4.6 4.6a2 2 0 01-2.8 0l-5.2-5.2a2 2 0 010-2.8L14 4" />
  </>,
);
export const EraserIcon = icon(
  <>
    <path d="M7 21l-4.3-4.3a1 1 0 010-1.4l10-10a1 1 0 011.4 0l5.6 5.6a1 1 0 010 1.4L11 21z" />
    <path d="M22 21H7" />
    <path d="M5 11l9 9" />
  </>,
);
export const LassoIcon = icon(
  <>
    <path d="M7 22a5 5 0 01-2-4" />
    <path d="M3.3 14A6.8 6.8 0 012 10c0-4.4 4.5-8 10-8s10 3.6 10 8-4.5 8-10 8a12 12 0 01-5-1" />
    <circle cx="5" cy="16" r="2" />
  </>,
);
export const TextIcon = icon(
  <>
    <path d="M4 7V4h16v3" />
    <path d="M9 20h6" />
    <path d="M12 4v16" />
  </>,
);
export const ImageIcon = icon(
  <>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="9" cy="9" r="2" />
    <path d="M21 15l-3.1-3.1a2 2 0 00-2.8 0L6 21" />
  </>,
);
export const MoreIcon = icon(
  <>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </>,
);
export const SidebarIcon = icon(
  <>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M9 3v18" />
  </>,
);
export const FocusIcon = icon(
  <path d="M8 3H5a2 2 0 00-2 2v3M21 8V5a2 2 0 00-2-2h-3M3 16v3a2 2 0 002 2h3M16 21h3a2 2 0 002-2v-3" />,
);
export const UnfocusIcon = icon(
  <path d="M8 3v3a2 2 0 01-2 2H3M21 8h-3a2 2 0 01-2-2V3M3 16h3a2 2 0 012 2v3M16 21v-3a2 2 0 012-2h3" />,
);
export const PlusIcon = icon(<path d="M12 5v14M5 12h14" />);
export const TrashIcon = icon(
  <>
    <path d="M3 6h18M8 6V4h8v2" />
    <path d="M19 6l-1 14H6L5 6" />
  </>,
);
export const CopyIcon = icon(
  <>
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1" />
  </>,
);
export const StarIcon = icon(<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" />);
export const DownloadIcon = icon(<path d="M12 3v12M7 10l5 5 5-5M5 21h14" />);
export const FileImportIcon = icon(
  <>
    <path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z" />
    <path d="M14 3v6h6M12 18v-6M9 15l3-3 3 3" />
  </>,
);
export const PaperIcon = icon(
  <>
    <path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z" />
    <path d="M14 3v6h6M8 13h8M8 17h8" />
  </>,
);
export const SearchIcon = icon(
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="M21 21l-4.3-4.3" />
  </>,
);
export const SettingsIcon = icon(<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />);
export const CloseIcon = icon(<path d="M18 6L6 18M6 6l12 12" />);
export const FitIcon = icon(<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4" />);
export const HandIcon = icon(
  <>
    <path d="M18 11V6a2 2 0 00-4 0M14 10V4a2 2 0 00-4 0v2M10 10.5V6a2 2 0 00-4 0v8" />
    <path d="M18 8a2 2 0 014 0v6a8 8 0 01-8 8h-2c-2.8 0-4.5-.9-5.9-2.3l-3.6-3.6a2 2 0 012.8-2.8L7 15" />
  </>,
);
export const BookIcon = icon(
  <>
    <path d="M4 19.5A2.5 2.5 0 016.5 17H20V2H6.5A2.5 2.5 0 004 4.5z" />
    <path d="M4 19.5A2.5 2.5 0 006.5 22H20v-5" />
  </>,
);
export const CheckIcon = icon(<path d="M20 6L9 17l-5-5" />);
export const FolderIcon = icon(<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />);
export const TagIcon = icon(
  <>
    <path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8z" />
    <circle cx="7.5" cy="7.5" r="1.5" />
  </>,
);
export const CloudIcon = icon(<path d="M7 18h10a4 4 0 00.6-8 6 6 0 00-11.4 1.5A3.3 3.3 0 007 18z" />);
export const CloudOffIcon = icon(
  <>
    <path d="M7 18h10a4 4 0 001.5-.3M20.6 13.6A4 4 0 0017.6 10a6 6 0 00-8.3-4.6M6.2 8.4A6 6 0 006.2 11.5 3.3 3.3 0 007 18" />
    <path d="M3 3l18 18" />
  </>,
);
export const SyncIcon = icon(<path d="M21 12a9 9 0 01-15.4 6.4L3 16M3 12a9 9 0 0115.4-6.4L21 8M21 3v5h-5M3 21v-5h5" />);
export const ShareIcon = icon(<path d="M12 3v13M7 8l5-5 5 5M5 14v5a2 2 0 002 2h10a2 2 0 002-2v-5" />);
export const SparkleIcon = icon(<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />);
export const RulerIcon = icon(
  <>
    <rect x="2" y="8" width="20" height="8" rx="1.5" transform="rotate(-30 12 12)" />
    <path d="M8.5 7.5l1 1.7M11.5 5.8l1 1.7M14.5 4.1l1 1.7" />
  </>,
);
export const ShapesIcon = icon(
  <>
    <circle cx="7" cy="7" r="4" />
    <rect x="13" y="13" width="8" height="8" rx="1" />
    <path d="M17 3l4 7h-8z" />
  </>,
);
export const CutIcon = icon(
  <>
    <circle cx="6" cy="18" r="3" />
    <circle cx="6" cy="6" r="3" />
    <path d="M8.1 8.1L20 20M8.1 15.9L20 4" />
  </>,
);
export const PasteIcon = icon(
  <>
    <rect x="6" y="4" width="12" height="17" rx="2" />
    <path d="M9 4V3h6v1" />
  </>,
);
export const CropIcon = icon(<path d="M6 2v14a2 2 0 002 2h14M2 6h14a2 2 0 012 2v14" />);
export const RotateIcon = icon(<path d="M21 12a9 9 0 11-3-6.7L21 8M21 3v5h-5" />);
export const InfoIcon = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </>,
);
export const RestoreIcon = icon(<path d="M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5" />);

export const ClockIcon = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </>,
);
export const InboxIcon = icon(
  <>
    <path d="M4 13l2.5-7h11L20 13v5a1 1 0 01-1 1H5a1 1 0 01-1-1z" />
    <path d="M4 13h4.5l1 2h5l1-2H20" />
  </>,
);
export const ChevronIcon = icon(<path d="M9 6l6 6-6 6" />);
export const SelectIcon = icon(
  <>
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <path d="M8.5 12l2.5 2.5 4.5-5" />
  </>,
);
export const SectionIcon = icon(
  <>
    <path d="M6 4h9a3 3 0 013 3v13H9a3 3 0 01-3-3z" />
    <path d="M18 8h2M18 12h2M18 16h2" />
  </>,
);
