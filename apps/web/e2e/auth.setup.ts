import { expect, test as setup } from '@playwright/test';
import { authFile, hasFreshSession, OWNER, signIn, WARDEN, type Role } from './helpers';

// Signs each staff role in once per run (through the real email-code screen) and saves the
// session for the other tests.
const roles: [Role, string, RegExp][] = [
  ['owner', OWNER, /\/owner$/],
  ['warden', WARDEN, /\/warden$/],
];

for (const [role, email, home] of roles) {
  setup(`${role} signs in with an email code`, async ({ page }) => {
    setup.skip(hasFreshSession(role), 'Reusing a session from the last 45 minutes');
    await signIn(page, email);
    await expect(page).toHaveURL(home);
    // The flows use the seeded building the warden is assigned to.
    await expect(page.getByRole('banner')).toContainText('Sunrise Koramangala');
    await page.context().storageState({ path: authFile(role) });
  });
}
