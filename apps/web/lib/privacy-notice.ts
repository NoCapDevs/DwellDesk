/**
 * Privacy notice shown on the joining form (roadmap 1.7), and the wording of the WhatsApp box. Change
 * either → change the version: each tenant's consent records the version they agreed to.
 */
export const PRIVACY_NOTICE_VERSION = '2026-12-27';

export const PRIVACY_NOTICE: readonly string[] = [
  'Your PG keeps your name, mobile number, email and one ID photo to run your stay: your bed, rent and complaints.',
  'Only the owner can see your ID photo. Every time they open it, it is recorded. Wardens never see it.',
  'Your ID number is never typed in or stored, only the photo.',
  'When you pay rent online, your PG keeps the payment screenshot you send. Only the owner can open it, and each opening is recorded.',
  'Your ID photo and payment screenshots are deleted after you move out (within 180 days).',
  'If you ask for WhatsApp messages, WhatsApp (Meta) carries them. They can hold your name, rent and complaints, never your ID. You can stop them any time.',
  'Apart from that, your details are not sold or shared with anyone else.',
  'To see, correct or remove your details, ask your PG.',
];

export const WHATSAPP_BOX = 'Send me rent, payment and complaint messages on WhatsApp';
