import { errorMessage } from '../../triplink/errors';
import React, { ReactNode, useEffect, useRef, useState } from 'react';
import { Alert, Button, CircularProgress, Container, Pagination, Stack, Typography } from '@mui/material';
import { useReactiveVar } from '@apollo/client';
import { sessionVar } from '../../../apollo/store';
import { useTranslation } from 'next-i18next';
export function Frame({ title, children }: { title: string; children: ReactNode }) {
	useTranslation('common');

	return (
		<Container maxWidth="lg" sx={{ py: { xs: 3, md: 6 }, minHeight: '50vh' }}>
			<Stack spacing={3}>
				<Typography variant="h4" component="h1">
					{title}
				</Typography>
				{children}
			</Stack>
		</Container>
	);
}
export function QueryState({
	loading,
	error,
	empty,
	retry,
	children,
}: {
	loading: boolean;
	error?: Error;
	empty?: boolean;
	retry?: () => unknown;
	children: ReactNode;
}) {
	const { t } = useTranslation('common');
	if (loading)
		return (
			<div role="status" data-browse-pending="true" style={{ padding: 32, textAlign: 'center' }}>
				<CircularProgress aria-label={t('Loading')} />
			</div>
		);
	if (error)
		return (
			<Alert severity="error" action={retry && <Button onClick={() => retry()}>{t('Retry')}</Button>}>
				{t(errorMessage(error), { defaultValue: t('Something went wrong!') })}
			</Alert>
		);
	if (empty) return <Alert severity="info">{t('No results')}</Alert>;
	return <>{children}</>;
}
export function Pager({
	total,
	page,
	limit = 12,
	onChange,
}: {
	total: number;
	page: number;
	limit?: number;
	onChange: (page: number) => void;
}) {
	const { t } = useTranslation('common');

	return total > limit ? (
		<Pagination
			aria-label={t('Pages')}
			getItemAriaLabel={(type, page) =>
				type === 'page'
					? t('Go to page {{page}}', { page })
					: t({ first: 'First page', last: 'Last page', next: 'Next page', previous: 'Previous page' }[type])
			}
			count={Math.ceil(total / limit)}
			page={page}
			onChange={(_, value) => onChange(value)}
		/>
	) : null;
}
// An empty list has one page as well.
export const lastPage = (total = 0, limit = 12) => Math.max(1, Math.ceil(total / limit));
// After the last record of the last page is gone, the list goes back to the page that is the last one now.
// Returns true until then, so that the list does not look empty.
export function useExistingPage(page: number, setPage: (page: number) => void, total?: number, limit = 12) {
	const last = lastPage(total, limit);
	const gone = total !== undefined && page > last;
	useEffect(() => {
		if (gone) setPage(last);
	}, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
	return gone;
}
// The place for one message. Actions that share it replace each other's message.
// With reveal, the page scrolls just far enough to show a new message that is not fully visible.
export function useMessage({ reveal = false } = {}) {
	// whole: the card with the message is scrolled into view first, so that its title is visible as well.
	const [notice, setNotice] = useState<{ severity: 'error' | 'success'; text: string; whole?: boolean } | null>(null);
	const { t } = useTranslation('common');
	const message = useRef<HTMLDivElement>(null);
	const seen = useRef(notice);
	// Runs after every change of the page, because a message can appear later than it was set, on a card that was loading.
	// It scrolls once for each message, and not again when an old one is shown in another form.
	useEffect(() => {
		if (!reveal || !message.current || seen.current === notice) return;
		seen.current = notice;
		if (notice?.whole) message.current.closest('.triplink-message-card')?.scrollIntoView({ block: 'nearest' });
		message.current.scrollIntoView({ block: 'nearest' });
	});
	return {
		setNotice,
		clear: () => setNotice(null),
		feedback: notice && (
			<Alert
				ref={message}
				className={reveal ? 'triplink-form-message' : undefined}
				severity={notice.severity}
				onClose={() => setNotice(null)}
			>
				{t(notice.text, { defaultValue: t('Something went wrong!') })}
			</Alert>
		),
	};
}
// success: the text after a success, which can depend on the answer of the API. Without a text, there is no message.
type Success<T> = string | null | ((result: T) => string);
export function useAction({
	reveal = false,
	message,
}: { reveal?: boolean; message?: ReturnType<typeof useMessage> } = {}) {
	const lock = useRef(false);
	const [busy, setBusy] = useState(false);
	const own = useMessage({ reveal });
	const { setNotice, clear, feedback } = message ?? own;
	async function run<T>(action: () => Promise<T>, success: Success<T> = 'Saved', whole = false) {
		if (lock.current) return;
		lock.current = true;
		setBusy(true);
		setNotice(null);
		try {
			const result = await action();
			const text = typeof success === 'function' ? success(result) : success;
			if (text !== null) setNotice({ severity: 'success', text, whole });
		} catch (error: unknown) {
			setNotice({ severity: 'error', text: errorMessage(error), whole });
		} finally {
			lock.current = false;
			setBusy(false);
		}
	}
	return { busy, run, clear, feedback };
}
// When the API refuses an action, the page is probably out of date. Without an answer, a reload would fail as well.
export async function reloadIfRefused<T>(work: () => Promise<T>, reload: () => Promise<unknown>) {
	try {
		return await work();
	} catch (error: unknown) {
		if ((error as { graphQLErrors?: unknown[] }).graphQLErrors?.length) await reload().catch(() => undefined);
		throw error;
	}
}
// Actions for a list of cards. The message is shown on the card that was used, or above the list when that card is gone.
// It goes away when the view (page, filter) changes.
export function useCardActions(ids: string[], view: string, reload: () => Promise<unknown>) {
	const [used, setUsed] = useState('');
	const { busy, run, clear, feedback } = useAction({ reveal: true });
	useEffect(() => clear(), [view]); // eslint-disable-line react-hooks/exhaustive-deps
	async function start<T>(
		id: string,
		work: () => Promise<T>,
		{ success, whole }: { success?: Success<T>; whole?: boolean } = {},
	) {
		// The message of an action that is still running belongs to its own card.
		if (busy) return;
		setUsed(id);
		await run(() => reloadIfRefused(work, reload), success, whole);
	}
	return {
		busy,
		clear,
		above: !ids.includes(used) && feedback,
		card: (id: string) => ({
			busy,
			run: <T,>(work: () => Promise<T>, options?: { success?: Success<T>; whole?: boolean }) =>
				start(id, work, options),
			// After "Cancel" nothing is sent. An older message goes away, because it would look like the answer.
			ask: (question: string, work: () => Promise<unknown>) => (window.confirm(question) ? start(id, work) : clear()),
			feedback: id === used && feedback,
		}),
	};
}
export type CardActions = ReturnType<ReturnType<typeof useCardActions>['card']>;
export const usePublicReady = () => ['authenticated', 'anonymous'].includes(useReactiveVar(sessionVar));
export const imageUrl = (path?: string | null) =>
	!path
		? '/img/profile/defaultUser.svg'
		: path.startsWith('/') && !path.startsWith('/uploads/')
		? path
		: `${process.env.REACT_APP_API_URL || 'http://localhost:3007'}/${path.replace(/^\//, '')}`;
export const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
export const displayDate = (iso?: string | null, locale = 'en') =>
	!iso || Number.isNaN(Date.parse(iso))
		? '—'
		: new Intl.DateTimeFormat(locale === 'kr' ? 'ko-KR' : locale === 'uz' ? 'uz-UZ' : locale, {
				dateStyle: 'medium',
				timeStyle: 'short',
		  }).format(new Date(iso));
