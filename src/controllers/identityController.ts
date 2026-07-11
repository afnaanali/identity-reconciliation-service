import { Request, Response } from 'express';
import { IdentityService } from '../services/identityService';

const identityService = new IdentityService();

export class IdentityController {
  /**
   * Controller handler for identity resolution requests.
   * Cleans input parameters and delegates processing to IdentityService.
   */
  public reconcileContact = async (req: Request, res: Response) => {
    const { email, phoneNumber } = req.body;

    // Normalize empty strings/whitespace to null values
    const cleanEmail = typeof email === 'string' && email.trim() !== '' ? email.trim() : null;
    const cleanPhone = typeof phoneNumber === 'string' && phoneNumber.trim() !== '' ? phoneNumber.trim() : null;

    const result = await identityService.reconcile(cleanEmail, cleanPhone);
    
    // Always return HTTP 200 for successful operations
    return res.status(200).json(result);
  };
}

export const identityController = new IdentityController();
export default identityController;
