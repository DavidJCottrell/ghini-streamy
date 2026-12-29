import type { ReactNode } from 'react';

/** Every icon in the app, on a 24 by 24 grid. */
const icon = (paths: ReactNode, filled = false) =>
  function Icon() {
    return (
      <svg
        className="icon"
        viewBox="0 0 24 24"
        aria-hidden="true"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {paths}
      </svg>
    );
  };

export const AirPlayIcon = icon(<path d="M7 17H4V5h16v12h-3M12 14l5 6H7z" />);
export const BackIcon = icon(<path d="M15 5l-7 7 7 7" />);
export const CheckIcon = icon(<path d="M5 12.5l4.5 4.5L19 7.5" />);
export const CrossIcon = icon(<path d="M6 6l12 12M18 6L6 18" />);
export const DownloadIcon = icon(<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14" />);
export const ForwardIcon = icon(<path d="M13 6l7 6-7 6zM4 6l7 6-7 6z" />, true);
export const FullscreenIcon = icon(<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />);
const heart = <path d="M12 20S3.5 15 3.5 9A4.5 4.5 0 0112 7a4.5 4.5 0 018.5 2c0 6-8.5 11-8.5 11z" />;
export const HeartIcon = icon(heart);
export const HeartFilledIcon = icon(heart, true);
export const MutedIcon = icon(<path d="M4 10v4h4l5 4V6L8 10zM17 10l4 4M21 10l-4 4" />);
export const NextIcon = icon(<path d="M9 5l7 7-7 7" />);
export const PauseIcon = icon(<path d="M8 5v14M16 5v14" strokeWidth="4" />);
export const PipIcon = icon(<path d="M3 5h18v14H3zM12 12h6v4h-6z" />);
export const PlayIcon = icon(<path d="M7 4.5v15l12.5-7.5z" />, true);
export const QuestionIcon = icon(
  <path d="M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.2M12 16.8v.01" />,
);
export const RewindIcon = icon(<path d="M11 6L4 12l7 6zM20 6l-7 6 7 6z" />, true);
export const SearchIcon = icon(<path d="M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20" />);
export const UndoIcon = icon(<path d="M8 5L4 9l4 4M4 9h10a5.5 5.5 0 010 11H9" />);
export const VolumeIcon = icon(<path d="M4 10v4h4l5 4V6L8 10zM16.5 9a4.5 4.5 0 010 6" />);
export const WarningIcon = icon(<path d="M12 4L2.5 20h19zM12 10v4.5M12 17.2v.01" />);
