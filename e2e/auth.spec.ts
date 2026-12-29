import { expect, test } from '@playwright/test';
import { DEMO_PASSWORD, USERS } from './fixtures';

test('signed-out visitors are sent to the login page', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: /welcome back|sign in/i })).toBeVisible();
});

test('wrong password shows an error and keeps the user signed out', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(USERS.ava.email);
  await page.getByLabel('Password').fill('definitely-wrong');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('signs in with a password and lands on the seeded workspace', async ({ page, context }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(USERS.ava.email);
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByText('Launch v2.0').first()).toBeVisible();

  const cookie = (await context.cookies()).find((c) => c.name === 'cl_session');
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe('Lax');
});
