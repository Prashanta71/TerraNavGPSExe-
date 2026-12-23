import React from 'react';

export const BrandLogo: React.FC<{ className?: string }> = ({ className = 'w-7 h-7' }) => {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="1.5"
        y="1.5"
        width="33"
        height="33"
        rx="7"
        fill="#0F172A"
        stroke="#334155"
        strokeWidth="1.5"
      />
      <circle
        cx="18"
        cy="18"
        r="10.5"
        stroke="#38BDF8"
        strokeWidth="1.5"
        strokeDasharray="3 2.2"
      />
      <circle cx="18" cy="18" r="5.5" stroke="#22C55E" strokeWidth="1.4" />
      <path d="M18 4.5V9.5M18 26.5V31.5M4.5 18H9.5M26.5 18H31.5" stroke="#FACC15" strokeWidth="1.6" strokeLinecap="round" />
      <polygon points="18,12 21.5,22 18,19.8 14.5,22" fill="#EF4444" />
    </svg>
  );
};
