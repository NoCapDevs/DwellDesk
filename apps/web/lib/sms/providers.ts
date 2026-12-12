import { maskPhone, type SmsRequest } from './payload';

export type SmsSender = {
  name: string;
  send(request: SmsRequest, signal: AbortSignal): Promise<void>;
};

export class SmsConfigError extends Error {}

/** Exact text; DLT templates must match it character for character. */
export function signInMessage(otp: string): string {
  return `DwellDesk: ${otp} is your sign-in code. Do not share it with anyone.`;
}

/** Local and staging only: writes the code to the server log instead of sending it. */
export const logSender: SmsSender = {
  name: 'log',
  send({ phone, otp }) {
    console.info(`[sms:log] code for ${maskPhone(phone)}: ${otp}`);
    return Promise.resolve();
  },
};

export type SmsEnv = {
  SMS_PROVIDER?: string | undefined;
  VERCEL_ENV?: string | undefined;
};

export function selectSender(env: SmsEnv): SmsSender {
  switch (env.SMS_PROVIDER) {
    case 'log':
      if (env.VERCEL_ENV === 'production') {
        throw new SmsConfigError('The log SMS provider is not allowed in production');
      }
      return logSender;
    case undefined:
    case '':
      throw new SmsConfigError('SMS_PROVIDER is not set');
    default:
      throw new SmsConfigError(`Unknown SMS_PROVIDER "${env.SMS_PROVIDER}"`);
  }
}
