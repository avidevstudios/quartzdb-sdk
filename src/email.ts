import { Context, projectPath, request } from './http';

export interface SendEmailInput {
  /** One address, or a list of up to 5. */
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
}

export class Email {
  constructor(private ctx: Context) {}

  /**
   * Sends an email from the server's configured sender address. Each
   * project can send 50 emails per day (UTC); after that the server
   * answers 429.
   */
  async send(input: SendEmailInput): Promise<{ id: string }> {
    const body = await request(this.ctx, 'POST', projectPath(this.ctx, '/email/send'), { body: input });
    return body.email;
  }
}
