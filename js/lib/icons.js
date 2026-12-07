// 간단한 선 아이콘(24×24)
const wrap = (inner) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const ICONS = {
  motion: wrap('<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/><path d="M3.5 8c-1 2.4-1 5.6 0 8"/><path d="M20.5 8c1 2.4 1 5.6 0 8"/>'),
  orientation: wrap('<circle cx="12" cy="12" r="9.5"/><path d="M15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z"/>'),
  camera: wrap('<path d="M4 7h3l2-2.5h6L17 7h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>'),
  mic: wrap('<rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3.5"/>'),
  check: wrap('<path d="M4.5 12.5l5 5 10-11"/>'),
  alert: wrap('<path d="M12 3.5l9.5 17h-19z"/><path d="M12 10v4.5"/><path d="M12 17.6v.1"/>'),
  qr: wrap('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.1M14 20h.1M17 20h4v-3"/>'),
  gauge: wrap('<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-6"/>'),
};
