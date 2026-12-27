/* eslint-disable @next/next/no-img-element */
/** Official logo. "light" is the version for dark backgrounds. Files are in public/brand. */
export function Logo({ label, light }: { label: string; light?: boolean }) {
  return <img className="logo" src={light ? '/brand/logo-white.svg' : '/brand/logo.svg'} width={146} height={42} alt={label} />
}
