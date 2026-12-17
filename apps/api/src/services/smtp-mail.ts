import nodemailer from 'nodemailer';

type SmtpMessage = { to: string; subject: string; text: string };

function smtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT ?? 0);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASSWORD;
  const from = process.env.SMTP_FROM?.trim();
  const secure = process.env.SMTP_SECURE === 'true';
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !pass || !from) return null;
  if (process.env.SMTP_SECURE !== 'true' && process.env.SMTP_SECURE !== 'false') return null;
  return { host, port, user, pass, from, secure };
}

export function smtpIsConfigured(): boolean {
  return smtpConfig() !== null;
}

export async function sendSmtpMail(message: SmtpMessage): Promise<void> {
  const config = smtpConfig();
  if (!config) throw new Error('SMTP_NOT_CONFIGURED');
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(message.to)) throw new Error('SMTP_RECIPIENT_INVALID');
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure,
    auth: { user: config.user, pass: config.pass },
    tls: { rejectUnauthorized: true },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  await transporter.sendMail({
    from: config.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
  });
}
