import { useRef } from 'react';

import { requestToken } from '../api/create-lead';

export function useLeadProtection() {
  const token = useRef<Promise<string | undefined> | null>(null);
  const website = useRef<HTMLInputElement>(null);

  function prepare() {
    token.current ??= requestToken().catch(() => undefined);
  }

  function take() {
    const pending = token.current;
    token.current = null;
    return { token: pending, website: website.current?.value ?? '' };
  }

  const field = (
    <input
      ref={website}
      type="text"
      name="website"
      autoComplete="off"
      tabIndex={-1}
      aria-hidden="true"
      className="hidden"
    />
  );
  return { prepare, take, field };
}
