#!/usr/bin/env node

/**
 * Finatic Server SDK Node.js demo
 *
 * Flow: API key → session → getPortalUrl → grant → listAccounts → webhook catalog.
 */

import 'dotenv/config';
import { FinaticServer } from '@finatic/server-node';
import inquirer from 'inquirer';

const API_URL = process.env.FINATIC_API_URL || 'https://api.finatic.dev';
const API_KEY = process.env.FINATIC_API_KEY!;
const FINATIC_ENVIRONMENT = process.env.FINATIC_ENVIRONMENT || 'sandbox';

async function waitForPortalAuthentication(portalUrl: string): Promise<boolean> {
  console.log('\nVisit this Connect URL, grant an account, then return:');
  console.log(portalUrl);
  const { confirmed } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: 'Have you completed Connect and granted an account?',
      default: false,
    },
  ]);

  if (!confirmed) {
    console.log('Connect not completed. Exiting...');
    return false;
  }

  return true;
}

async function main() {
  const finatic = new FinaticServer(API_KEY, {
    baseUrl: API_URL,
    apiEnvironment: FINATIC_ENVIRONMENT as 'live' | 'sandbox',
    logLevel: 'info',
    structuredLogging: true,
  });

  const session = await finatic.v1.startSession();
  if (!session.session_id) {
    throw new Error(session.error ?? 'Session start failed');
  }

  const sessionId = finatic.v1.getSessionId();
  const companyId = finatic.v1.getCompanyId();
  if (!sessionId || !companyId) {
    throw new Error('Session initialization did not return session and company context.');
  }

  console.log('v1 context', {
    sessionId,
    companyAccountId: companyId,
    environment: FINATIC_ENVIRONMENT,
  });

  const portalUrl = await finatic.v1.getPortalUrl({ mode: 'dark' });
  if (!portalUrl) {
    console.log('getPortalUrl did not return a URL');
    return;
  }

  if (!(await waitForPortalAuthentication(portalUrl))) {
    return;
  }

  const accountsResponse = await finatic.v1.listAccounts(
    { includeSyncStatus: true },
    { environment: FINATIC_ENVIRONMENT as 'live' | 'sandbox' },
  );
  const accounts = accountsResponse.data ?? [];
  // Log ids only: full account payloads carry balances and account numbers.
  console.log('accounts loaded', { count: Array.isArray(accounts) ? accounts.length : 0 });
  const firstAccount = Array.isArray(accounts) ? accounts[0] : undefined;
  const accountId = firstAccount?.accountId || firstAccount?.id;
  if (accountId) {
    await finatic.v1.getAccount(String(accountId), {
      environment: FINATIC_ENVIRONMENT as 'live' | 'sandbox',
    });
    console.log('first account loaded', { accountId: String(accountId) });

    const { offboardSelected } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'offboardSelected',
        message: 'Offboard the broker connection selected by this account?',
        default: false,
      },
    ]);
    if (offboardSelected) {
      const userId = finatic.v1.getUserId();
      if (!userId) {
        throw new Error('The active session did not return a user ID.');
      }
      const offboarding = await finatic.v1.offboardBrokerConnection(
        {
          userId,
          accountId: String(accountId),
          idempotencyKey: crypto.randomUUID(),
        },
        { environment: FINATIC_ENVIRONMENT as 'live' | 'sandbox' },
      );
      console.log('selected broker offboarding', JSON.stringify(offboarding, null, 2));
    }
  }

  const webhookCatalog = await finatic.v1.getWebhookCatalog({
    environment: FINATIC_ENVIRONMENT as 'live' | 'sandbox',
  });
  console.log('webhook catalog', JSON.stringify(webhookCatalog, null, 2));
}

main().catch(console.error);
