interface BrandMarkProps {
  size?: number;
}

export function BrandMark({ size = 24 }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#6D28D9" />
      <rect x="7" y="8" width="18" height="4" rx="1.5" fill="#FFFFFF" />
      <rect x="13" y="11" width="4" height="13" rx="1.5" fill="#FFFFFF" />
      <rect x="20" y="19" width="5" height="5" rx="1.5" fill="#DDD6FE" />
    </svg>
  );
}
