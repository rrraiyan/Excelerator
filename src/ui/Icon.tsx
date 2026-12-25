const PATHS = {
  search: 'M17.5 11a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0m-1.5 5 4.5 4.5',
  funnel: 'M4 5h16l-6.2 7.5V19l-3.6-2v-4.5z',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  alert: 'M12 4 2.8 19.5h18.4zM12 10v4.5M12 17.2v.1',
  next: 'm9 5.5 6.5 6.5L9 18.5',
  previous: 'M15 5.5 8.5 12l6.5 6.5',
  close: 'm6 6 12 12M18 6 6 18',
  home: 'm4 11 8-7 8 7v9h-5.5v-6h-5v6H4z',
  arrow: 'M4 12h15M13 6l6 6-6 6',
  back: 'M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6',
  map: 'M4 5h6v5H4zM14 14h6v5h-6zM14 5h6v5h-6zM10 7.5h4M7 10v6.5h7',
  tune: 'M4 8h9M17 8h3M4 16h3M11 16h9M13 5.5v5M17 5.5v5M7 13.5v5M11 13.5v5',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  full: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  leave: 'M20 10h-6V4M14 10l6-6M4 14h6v6M10 14l-6 6',
  small: 'M4 7h16M4 11h16M4 15h16M4 19h10',
  foldLeft: 'M4 5h16v14H4zM9 5v14M16 9.5 13.5 12l2.5 2.5',
  openLeft: 'M4 5h16v14H4zM9 5v14M13.5 9.5 16 12l-2.5 2.5',
  foldRight: 'M4 5h16v14H4zM15 5v14M8 9.5l2.5 2.5L8 14.5',
  openRight: 'M4 5h16v14H4zM15 5v14M10.5 9.5 8 12l2.5 2.5',
  file: 'M6 3.5h8l4 4v13H6zM14 3.5v4h4',
  menu: 'M4 7h16M4 12h16M4 17h16',
}

export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
)
