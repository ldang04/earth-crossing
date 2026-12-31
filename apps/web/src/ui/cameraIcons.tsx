/** An eye with a turn around it: how you look, and not the camera that takes postcards. */
export const LookAround = ({ size = 24 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3.200 11.500C5.300 8 8.400 6.200 12 6.200s6.700 1.800 8.800 5.300c-2.100 3.500-5.200 5.300-8.800 5.300s-6.700-1.800-8.800-5.300Z" />
    <circle cx="12" cy="11.500" r="2.500" fill="currentColor" />
    <path d="M7.500 20.300c2.900 1 6.100 1 9 0M15 18.300l1.700 1.900-2.200 1.600" />
  </svg>
);
