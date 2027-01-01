/** A little bicycle, drawn to sit beside the other round tools. */
export const Bike = ({ size = 30 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="5.600" cy="15.800" r="3.900" /><circle cx="18.400" cy="15.800" r="3.900" />
    <path d="M5.600 15.800 9 9.300h6.700M11.400 15.800 8.200 7M11.400 15.800l4.300-6.500M18.400 15.800 15 5.700h2.500M6.500 7h3.300M5.600 15.800h5.800" />
  </svg>
);
/** Stepping down: an arrow off a line. */
export const HopOff = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 9.500C6.500 4.500 14 4 16 11.500v3M11.800 11l4.200 4.200 4.200-4.200M5 20h14" />
  </svg>
);
