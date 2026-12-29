export const Moon = ({ size = 28 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.4 14.6A8.9 8.900 0 0 1 9.300 3.600c.2-.8-.5-1.300-1.200-1A10 10 0 1 0 21.400 15.900c.3-.8-.3-1.500-1-1.300Z" /><path fill="currentColor" d="m17 3.200.8 1.900 1.900.8-1.900.8L17 8.600l-.8-1.900-1.900-.8 1.900-.8Z" /></svg>;
export const Sun = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4.200" fill="currentColor" /><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400" />
  </svg>
);
