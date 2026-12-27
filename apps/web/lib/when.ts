const AT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
/** "25 Dec, 4:30 pm", Indian time. */
export const whenIn = (at: string): string => AT.format(new Date(at));
