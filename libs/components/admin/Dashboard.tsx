import React from 'react';
import Link from 'next/link';
import { useQuery } from '@apollo/client';
import { Button } from '@mui/material';
import RefreshOutlined from '@mui/icons-material/RefreshOutlined';
import { useTranslation } from 'next-i18next';
import { ADMIN_OPEN_DECISIONS, ADMIN_STATISTICS, openDecisions } from '../../../apollo/admin/triplink';
import { totalOf } from '../../types/triplink';
import { formatCurrency, regionalLocale } from '../../triplink/locale';
import { QueryState } from '../triplink/Common';
export default function Dashboard() {
	const { t, i18n } = useTranslation('common');
	const statistics = useQuery(ADMIN_STATISTICS, { fetchPolicy: 'network-only', notifyOnNetworkStatusChange: true });
	// The admin menu shows the same number, and "Refresh" updates both.
	const refunds = useQuery(ADMIN_OPEN_DECISIONS, {
		variables: { input: { page: 1, limit: 1, search: openDecisions } },
		fetchPolicy: 'cache-and-network',
	});
	const totals = statistics.data?.result;
	const number = (value: number) => new Intl.NumberFormat(regionalLocale(i18n.language)).format(value);
	const money = (value: number) => formatCurrency(value, i18n.language, 'USD');
	const decision = (href: string, label: string, count?: number, failed = false) => (
		<Link href={href} className={count ? 'is-waiting' : undefined}>
			<strong>{count === undefined ? '—' : number(count)}</strong>
			<span>{label}</span>
			{failed && <small>{t('This number could not be loaded. Use "Refresh" to try again.')}</small>}
		</Link>
	);
	const total = (label: string, value: string, detail?: string) => (
		<div>
			<dt>{label}</dt>
			<dd>{value}</dd>
			{detail && <dd className="admin-dashboard__detail">{detail}</dd>}
		</div>
	);
	return (
		<section className="admin-members admin-dashboard">
			<header className="admin-members-heading">
				<h1>{t('Dashboard')}</h1>
				<Button
					variant="outlined"
					startIcon={<RefreshOutlined />}
					disabled={statistics.loading}
					onClick={() => {
						// The page explains a failure.
						statistics.refetch().catch(() => undefined);
						refunds.refetch().catch(() => undefined);
					}}
				>
					{t('Refresh')}
				</Button>
			</header>
			<QueryState
				loading={statistics.loading && !totals}
				error={statistics.error}
				retry={() => statistics.refetch().catch(() => undefined)}
			>
				{totals && (
					<>
						<h2>{t('Needs a decision')}</h2>
						<div className="admin-dashboard__decisions">
							{decision('/_admin/tours?status=PENDING', t('Tours waiting for approval'), totals.pendingTourCount)}
							{decision(
								'/_admin/bookings?decisions=open',
								t('Open refund decisions'),
								// After an error an old number would look like the current one.
								refunds.data && !refunds.error ? totalOf(refunds.data.result) : undefined,
								Boolean(refunds.error),
							)}
						</div>
						<h2>{t('Totals')}</h2>
						<dl className="admin-dashboard__totals">
							{total(
								t('Members'),
								number(totals.memberCount),
								t('Travelers: {{users}} · Agents: {{agents}}', {
									users: number(totals.userCount),
									agents: number(totals.agentCount),
								}),
							)}
							{total(
								t('Tours'),
								number(totals.tourCount),
								t('Visible to everyone: {{number}}', { number: number(totals.publicTourCount) }),
							)}
							{total(t('Bookings'), number(totals.bookingCount))}
							{total(t('PAID'), money(totals.paidAmount), t('Without refunded bookings'))}
							{total(t('REFUNDED'), money(totals.refundedAmount))}
						</dl>
						<p className="admin-dashboard__note">
							{t('Payments are simulated. These amounts are what travelers paid, not income of the platform.')}
						</p>
					</>
				)}
			</QueryState>
		</section>
	);
}
