import { throwIfError } from './errors';

interface HttpContext {
  baseUrl: string;
  apiKey: string;
  projectId: string | number;
}

export interface SendEmailInput {
  from: string;
  to: string;
  subject: string;
  html?: string;
  text?: string;
}

export class Email {
  constructor(private ctx: HttpContext) {}

  /** Requires the server to have a real RESEND_API_KEY configured — see README. */
  async send(input: SendEmailInput): Promise<{ id: string }> {
    const res = await fetch(`${this.ctx.baseUrl}/api/projects/${this.ctx.projectId}/email/send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.ctx.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(input)
    });
    const body = await throwIfError(res);
    return body.email;
  }
}
