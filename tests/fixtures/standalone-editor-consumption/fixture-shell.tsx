import type { ReactNode } from 'react';

export interface FixtureShellProps {
  path: string;
  theme: 'light' | 'dark';
  flush(): Promise<void>;
  children: ReactNode;
}

export function FixtureShell({ children }: FixtureShellProps) {
  return children;
}
