import { makeVar } from '@apollo/client';
import { Member } from '../libs/types/triplink';
import type { SignOutReason } from '../libs/auth/runtime';
export const accessTokenVar = makeVar('');
export const sessionVar = makeVar<'loading' | 'authenticated' | 'anonymous' | 'error'>('loading');
export const sessionErrorVar = makeVar('');
// Why the website signed the member out. Empty after an own logout.
export const signedOutVar = makeVar<SignOutReason | ''>('');
export const memberVar = makeVar<Member | null>(null);
export const socketVar = makeVar<WebSocket | undefined>(undefined);
