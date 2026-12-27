const some = (n: number, one: string) => (n === 0 ? [] : [`${n} ${one}${n === 1 ? '' : 's'}`]);
/** "2 ID photos and 1 screenshot" */
export const filesWord = (ids: number, screenshots: number): string =>
  [...some(ids, 'ID photo'), ...some(screenshots, 'screenshot')].join(' and ');
