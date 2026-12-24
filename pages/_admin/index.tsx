import { serverSideTranslations } from '../../libs/triplink/serverSideTranslations';
export const getStaticProps = async ({ locale }: { locale: string }) => ({
	props: { ...(await serverSideTranslations(locale, ['common'])) },
});
import React from 'react';
import withAdminLayout from '../../libs/components/layout/LayoutAdmin';
import { Access } from '../../libs/components/triplink/Session';
import Dashboard from '../../libs/components/admin/Dashboard';
function Page() {
	return (
		<Access roles={['ADMIN']}>
			<Dashboard />
		</Access>
	);
}
export default withAdminLayout(Page);
