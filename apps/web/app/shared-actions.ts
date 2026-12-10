'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getSession, rememberProperty } from '@/lib/session';

/** Remember which building the staff member is looking at. Only buildings they can see. */
export async function switchProperty(propertyId: string): Promise<void> {
  const id = z.uuid().parse(propertyId);
  const session = await getSession();
  if (!session?.context?.properties.some((p) => p.id === id)) return;
  await rememberProperty(id);
  revalidatePath('/', 'layout');
}
