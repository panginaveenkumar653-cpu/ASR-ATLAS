const { createHash } = require('node:crypto');
const { z } = require('zod');

const nearbyKmSchema = z.enum(['1', '3', '5', '10']).transform(Number);

const accessDecisionInputSchema = z.object({
  clientDecisionUuid: z.string().uuid(),
  access: z.enum([
    'Connected',
    'Suspected unconnected',
    'Confirmed unconnected',
    'Unknown',
  ]),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
  distanceMeters: z.number().finite().min(0).optional(),
  reason: z.string().trim().max(4000).optional(),
}).strict().superRefine((value, context) => {
  if ((value.latitude === undefined) !== (value.longitude === undefined)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'latitude and longitude must be provided together',
    });
  }
});

function accessDecisionRequestHash(input, habitationId, userId) {
  return createHash('sha256')
    .update(JSON.stringify({
      habitationId,
      decidedBy: userId,
      access: input.access,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      distanceMeters: input.distanceMeters ?? null,
      reason: input.reason ?? null,
    }))
    .digest('hex');
}

module.exports = {
  accessDecisionInputSchema,
  accessDecisionRequestHash,
  nearbyKmSchema,
};
