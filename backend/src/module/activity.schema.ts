import { z } from 'zod';

const ticketId = z.string().trim().min(1).max(128);
export const startCallSchema = z.strictObject({ ticketId });
export const updateCallSchema = z.strictObject({ status: z.literal('ended') });
export const noteCreateSchema = z.strictObject({ ticketId, content: z.string().trim().min(1).max(5000) });
export const noteUpdateSchema = noteCreateSchema.pick({ content: true });
