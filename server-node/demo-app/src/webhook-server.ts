import 'dotenv/config';
import { createWebhookReceiver } from './webhook-signature.js';

const port = Number(process.env.FINATIC_WEBHOOK_PORT || 4000);
const host = process.env.FINATIC_WEBHOOK_HOST || '127.0.0.1';

createWebhookReceiver().listen(port, host, () => {
  console.log(`Finatic webhook receiver listening on http://${host}:${port}/webhooks/finatic`);
});
