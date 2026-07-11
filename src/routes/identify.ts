import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middlewares/validate';
import { catchAsync } from '../utils/catchAsync';
import { identityController } from '../controllers/identityController';

const router = Router();

// Zod Schema to validate that at least one of email or phoneNumber is a valid non-empty string.
const identifySchema = z.object({
  body: z
    .object({
      email: z.string().email('Invalid email format').nullable().optional(),
      phoneNumber: z
        .string()
        .min(1, 'Phone number must be at least 1 character long')
        .nullable()
        .optional(),
    })
    .refine(
      (data) => {
        const hasEmail = typeof data.email === 'string' && data.email.trim() !== '';
        const hasPhone = typeof data.phoneNumber === 'string' && data.phoneNumber.trim() !== '';
        return hasEmail || hasPhone;
      },
      {
        message: 'At least one of email or phoneNumber must be provided as a non-empty string.',
      }
    ),
});

/**
 * @openapi
 * /api/identify:
 *   post:
 *     summary: Reconcile user identity contacts
 *     description: Identifies and links multiple contact records (email, phoneNumber) belonging to the same individual.
 *     tags:
 *       - Identity
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 nullable: true
 *                 example: abc@gmail.com
 *               phoneNumber:
 *                 type: string
 *                 nullable: true
 *                 example: "9999999999"
 *     responses:
 *       200:
 *         description: Successfully reconciled contacts.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 contact:
 *                   type: object
 *                   properties:
 *                     primaryContactId:
 *                       type: integer
 *                       example: 1
 *                     emails:
 *                       type: array
 *                       items:
 *                         type: string
 *                       example: ["abc@gmail.com", "xyz@gmail.com"]
 *                     phoneNumbers:
 *                       type: array
 *                       items:
 *                         type: string
 *                       example: ["9999999999", "8888888888"]
 *                     secondaryContactIds:
 *                       type: array
 *                       items:
 *                         type: integer
 *                       example: [23, 45]
 *       400:
 *         description: Invalid request parameters (e.g. both inputs are null or formats are invalid).
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: "At least one of email or phoneNumber must be provided as a non-empty string."
 *       500:
 *         description: Internal Server Error.
 */
router.post('/identify', validate(identifySchema), catchAsync(identityController.reconcileContact));

export default router;
