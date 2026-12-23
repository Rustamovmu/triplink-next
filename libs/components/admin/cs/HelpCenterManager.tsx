import React, { useState } from 'react';
import { useMutation, useQuery } from '@apollo/client';
import {
	Button,
	Chip,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	MenuItem,
	Paper,
	Stack,
	TextField,
	Typography,
} from '@mui/material';
import { useTranslation } from 'next-i18next';
import {
	ADMIN_HELP_ENTRIES,
	CREATE_HELP_ENTRY,
	UPDATE_HELP_ENTRY,
	REMOVE_HELP_ENTRY,
} from '../../../../apollo/admin/triplink';
import { FaqTopic, HelpEntry, HelpKind, HelpStatus, totalOf } from '../../../types/triplink';
import {
	displayDate,
	lastPage,
	Pager,
	QueryState,
	reloadIfRefused,
	useAction,
	useCardActions,
	useExistingPage,
} from '../../triplink/Common';
import { topicLabels, topics } from '../../cs/Faq';
export default function HelpCenterManager({ kind }: { kind: HelpKind }) {
	const { t, i18n } = useTranslation('common');
	const form = useAction({ reveal: true });
	const [page, setPage] = useState(1);
	const [text, setText] = useState('');
	const [status, setStatus] = useState<HelpStatus | ''>('');
	const [filterTopic, setFilterTopic] = useState<FaqTopic | ''>('');
	const [editing, setEditing] = useState<HelpEntry | 'new' | null>(null);
	const [deleting, setDeleting] = useState<HelpEntry | null>(null);
	const [title, setTitle] = useState('');
	const [content, setContent] = useState('');
	const [topic, setTopic] = useState<FaqTopic>('OTHER');
	const [publication, setPublication] = useState<HelpStatus>('HOLD');
	const query = useQuery(ADMIN_HELP_ENTRIES, {
		variables: {
			input: {
				page,
				limit: 12,
				search: {
					noticeCategory: kind,
					...(status ? { noticeStatus: status } : {}),
					...(filterTopic ? { faqTopic: filterTopic } : {}),
					...(text.trim() ? { text: text.trim() } : {}),
				},
			},
		},
		fetchPolicy: 'network-only',
	});
	const [create] = useMutation(CREATE_HELP_ENTRY);
	const [update] = useMutation(UPDATE_HELP_ENTRY);
	const [remove] = useMutation(REMOVE_HELP_ENTRY);
	const list = query.data?.result.list ?? [];
	const gone = useExistingPage(page, setPage, query.data && totalOf(query.data.result));
	const actions = useCardActions(
		// After a failed reload no entries are shown, so the message is above the explanation of the list.
		query.error ? [] : list.map((entry) => entry._id),
		[text, status, filterTopic].join(),
		() => query.refetch(),
	);
	const busy = form.busy || actions.busy;
	const open = (entry: HelpEntry | 'new') => {
		form.clear();
		actions.clear();
		setEditing(entry);
		setTitle(entry === 'new' ? '' : entry.noticeTitle);
		setContent(entry === 'new' ? '' : entry.noticeContent);
		setTopic(entry === 'new' ? 'OTHER' : entry.faqTopic || 'OTHER');
		setPublication(entry === 'new' ? 'HOLD' : entry.noticeStatus);
	};
	// The list explains a failed reload itself.
	const reload = () => query.refetch().catch(() => undefined);
	const save = () =>
		form.run(async () => {
			if (!editing) return;
			const fields = {
				noticeTitle: title.trim(),
				noticeContent: content.trim(),
				noticeStatus: publication,
				...(kind === 'FAQ' ? { faqTopic: topic } : {}),
			};
			const isNew = editing === 'new';
			// The API refuses an edit when the entry was changed after it was opened. The typed text stays in the window.
			const { data } = isNew
				? await create({ variables: { input: { noticeCategory: kind, ...fields } } })
				: await reloadIfRefused(
						() =>
							update({
								variables: { input: { entryId: editing._id, ...fields, expectedUpdatedAt: editing.updatedAt } },
							}),
						reload,
				  );
			setEditing(null);
			// The window closes, so the message is shown on the entry.
			void actions.card(data?.result._id ?? '').run(
				async () => {
					const current = await reload();
					// A new FAQ is the last entry of the list, a new notice the first one.
					if (isNew && current) setPage(kind === 'FAQ' ? lastPage(totalOf(current.data.result)) : 1);
				},
				{ whole: true },
			);
		}, null);
	const removeEntry = (entry: HelpEntry) => {
		// The window closes first, so that the answer can be shown on the entry or above the list.
		setDeleting(null);
		void actions.card(entry._id).run(async () => {
			await remove({ variables: { entryId: entry._id } });
			await reload();
		});
	};
	return (
		<Stack spacing={2} className="triplink-help-center">
			<Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
				<TextField
					label={t('Search Help Center')}
					value={text}
					inputProps={{ maxLength: 100 }}
					onChange={(e) => {
						setText(e.target.value);
						setPage(1);
					}}
				/>
				<TextField
					select
					label={t('Publication status')}
					value={status}
					sx={{ minWidth: 180 }}
					onChange={(e) => {
						setStatus(e.target.value as HelpStatus | '');
						setPage(1);
					}}
				>
					<MenuItem value="">{t('All statuses')}</MenuItem>
					<MenuItem value="HOLD">{t('Draft')}</MenuItem>
					<MenuItem value="ACTIVE">{t('Published')}</MenuItem>
				</TextField>
				{kind === 'FAQ' && (
					<TextField
						select
						label={t('FAQ topic')}
						value={filterTopic}
						sx={{ minWidth: 180 }}
						onChange={(e) => {
							setFilterTopic(e.target.value as FaqTopic | '');
							setPage(1);
						}}
					>
						<MenuItem value="">{t('All topics')}</MenuItem>
						{topics.map((v) => (
							<MenuItem key={v} value={v}>
								{t(topicLabels[v])}
							</MenuItem>
						))}
					</TextField>
				)}
				<Button variant="contained" disabled={busy} onClick={() => open('new')}>
					{t(kind === 'FAQ' ? 'Create FAQ' : 'Create notice')}
				</Button>
			</Stack>
			{/* A new entry can be on a page that is still loading. */}
			{!query.loading && actions.above}
			<QueryState
				loading={gone || query.loading}
				error={query.error}
				empty={!list.length}
				retry={() => query.refetch()}
			>
				{list.map((entry) => (
					<Paper key={entry._id} variant="outlined" sx={{ p: 2 }} className="triplink-message-card">
						<Stack spacing={1}>
							<Typography variant="h6" sx={{ overflowWrap: 'anywhere' }}>
								{entry.noticeTitle}
							</Typography>
							<Stack direction="row" spacing={1}>
								<Chip label={t(entry.noticeStatus === 'HOLD' ? 'Draft' : 'Published')} />
								{entry.faqTopic && <Chip label={t(topicLabels[entry.faqTopic])} />}
							</Stack>
							<Typography variant="caption">
								{t('Created')}: {displayDate(entry.createdAt, i18n.language)} · {t('Updated')}: {displayDate(entry.updatedAt, i18n.language)}
							</Typography>
							<Stack direction="row" spacing={1} flexWrap="wrap">
								<Button disabled={busy} onClick={() => open(entry)}>
									{t('Edit')}
								</Button>
								<Button
									disabled={busy}
									onClick={() =>
										void actions.card(entry._id).run(async () => {
											const noticeStatus = entry.noticeStatus === 'ACTIVE' ? 'HOLD' : 'ACTIVE';
											await update({ variables: { input: { entryId: entry._id, noticeStatus } } });
											await reload();
										})
									}
								>
									{t(entry.noticeStatus === 'ACTIVE' ? 'Unpublish' : 'Publish')}
								</Button>
								<Button
									color="error"
									disabled={busy}
									onClick={() => {
										actions.clear();
										setDeleting(entry);
									}}
								>
									{t('Delete permanently')}
								</Button>
							</Stack>
							{actions.card(entry._id).feedback}
						</Stack>
					</Paper>
				))}
			</QueryState>
			<Pager
				total={totalOf(query.data?.result)}
				page={page}
				onChange={(value) => {
					actions.clear();
					setPage(value);
				}}
			/>
			<Dialog
				open={!!editing}
				onClose={() => {
					if (!form.busy) setEditing(null);
				}}
				fullWidth
				maxWidth="md"
				aria-labelledby="help-edit-title"
			>
				<DialogTitle id="help-edit-title">
					{t(editing === 'new' ? (kind === 'FAQ' ? 'Create FAQ' : 'Create notice') : 'Edit Help Center entry')}
				</DialogTitle>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						void save();
					}}
				>
					<DialogContent>
						<Stack spacing={3}>
							<TextField
								required
								label={t('Title')}
								value={title}
								onChange={(e) => setTitle(e.target.value)}
								inputProps={{ minLength: 3, maxLength: 150 }}
							/>
							<TextField
								required
								multiline
								minRows={6}
								maxRows={12}
								label={t('Content')}
								value={content}
								onChange={(e) => setContent(e.target.value)}
								inputProps={{ minLength: 3, maxLength: 10000 }}
							/>
							{kind === 'FAQ' && (
								<TextField
									select
									label={t('FAQ topic')}
									value={topic}
									onChange={(e) => setTopic(e.target.value as FaqTopic)}
								>
									{topics.map((v) => (
										<MenuItem key={v} value={v}>
											{t(topicLabels[v])}
										</MenuItem>
									))}
								</TextField>
							)}
							<TextField
								select
								label={t('Publication status')}
								value={publication}
								onChange={(e) => setPublication(e.target.value as HelpStatus)}
							>
								<MenuItem value="HOLD">{t('Draft')}</MenuItem>
								<MenuItem value="ACTIVE">{t('Published')}</MenuItem>
							</TextField>
							{form.feedback}
						</Stack>
					</DialogContent>
					<DialogActions>
						<Button disabled={form.busy} onClick={() => setEditing(null)}>
							{t('Cancel')}
						</Button>
						<Button
							type="submit"
							variant="contained"
							disabled={form.busy || title.trim().length < 3 || content.trim().length < 3}
						>
							{t('Save')}
						</Button>
					</DialogActions>
				</form>
			</Dialog>
			<Dialog open={!!deleting} onClose={() => setDeleting(null)} aria-labelledby="help-delete-title">
				<DialogTitle id="help-delete-title">{t('Delete permanently')}</DialogTitle>
				<DialogContent>
					<Typography>{t('Permanently delete this entry?')}</Typography>
					<Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{deleting?.noticeTitle}</Typography>
					<Typography>{t('This action cannot be undone.')}</Typography>
				</DialogContent>
				<DialogActions>
					<Button onClick={() => setDeleting(null)}>{t('Cancel')}</Button>
					<Button color="error" onClick={() => deleting && removeEntry(deleting)}>
						{t('Delete permanently')}
					</Button>
				</DialogActions>
			</Dialog>
		</Stack>
	);
}
