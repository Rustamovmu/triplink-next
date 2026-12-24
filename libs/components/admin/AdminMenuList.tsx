import React from 'react';
import Link from 'next/link';
import { useQuery } from '@apollo/client';
import { Box, List, ListItemButton, ListItemText, ListItemIcon } from '@mui/material';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import DashboardOutlined from '@mui/icons-material/DashboardOutlined';
import PeopleOutline from '@mui/icons-material/PeopleOutline';
import ExploreOutlined from '@mui/icons-material/ExploreOutlined';
import EventNoteOutlined from '@mui/icons-material/EventNoteOutlined';
import RateReviewOutlined from '@mui/icons-material/RateReviewOutlined';
import ForumOutlined from '@mui/icons-material/ForumOutlined';
import HelpOutline from '@mui/icons-material/HelpOutline';
import CampaignOutlined from '@mui/icons-material/CampaignOutlined';
import { ADMIN_OPEN_DECISIONS, openDecisions } from '../../../apollo/admin/triplink';
import { totalOf } from '../../types/triplink';
const icons = [
	DashboardOutlined,
	PeopleOutline,
	ExploreOutlined,
	EventNoteOutlined,
	RateReviewOutlined,
	ForumOutlined,
	HelpOutline,
	CampaignOutlined,
];
export default function AdminMenuList({ onNavigate }: { onNavigate?: () => void }) {
	const router = useRouter();
	const { t } = useTranslation('common');
	// Without a number, for example after an error, the menu stays as it is.
	const { data } = useQuery(ADMIN_OPEN_DECISIONS, {
		variables: { input: { page: 1, limit: 1, search: openDecisions } },
		fetchPolicy: 'cache-and-network',
	});
	const decisions = totalOf(data?.result);
	return (
		<List className="admin-menu" component="nav" aria-label={t('Administration')}>
			{[
				['', 'Dashboard'],
				['/users', 'Members'],
				['/tours', 'Tours'],
				['/bookings', 'Bookings'],
				['/reviews', 'Reviews'],
				['/community', 'Community'],
				['/cs/faq', 'Help Center: FAQs'],
				['/cs/notice', 'Help Center: Notices'],
			].map(([path, title], index) => (
				<Link href={`/_admin${path}`} key={path} passHref legacyBehavior>
					<ListItemButton
						component="a"
						onClick={onNavigate}
						aria-current={router.pathname === `/_admin${path}` ? 'page' : undefined}
						selected={router.pathname === `/_admin${path}`}
					>
						<ListItemIcon>{React.createElement(icons[index])}</ListItemIcon>
						<ListItemText primary={t(title)} />
						{path === '/bookings' && decisions > 0 && (
							<>
								<Box
									component="span"
									className="open-decisions"
									aria-hidden
									sx={{
										minWidth: 22,
										px: 0.75,
										borderRadius: 11,
										bgcolor: '#9a4a12',
										color: '#fff',
										fontSize: 12,
										fontWeight: 600,
										lineHeight: '22px',
										textAlign: 'center',
									}}
								>
									{decisions}
								</Box>
								<span className="triplink-visually-hidden">
									{t('Open refund decisions: {{count}}', { count: decisions })}
								</span>
							</>
						)}
					</ListItemButton>
				</Link>
			))}
		</List>
	);
}
