import type { ReactNode } from "react";

const Svg = ({ children, size = 24, box = 24 }: { children: ReactNode; size?: number; box?: number }) => (
  <svg width={size} height={size} viewBox={`0 0 ${box} ${box}`} fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const Shuffle = () => <Svg><path d="M3 7h3.2c2 0 3.2 1 4.3 2.6l3 4.8c1.1 1.6 2.3 2.6 4.3 2.6H21M3 17h3.2c1.4 0 2.4-.5 3.3-1.4M14.2 8.4C15 7.500 16 7 17.800 7H21" /><path d="m18.500 4.200 2.800 2.800-2.800 2.800M18.500 14.200l2.800 2.800-2.800 2.800" /></Svg>;
export const Pin = ({ size = 24 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.800c-4.500 0-8 3.500-8 7.800 0 5.400 6 11 7.300 12.200a1 1 0 0 0 1.400 0C14 20.600 20 15 20 9.600c0-4.300-3.500-7.800-8-7.800Zm0 10.900a3.100 3.100 0 1 1 0-6.200 3.100 3.100 0 0 1 0 6.200Z" /></svg>;
export const Arrow = () => <Svg><path d="M4.500 12h14.500M13 6l6 6-6 6" /></Svg>;
export const Chevron = () => <Svg size={20}><path d="M9.500 5.500 16 12l-6.500 6.500" /></Svg>;
export const Pencil = () => <Svg size={18}><path d="M4 20l1-4.500L16.500 4a2.100 2.100 0 0 1 3 3L8.500 19 4 20ZM14.500 6l3.300 3.300" /></Svg>;
export const TurnLeft = () => <Svg size={34}><path d="M17.500 5.500c-6-1.500-11.500 1.200-11.500 6 0 4 4 6.300 9.500 5.800" /><path d="m14.500 2.500 3.300 3-3 3.300" /></Svg>;
export const Copy = () => <Svg size={18}><rect x="8.500" y="8.500" width="12" height="12" rx="3" /><path d="M15.500 5.500A2 2 0 0 0 13.500 3.500h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2" /></Svg>;
export const Close = () => <Svg size={20}><path d="M6 6l12 12M18 6 6 18" /></Svg>;
export const Check = () => <Svg size={18}><path d="m5 12.500 4.500 4.500L19 7.500" /></Svg>;
export const Camera = ({ size = 28 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M9.300 3.800h5.400c.7 0 1.300.3 1.700.9l.9 1.400H19a3 3 0 0 1 3 3v8.100a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V9.100a3 3 0 0 1 3-3h1.700l.9-1.400c.4-.6 1-.9 1.700-.9ZM12 17.300a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9Zm0-2.200a2.300 2.300 0 1 0 0-4.600 2.300 2.300 0 0 0 0 4.600Z" /></svg>;
export const Bag = ({ size = 28 }: { size?: number }) => <Svg size={size}><path d="M8.500 6V5a3.500 3.500 0 0 1 7 0v1M5 12.500C5 8.500 7.500 6 12 6s7 2.500 7 6.500V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6.500ZM8.500 21v-5.500a1.500 1.500 0 0 1 1.500-1.500h4a1.500 1.500 0 0 1 1.500 1.500V21M9.500 10h5" /></Svg>;
export const Smile = ({ size = 28 }: { size?: number }) => <Svg size={size}><circle cx="12" cy="12" r="9" /><path d="M9 9.800v.6M15 9.800v.6M8.500 14.200c1.900 2.200 5.100 2.200 7 0" /></Svg>;
export const Door = () => <Svg size={20}><path d="M13.500 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6.500M10.500 12H20M16.500 8.500 20 12l-3.500 3.500" /></Svg>;
export const Heart = ({ size = 24 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 20.500S3 15.300 3 9.200C3 6.300 5.200 4.200 7.800 4.200c1.800 0 3.300.9 4.200 2.400.9-1.500 2.400-2.400 4.200-2.400 2.600 0 4.800 2.100 4.800 5 0 6.100-9 11.300-9 11.300Z" /></svg>;
export const Link = () => <Svg size={18}><path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.200 1.200M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.200-1.200" /></Svg>;

export const HairIcon = () => <svg width="34" height="34" viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M16 4C8.500 4 4.500 9.200 4.500 16v9c0 1.200.9 2 2 2h3c.9 0 1.500-.7 1.500-1.500V17c2.800-.6 4.600-2 5.800-4 1.200 2 2.600 3.300 4.200 4v8.500c0 .8.600 1.500 1.500 1.500h3c1.100 0 2-.8 2-2v-9C27.500 9.200 23.500 4 16 4Z" /></svg>;
export const EyesIcon = () => <svg width="34" height="34" viewBox="0 0 32 32" aria-hidden="true"><ellipse cx="10" cy="16" rx="4" ry="7" fill="currentColor" /><ellipse cx="22" cy="16" rx="4" ry="7" fill="currentColor" /><circle cx="8.700" cy="12.800" r="1.500" fill="#fff" /><circle cx="20.700" cy="12.800" r="1.500" fill="#fff" /></svg>;
export const ShirtIcon = () => <svg width="34" height="34" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.600" strokeLinejoin="round" aria-hidden="true"><path d="M11.500 5.500 4.500 9l2 6 3.500-1v12.500h12V14l3.500 1 2-6-7-3.500c-.8 2-2.400 3-4.500 3s-3.700-1-4.500-3Z" /></svg>;
export const FaceIcon = () => <svg width="34" height="34" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.600" strokeLinecap="round" aria-hidden="true"><circle cx="16" cy="16" r="11.500" /><path d="M12 12.800v1.200M20 12.800v1.200M11.500 18.800c2.300 3 6.700 3 9 0" /></svg>;

export const Plane = ({ size = 64 }: { size?: number }) => (
  <svg width={size} height={size * 0.72} viewBox="0 0 64 46" aria-hidden="true">
    <path d="M62 2 3 17l17 8.500Z" fill="#E2604B" />
    <path d="M62 2 20 25.500 27 43Z" fill="#B93A2B" />
    <path d="M62 2 27 43l5.500-13.200Z" fill="#8F2A20" />
    <path d="M62 2 32.500 29.800 48 37Z" fill="#D54835" />
  </svg>
);
