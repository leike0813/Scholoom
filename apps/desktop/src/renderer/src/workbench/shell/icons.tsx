interface IconProps {
  className?: string;
}

function Svg({ className, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

export function IconPlus() {
  return (
    <Svg>
      <path
        d="M8 3v10M3 8h10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function IconLibrary() {
  return (
    <Svg>
      <path
        d="M3 3.5A1.5 1.5 0 0 1 4.5 2H13v11H4.5A1.5 1.5 0 0 0 3 14.5z M3 12V3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconSettings() {
  return (
    <Svg>
      <circle cx="8" cy="8" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function IconChat() {
  return (
    <Svg>
      <path
        d="M2.5 3h11v8h-7l-4 3z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconFolder() {
  return (
    <Svg>
      <path
        d="M1.5 3.5h4l1.5 2h7.5v7h-13z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconTasks() {
  return (
    <Svg>
      <path
        d="M2.5 4l1 1 2-2M2.5 9l1 1 2-2M2.5 14l1 1 2-2M8 4.5h6M8 9.5h6M8 14.5h6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconChevronLeft() {
  return (
    <Svg>
      <path
        d="M10 3 5 8l5 5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconChevronRight() {
  return (
    <Svg>
      <path
        d="M6 3l5 5-5 5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconChevronDown() {
  return (
    <Svg>
      <path
        d="M3 6l5 5 5-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconMore() {
  return (
    <Svg>
      <circle cx="3" cy="8" r="1.2" fill="currentColor" />
      <circle cx="8" cy="8" r="1.2" fill="currentColor" />
      <circle cx="13" cy="8" r="1.2" fill="currentColor" />
    </Svg>
  );
}

export function IconClose() {
  return (
    <Svg>
      <path
        d="m4 4 8 8M12 4l-8 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function IconTheme() {
  return (
    <Svg>
      <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" />
    </Svg>
  );
}

export function IconReader() {
  return (
    <Svg>
      <rect
        x="3"
        y="2"
        width="10"
        height="12"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path
        d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function IconEdit() {
  return (
    <Svg>
      <path
        d="M9.8 2.9l3.3 3.3L6 13.3H2.7V10z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M8.5 4.2l3.3 3.3" stroke="currentColor" strokeWidth="1.2" />
    </Svg>
  );
}

export function IconPreview() {
  return (
    <Svg>
      <path
        d="M1.5 8s2.4-4.2 6.5-4.2S14.5 8 14.5 8 12.1 12.2 8 12.2 1.5 8 1.5 8z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" strokeWidth="1.2" />
    </Svg>
  );
}

export function IconPaperclip() {
  return (
    <Svg>
      <path
        d="M8.5 14.5l-5-5c-1.1-1.1-1.1-2.9 0-4s2.9-1.1 4 0l6 6c1.9 1.9 1.9 5 0 6.9s-5 1.9-6.9 0l-6-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconSearch() {
  return (
    <Svg>
      <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </Svg>
  );
}

export function IconTag() {
  return (
    <Svg>
      <path
        d="M2 2h6l6 6-6 6-6-6z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <circle cx="5" cy="5" r="1" fill="currentColor" />
    </Svg>
  );
}

export function IconLink() {
  return (
    <Svg>
      <path
        d="m6 5 2-2a3 3 0 0 1 4 4l-2 2M6 7 4 9a3 3 0 0 0 4 4l2-2M5.5 10.5l5-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconFolderOpen() {
  return (
    <Svg>
      <path
        d="M1.5 3.5h4l1.5 2h5.5M1.5 5.5v7h12l1.5-5H4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconTune() {
  return (
    <Svg>
      <path
        d="M2 4.5h7M12.5 4.5H14M2 11.5h1.5M7 11.5h7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <circle cx="10.5" cy="4.5" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="5.5" cy="11.5" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
    </Svg>
  );
}

export function IconSidebarLeft() {
  return (
    <Svg>
      <rect
        x="1.5"
        y="2.5"
        width="13"
        height="11"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path d="M5.5 2.5v11" stroke="currentColor" strokeWidth="1.2" />
    </Svg>
  );
}

export function IconQuote() {
  return (
    <Svg>
      <path
        d="M3.5 6.5h3v3.5h-2.5v-1.5M9.5 6.5h3v3.5h-2.5v-1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.5 6.5c0-1.6.9-2.7 2.4-3.2M9.5 6.5c0-1.6.9-2.7 2.4-3.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function IconTrash() {
  return (
    <Svg>
      <path
        d="M2.5 4.2h11M6 4.2V2.7h4v1.5M4.2 4.2l.6 9.1h6.4l.6-9.1M6.6 6.8v4.3M9.4 6.8v4.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconRestore() {
  return (
    <Svg>
      <path
        d="M3.2 7.5a4.8 4.8 0 1 1 1.4 3.4M3.2 3.8v3.7h3.7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconSave() {
  return (
    <Svg>
      <path
        d="M3 2.5h8.2l1.8 1.8V13.5H3zM5.2 2.5v3.6h5V2.5M5.2 13.5V9.2h5.6v4.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconCode() {
  return (
    <Svg>
      <path
        d="M5.5 4.5 2.2 8l3.3 3.5M10.5 4.5 13.8 8l-3.3 3.5M9 3.5 7 12.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconSplit() {
  return (
    <Svg>
      <rect
        x="2"
        y="2.5"
        width="12"
        height="11"
        rx="1.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <path d="M8 2.5v11" stroke="currentColor" strokeWidth="1.3" />
    </Svg>
  );
}

export function IconZoomIn() {
  return (
    <Svg>
      <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M7 5v4M5 7h4M10.4 10.4 13.6 13.6"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function IconZoomOut() {
  return (
    <Svg>
      <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M5 7h4M10.4 10.4 13.6 13.6"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function IconBookmark() {
  return (
    <Svg>
      <path
        d="M4.2 2.5h7.6v11L8 10.7 4.2 13.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconNote() {
  return (
    <Svg>
      <path
        d="M3 2.5h10v8l-3 3H3zM10 10.5v3M10 10.5h3M5.3 5.5h5.4M5.3 8h3.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconHighlight() {
  return (
    <Svg>
      <path
        d="M3 13h10M4.5 10.2 9.8 4.9l2.3 2.3-5.3 5.3H4.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconStop() {
  return (
    <Svg>
      <rect
        x="3.5"
        y="3.5"
        width="9"
        height="9"
        rx="1.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </Svg>
  );
}

export function IconBackground() {
  return (
    <Svg>
      <rect
        x="2.2"
        y="4.8"
        width="8.6"
        height="8.6"
        rx="1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <path
        d="M5.5 4.8V2.6h8.3v8.3h-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconRefresh() {
  return (
    <Svg>
      <path
        d="M12.8 7.5a4.8 4.8 0 1 1-1.3-3.3M12.8 2.8v2.9h-2.9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconPlay() {
  return (
    <Svg>
      <path
        d="M4.5 3.2 12.5 8l-8 4.8z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconExternalLink() {
  return (
    <Svg>
      <path
        d="M9.2 2.8h4v4M13 3 7.5 8.5M6.8 3.5H3.2v9.3h9.3V9.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconLayers() {
  return (
    <Svg>
      <path
        d="M8 2.5 2.5 5.5 8 8.5l5.5-3zM2.5 8.2 8 11.2l5.5-3M2.5 10.8 8 13.8l5.5-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconFilter() {
  return (
    <Svg>
      <path
        d="M2.5 3.2h11l-4.2 5v4.6l-2.6-1.4V8.2z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconColumns() {
  return (
    <Svg>
      <rect
        x="2"
        y="2.5"
        width="12"
        height="11"
        rx="1.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <path d="M6 2.5v11M10 2.5v11" stroke="currentColor" strokeWidth="1.3" />
    </Svg>
  );
}

export function IconExpand() {
  return (
    <Svg>
      <path
        d="M9.5 2.8h3.7v3.7M13 3l-4 4M6.5 13.2H2.8V9.5M3 13l4-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconCollapse() {
  return (
    <Svg>
      <path
        d="M3.5 6.2 8 10.7l4.5-4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
