import { unstable_cache } from 'next/cache';
import { CreatePerformanceForm } from '@/components/performances/create-performance-form';
import userService from '@/server/services/user.service';
import styles from './page.module.css';

const getCachedUsers = unstable_cache(
  async () => userService.getAllUsers(),
  ['playbill-users'],
  { revalidate: false, tags: ['playbill-users'] },
);

export default async function NewPerformancePage() {
  const users = await getCachedUsers();
  return (
    <main className={styles.page}>
      <CreatePerformanceForm
        users={users.map((user) => ({
          id: user.id,
          firstName: user.firstName,
        }))}
      />
    </main>
  );
}
