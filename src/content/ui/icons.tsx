import { OCTICONS } from './generated/icons';

export type IconName = keyof typeof OCTICONS;

export function Icon({ name, class: className, size = 16 }: { name: IconName; class?: string; size?: number }) {
  return (
    <svg
      class={className ? `octicon ${className}` : 'octicon'}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: OCTICONS[name] }}
    />
  );
}
