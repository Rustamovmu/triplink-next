import { useTranslation } from 'next-i18next';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useApolloClient, useMutation, useQuery, useReactiveVar } from '@apollo/client';
import { Avatar, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import {
	FAVORITES,
	VISITED,
	PROFILE_UPDATE,
	MEMBER,
	FOLLOWERS,
	FOLLOWINGS,
	FOLLOW_TOGGLE,
	FAVORITE_TOGGLE,
} from '../../../apollo/user/triplink';
import { memberVar } from '../../../apollo/store';
import { acceptAuth, refreshCurrentMember } from '../../auth';
import { Member, MemberUpdate, totalOf } from '../../types/triplink';
import {
	imageUrl,
	Pager,
	QueryState,
	reloadIfRefused,
	useAction,
	useCardActions,
	useExistingPage,
	usePublicReady,
} from './Common';
import { TourGrid } from './Tours';
import { validNewPassword } from '../../auth/security';
import { uploadImages } from '../../uploads';
export function ProfileForm({ member }: { member: Member }) {
	const { t } = useTranslation('common');

	const [image, setImage] = useState(member.memberImage);
	const action = useAction({ reveal: true });
	const photo = useAction({ reveal: true });
	const busy = action.busy || photo.busy;
	const [update] = useMutation(PROFILE_UPDATE);
	const submit = (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const value = (key: string) => String(form.get(key) ?? '').trim();
		const passwords = {
			currentPassword: String(form.get('currentPassword') ?? ''),
			newPassword: String(form.get('newPassword') ?? ''),
		};
		void action.run(async () => {
			const input: MemberUpdate = {
				memberNick: value('memberNick'),
				memberImage: image,
				memberCountry: value('memberCountry'),
				memberDesc: value('memberDesc'),
				memberFavoriteDestinations: value('destinations')
					.split(',')
					.map((item) => item.trim())
					.filter(Boolean),
			};
			if (value('memberFullname')) input.memberFullname = value('memberFullname');
			if (passwords.currentPassword || passwords.newPassword) {
				if (!passwords.currentPassword || !validNewPassword(passwords.newPassword))
					throw new Error('Use your current password and a new password with at least 12 characters.');
				input.passwordChange = passwords;
			}
			const response = await update({ variables: { input } });
			if (!response.data?.result) throw new Error('Profile update failed');
			await acceptAuth(response.data.result);
		});
	};
	return (
		<Stack
			component="form"
			key={member.updatedAt}
			spacing={2}
			onSubmit={submit}
			className="triplink-profile-form triplink-workspace-form"
		>
			<div className="triplink-profile-form__photo">
				<Avatar src={image ? imageUrl(image) : undefined} alt={member.memberNick} sx={{ width: 80, height: 80 }}>
					{member.memberNick[0]?.toUpperCase()}
				</Avatar>
				<div>
					<h3>{t('Profile photo')}</h3>
					<p>{t('Choose a photo for your public profile.')}</p>
					{photo.feedback}
					<Button component="label" variant="outlined" disabled={busy}>
						{t('Upload profile image')}
						<input
							type="file"
							accept="image/jpeg,image/png"
							hidden
							onChange={(e) => {
								const files = Array.from(e.target.files ?? []);
								void photo.run(async () => setImage((await uploadImages(files, 'member'))[0]));
								e.target.value = '';
							}}
						/>
					</Button>
				</div>
			</div>
			<fieldset className="triplink-profile-form__details">
				<legend>{t('Personal details')}</legend>
				{(['memberNick', 'memberFullname', 'memberCountry', 'memberDesc'] as const).map((key) => (
					<TextField
						key={key}
						name={key}
						label={t(key)}
						required={key === 'memberNick'}
						defaultValue={member[key] ?? ''}
						multiline={key === 'memberDesc'}
						minRows={key === 'memberDesc' ? 5 : undefined}
						inputProps={{
							minLength: key === 'memberNick' ? 3 : key === 'memberFullname' ? 2 : undefined,
							maxLength:
								key === 'memberDesc' ? 1000 : key === 'memberNick' ? Math.max(30, member.memberNick.length) : 100,
						}}
					/>
				))}
				<TextField
					name="destinations"
					label={t('Favorite destinations (comma separated)')}
					defaultValue={member.memberFavoriteDestinations.join(', ')}
				/>
			</fieldset>
			<details className="triplink-profile-form__password">
				<summary>{t('Change password (optional)')}</summary>
				<p>{t('Leave these fields blank to keep your current password.')}</p>
				<div>
					<TextField
						name="currentPassword"
						label={t('Current password')}
						type="password"
						inputProps={{ maxLength: 1024 }}
						autoComplete="current-password"
					/>
					<TextField
						name="newPassword"
						label={t('New password')}
						type="password"
						inputProps={{ maxLength: 1024 }}
						autoComplete="new-password"
					/>
				</div>
			</details>
			{action.feedback}
			<div className="triplink-profile-form__footer">
				<Button disabled={busy} type="submit" variant="contained" disableElevation>
					{t('Save profile')}
				</Button>
			</div>
		</Stack>
	);
}
export function SavedTours({ visited = false }: { visited?: boolean }) {
	useTranslation('common');

	const [page, setPage] = useState(1);
	const query = useQuery(visited ? VISITED : FAVORITES, {
		variables: { input: { page, limit: 12 } },
		fetchPolicy: 'network-only',
	});
	return (
		<Stack spacing={2}>
			<QueryState
				loading={query.loading}
				error={query.error}
				empty={!query.data?.result.list.length}
				retry={() => query.refetch()}
			>
				<TourGrid tours={query.data?.result.list ?? []} />
			</QueryState>
			<Pager page={page} total={totalOf(query.data?.result)} onChange={setPage} />
		</Stack>
	);
}
export function Follows({ memberId, following = false }: { memberId: string; following?: boolean }) {
	const ready = usePublicReady();
	const current = useReactiveVar(memberVar);
	if (!ready) return <QueryState loading>{null}</QueryState>;
	return (
		<FollowsList
			key={`${memberId}-${following}-${current?._id ?? 'anonymous'}`}
			memberId={memberId}
			following={following}
		/>
	);
}
function FollowsList({ memberId, following }: { memberId: string; following: boolean }) {
	const { t } = useTranslation('common');
	const [page, setPage] = useState(1);
	const current = useReactiveVar(memberVar);
	const client = useApolloClient();
	const [toggle] = useMutation(FOLLOW_TOGGLE);
	const query = useQuery(following ? FOLLOWINGS : FOLLOWERS, {
		variables: { input: { page, limit: 12, search: { memberId } } },
		fetchPolicy: 'network-only',
		notifyOnNetworkStatusChange: true,
	});
	const list = query.data?.result.list ?? [];
	const gone = useExistingPage(page, setPage, query.data && totalOf(query.data.result));
	const reload = async () => {
		await refreshCurrentMember();
		await client.refetchQueries({ include: [FOLLOWERS, FOLLOWINGS, MEMBER] });
	};
	const actions = useCardActions(
		// Unavailable members have no card.
		list.filter((row) => row.memberData).map((row) => row._id),
		'',
		reload,
	);
	return (
		<Stack spacing={2} className="triplink-connections-list">
			{actions.above}
			{/* While the list reloads after an action, its cards and their messages stay in place. */}
			<QueryState loading={gone || (query.loading && !query.data)} error={query.error} retry={() => query.refetch()}>
				{!list.length && <Typography>{t(following ? 'Not following anyone yet.' : 'No followers yet.')}</Typography>}
				{list.map((row) => {
					const person = row.memberData;
					if (!person) return <Typography key={row._id}>{t('Unavailable member')}</Typography>;
					const name = person.memberFullname || person.memberNick;
					const href =
						person.memberType === 'AGENT' ? `/agent/detail?agentId=${person._id}` : `/member?memberId=${person._id}`;
					return (
						<Card variant="outlined" key={row._id}>
							<CardContent className="triplink-connection">
								<Link href={href} passHref className="triplink-connection__person">
									<Avatar src={person.memberImage ? imageUrl(person.memberImage) : undefined} alt={name}>
										{name[0]?.toUpperCase()}
									</Avatar>
									<span>
										<strong>{name}</strong>
										<span>
											{t(person.memberType === 'AGENT' ? 'Travel agent' : 'Traveler')}
											{person.memberCountry ? ` · ${person.memberCountry}` : ''}
										</span>
									</span>
								</Link>
								<div className="triplink-connection__stats">
									<span>{t('Agent follower count', { count: person.memberFollowers })}</span>
									{person.memberType === 'AGENT' && <span>{t('Agent tour count', { count: person.memberTours })}</span>}
								</div>
								{current && ['USER', 'AGENT'].includes(current.memberType) && person._id !== current._id && (
									<Button
										variant={row.isFollowing ? 'outlined' : 'contained'}
										disableElevation
										disabled={actions.busy}
										aria-label={t(row.isFollowing ? 'Unfollow {{name}}' : 'Follow {{name}}', { name })}
										aria-pressed={row.isFollowing}
										onClick={() =>
											void actions.card(row._id).run(
												async () => {
													const { data } = await toggle({ variables: { memberId: person._id } });
													if (!data?.result) throw new Error('Follow request failed');
													await reload();
													return data.result.followed;
												},
												{ success: (followed) => (followed ? 'Member followed' : 'Member unfollowed') },
											)
										}
									>
										{t(row.isFollowing ? 'Unfollow' : 'Follow')}
									</Button>
								)}
								{!current && <Link href="/account/join">{t('Log in to follow')}</Link>}
								{actions.card(row._id).feedback}
							</CardContent>
						</Card>
					);
				})}
			</QueryState>
			<Pager
				page={page}
				total={totalOf(query.data?.result)}
				onChange={(value) => {
					actions.clear();
					setPage(value);
				}}
			/>
		</Stack>
	);
}
export function FavoriteButton({ tourId, onChanged }: { tourId: string; onChanged: () => Promise<unknown> }) {
	const { t } = useTranslation('common');

	const current = useReactiveVar(memberVar);
	const client = useApolloClient();
	const [saved, setSaved] = useState<boolean | null>(null);
	const [error, setError] = useState<Error>();
	const [attempt, setAttempt] = useState(0);
	const action = useAction({ reveal: true });
	const [toggle] = useMutation(FAVORITE_TOGGLE);
	useEffect(() => {
		let active = true;
		setSaved(null);
		setError(undefined);
		if (!current?._id || current.memberType === 'ADMIN') return;
		void (async () => {
			try {
				let page = 1;
				let found = false;
				while (true) {
					const { data } = await client.query({
						query: FAVORITES,
						variables: { input: { page, limit: 100 } },
						fetchPolicy: 'network-only',
					});
					if (data.result.list.some((tour) => tour._id === tourId)) {
						found = true;
						break;
					}
					if (page * 100 >= totalOf(data.result) || !data.result.list.length) break;
					page++;
				}
				if (active) setSaved(found);
			} catch (e) {
				if (active) setError(e instanceof Error ? e : new Error('Unable to load favorites'));
			}
		})();
		return () => {
			active = false;
		};
	}, [current, client, tourId, attempt]);
	if (!current || current.memberType === 'ADMIN') return null;
	const loadAgain = () => setAttempt((count) => count + 1);
	const change = async () => {
		const { data } = await toggle({ variables: { tourId } });
		if (!data?.result) throw new Error('Favorite request failed');
		setSaved(data.result.favorited);
		await onChanged();
		return data.result.favorited;
	};
	return (
		<Stack spacing={1}>
			<Button
				variant="outlined"
				disabled={action.busy || saved === null}
				aria-pressed={saved ?? false}
				onClick={() =>
					void action.run(
						() =>
							reloadIfRefused(change, () => {
								loadAgain();
								return onChanged();
							}),
						(favorited) => (favorited ? 'Added to favorites' : 'Removed from favorites'),
					)
				}
			>
				{t(saved ? 'Remove favorite' : 'Save tour')}
			</Button>
			<QueryState loading={false} error={error} retry={loadAgain}>
				{null}
			</QueryState>
			{action.feedback}
		</Stack>
	);
}
