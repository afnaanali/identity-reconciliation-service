/**
 * Request body structure for POST /identify
 */
export interface IdentifyRequestBody {
  email?: string | null;
  phoneNumber?: string | null;
}

/**
 * Service/API response structure for POST /identify
 */
export interface IdentifyResponse {
  contact: {
    primaryContactId: number;
    emails: string[];
    phoneNumbers: string[];
    secondaryContactIds: number[];
  };
}
