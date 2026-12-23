import { useTranslation } from 'next-i18next';
import React, { useState } from 'react';
import { useMutation, useQuery, useReactiveVar } from '@apollo/client';
import { Avatar, Button, Card, CardContent, MenuItem, Stack, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import RefreshOutlined from '@mui/icons-material/RefreshOutlined';
import SearchOutlined from '@mui/icons-material/SearchOutlined';
import { ADMIN_MEMBERS, ADMIN_MEMBER_UPDATE } from '../../../apollo/admin/triplink';
import { memberVar } from '../../../apollo/store';
import { Member, Role, MemberStatus, totalOf } from '../../types/triplink';
import { CardActions, imageUrl, Pager, QueryState, useCardActions } from './Common';
export function MemberRow({
	member,
	action,
	refetch,
}: {
	member: Member;
	action: CardActions;
	refetch: () => Promise<unknown>;
}) {
	const { t } = useTranslation('common');

	const current = useReactiveVar(memberVar);
	const [role, setRole] = useState(member.memberType);
	const [status, setStatus] = useState(member.memberStatus);
	const [nick, setNick] = useState(member.memberNick);
	const [update] = useMutation(ADMIN_MEMBER_UPDATE);
	// The API accepts 3–30 characters and keeps an older name that has another length.
	const newNick = nick.trim();
	const renamed = newNick !== member.memberNick;
	const newRole = role !== member.memberType;
	const newStatus = status !== member.memberStatus;
	return (
		<Card variant="outlined" className="admin-member-editor">
			<CardContent>
				<Stack spacing={2}>
					<Typography>
						{member.memberFullname || member.memberNick} · {member.memberTours} {t('tours ·')} {member.memberReviews}{' '}
						{t('reviews')}
					</Typography>
					<TextField
						label={t('Nickname')}
						value={nick}
						onChange={(e) => setNick(e.target.value)}
						inputProps={{ minLength: 3, maxLength: Math.max(30, member.memberNick.length) }}
					/>
					<Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
						<TextField
							select
							label={t('Role')}
							value={role}
							disabled={current?._id === member._id}
							onChange={(e) => setRole(e.target.value as Role)}
						>
							{['USER', 'AGENT', 'ADMIN'].map((value) => (
								<MenuItem key={value} value={value}>
									{t(String(value))}
								</MenuItem>
							))}
						</TextField>
						<TextField
							select
							label={t('Status')}
							value={status}
							disabled={current?._id === member._id}
							onChange={(e) => setStatus(e.target.value as MemberStatus)}
						>
							{['PENDING', 'ACTIVE', 'BLOCK', 'SUSPENDED', 'DELETE'].map((value) => (
								<MenuItem key={value} value={value}>
									{t(String(value))}
								</MenuItem>
							))}
						</TextField>
					</Stack>

					<div className="admin-editor-footer">
						<Button
							onClick={() => {
								setNick(member.memberNick);
								setRole(member.memberType);
								setStatus(member.memberStatus);
							}}
							disabled={action.busy}
						>
							{t('Reset changes')}
						</Button>
						<Button
							variant="contained"
							disabled={action.busy || (renamed ? newNick.length < 3 || newNick.length > 30 : !newRole && !newStatus)}
							onClick={() =>
								void action.run(async () => {
									await update({
										variables: {
											input: {
												memberId: member._id,
												// Only what was changed, because the member can have other values by now.
												...(renamed ? { memberNick: newNick } : {}),
												...(newRole ? { memberType: role } : {}),
												...(newStatus ? { memberStatus: status } : {}),
												// The API refuses the change when these are no longer the role and status of the member.
												...(newRole || newStatus
													? { expectedMemberType: member.memberType, expectedMemberStatus: member.memberStatus }
													: {}),
											},
										},
									});
									await refetch();
								})
							}
						>
							{t('Save member')}
						</Button>
					</div>
					{action.feedback}
				</Stack>
			</CardContent>
		</Card>
	);
}
export function AdminMembers() {
	const { t, i18n } = useTranslation('common');
	const [page, setPage] = useState(1);
	const [text, setText] = useState('');
	const [role, setRole] = useState<Role | ''>('');
	const [status, setStatus] = useState<MemberStatus | ''>('');
	const [limit, setLimit] = useState(12);
	const [editing, setEditing] = useState<string | null>(null);
	const query = useQuery(ADMIN_MEMBERS, {
		variables: {
			input: {
				page,
				limit,
				search: { text, ...(role ? { memberType: role } : {}), ...(status ? { memberStatus: status } : {}) },
			},
		},
		fetchPolicy: 'network-only',
		notifyOnNetworkStatusChange: true,
	});
	const members = query.data?.result.list || [];
	const total = totalOf(query.data?.result);
	const actions = useCardActions(
		// "Copy ID" has its message below the member, "Save member" in the open editor.
		// After a failed reload no members are shown, so the message is above the explanation of the table.
		query.error ? [] : members.flatMap((member) => [member._id, `editor-${member._id}`]),
		[page, limit, text, role, status, editing].join(),
		() => query.refetch(),
	);
	const copyId = async (memberId: string) => {
		try {
			await navigator.clipboard.writeText(memberId);
		} catch {
			// The browser explains this in technical English.
			throw new Error('Could not copy the member ID. Allow clipboard access in your browser and try again.');
		}
	};
	const clear = () => {
		setText('');
		setRole('');
		setStatus('');
		setPage(1);
		setEditing(null);
	};
	const date = (value: string) => {
		const parsed = new Date(value);
		return Number.isNaN(parsed.getTime())
			? '—'
			: parsed.toLocaleDateString(i18n.language === 'kr' ? 'ko-KR' : i18n.language === 'uz' ? 'uz-UZ' : i18n.language);
	};
	return (
		<section className="admin-members">
			<header className="admin-members-heading">
				<div>
					<h1>{t('Member management')}</h1>
					<p>{t('Manage accounts, permissions, and community access.')}</p>
				</div>
				<Button
					variant="outlined"
					startIcon={<RefreshOutlined />}
					disabled={query.loading || actions.busy}
					onClick={() => {
						actions.clear();
						// The table explains a failure.
						query.refetch().catch(() => undefined);
					}}
				>
					{t('Refresh')}
				</Button>
			</header>
			<div className="admin-member-summary">
				<div>
					<strong>{query.loading ? '—' : total}</strong>
					<span>{t('Matching members')}</span>
				</div>
				<div>
					<strong>{query.loading ? '—' : members.filter((m) => m.memberType === 'AGENT').length}</strong>
					<span>{t('Agents on this page')}</span>
				</div>
				<div>
					<strong>{query.loading ? '—' : members.filter((m) => m.memberStatus === 'PENDING').length}</strong>
					<span>{t('Pending on this page')}</span>
				</div>
				<p>{t('Review member access before changing a role or status.')}</p>
			</div>
			<div className="admin-member-directory">
				<div className="admin-member-filters">
					<TextField
						label={t('Search members')}
						value={text}
						InputProps={{ startAdornment: <SearchOutlined sx={{ mr: 1, color: '#69818a' }} /> }}
						onChange={(e) => {
							setText(e.target.value);
							setPage(1);
						}}
					/>
					<TextField
						select
						label={t('Role')}
						value={role}
						onChange={(e) => {
							setRole(e.target.value as Role | '');
							setPage(1);
						}}
					>
						<MenuItem value="">{t('All')}</MenuItem>
						{['USER', 'AGENT', 'ADMIN'].map((value) => (
							<MenuItem key={value} value={value}>
								{t(value)}
							</MenuItem>
						))}
					</TextField>
					<TextField
						select
						label={t('Status')}
						value={status}
						onChange={(e) => {
							setStatus(e.target.value as MemberStatus | '');
							setPage(1);
						}}
					>
						<MenuItem value="">{t('All')}</MenuItem>
						{['PENDING', 'ACTIVE', 'BLOCK', 'SUSPENDED', 'DELETE'].map((value) => (
							<MenuItem key={value} value={value}>
								{t(value)}
							</MenuItem>
						))}
					</TextField>
					<Button disabled={!text && !role && !status} onClick={clear}>
						{t('Clear filters')}
					</Button>
				</div>
				<div className="admin-member-quickfilters">
					<span>{t('Quick filters')}</span>
					{[
						['', 'All'],
						['PENDING', 'Pending review'],
						['BLOCK', 'Blocked'],
						['SUSPENDED', 'Suspended'],
					].map(([value, label]) => (
						<button
							key={value}
							type="button"
							aria-pressed={status === value}
							onClick={() => {
								setStatus(value as MemberStatus | '');
								setPage(1);
							}}
						>
							{t(label)}
						</button>
					))}
				</div>
				{actions.above}
				{/* While the table reloads, its rows and their messages stay in place. */}
				<QueryState
					loading={query.loading && !query.data}
					error={query.error}
					empty={!members.length}
					retry={() => query.refetch()}
				>
					<div className="admin-member-table-scroll">
						<table className="admin-member-table">
							<caption className="admin-sr-only">{t('Member management')}</caption>
							<thead>
								<tr>
									{['Member', 'Role', 'Status', 'Activity', 'Joined', 'Actions'].map((label) => (
										<th key={label} scope="col">
											{t(label)}
										</th>
									))}
								</tr>
							</thead>
							<tbody>
								{members.map((member) => (
									<React.Fragment key={member._id}>
										<tr>
											<td>
												<div className="admin-member-identity">
													<Avatar src={member.memberImage ? imageUrl(member.memberImage) : undefined} alt="">
														{member.memberNick.slice(0, 2).toUpperCase()}
													</Avatar>
													<div>
														<strong>{member.memberFullname || member.memberNick}</strong>
														<span>@{member.memberNick}</span>
														<small>{member.memberCountry || '—'}</small>
													</div>
												</div>
											</td>
											<td>
												<span className="admin-role">{t(member.memberType)}</span>
											</td>
											<td>
												<span className={`admin-status admin-status-${member.memberStatus.toLowerCase()}`}>
													{t(member.memberStatus === 'BLOCK' ? 'Blocked' : member.memberStatus)}
												</span>
											</td>
											<td>
												<div className="admin-member-activity">
													<span>
														{member.memberTours} {t('Tours')}
													</span>
													<span>
														{member.memberReviews} {t('Reviews')}
													</span>
												</div>
											</td>
											<td>{date(member.createdAt)}</td>
											<td>
												<div className="admin-member-actions">
													<Button
														variant="outlined"
														size="small"
														aria-expanded={editing === member._id}
														aria-controls={`editor-${member._id}`}
														onClick={() => setEditing(editing === member._id ? null : member._id)}
													>
														{t(editing === member._id ? 'Close' : 'Edit member')}
													</Button>
													{member.memberType !== 'ADMIN' && member.memberStatus === 'ACTIVE' && (
														<Link
															href={
																member.memberType === 'AGENT'
																	? `/agent/detail?agentId=${member._id}`
																	: `/member?memberId=${member._id}`
															}
														>
															{t('View profile')}
														</Link>
													)}
													<Button
														size="small"
														onClick={() =>
															void actions
																.card(member._id)
																.run(() => copyId(member._id), { success: 'Member ID copied' })
														}
													>
														{t('Copy ID')}
													</Button>
												</div>
											</td>
										</tr>
										{actions.card(member._id).feedback && (
											<tr>
												<td colSpan={6}>{actions.card(member._id).feedback}</td>
											</tr>
										)}
										{editing === member._id && (
											<tr>
												<td colSpan={6}>
													<div id={`editor-${member._id}`}>
														<MemberRow
															// Starts again with the current values after a change.
															key={member.updatedAt}
															member={member}
															action={actions.card(`editor-${member._id}`)}
															refetch={() => query.refetch().catch(() => undefined)}
														/>
													</div>
												</td>
											</tr>
										)}
									</React.Fragment>
								))}
							</tbody>
						</table>
					</div>
				</QueryState>
				<footer className="admin-member-pagination">
					<span>
						{t('Showing members')}{' '}
						{query.loading || !total ? '—' : `${(page - 1) * limit + 1}–${Math.min(page * limit, total)} / ${total}`}
					</span>
					<TextField
						select
						size="small"
						label={t('Rows per page')}
						value={limit}
						onChange={(e) => {
							setLimit(Number(e.target.value));
							setPage(1);
						}}
					>
						{[12, 24, 48].map((value) => (
							<MenuItem key={value} value={value}>
								{value}
							</MenuItem>
						))}
					</TextField>
					<Pager page={page} limit={limit} total={total} onChange={setPage} />
				</footer>
			</div>
		</section>
	);
}
