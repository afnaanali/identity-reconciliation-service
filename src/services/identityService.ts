import { prisma } from '../db';
import { LinkPrecedence, Contact } from '@prisma/client';
import { ApiError } from '../utils/ApiError';
import { IdentifyResponse } from '../types';

export class IdentityService {
  /**
   * Reconciles multiple contact records belonging to the same individual.
   * Uses BFS-based graph traversal to find all connected contacts recursively.
   * 
   * @param email The incoming email address (nullable)
   * @param phoneNumber The incoming phone number (nullable)
   */
  async reconcile(email: string | null, phoneNumber: string | null): Promise<IdentifyResponse> {
    if (!email && !phoneNumber) {
      throw new ApiError(400, 'At least one of email or phoneNumber must be provided');
    }

    // Step 1: Initialize BFS search state to capture the entire connected graph component
    const emailsToSearch = new Set<string>();
    const phonesToSearch = new Set<string>();
    const idsToSearch = new Set<number>();

    if (email) emailsToSearch.add(email);
    if (phoneNumber) phonesToSearch.add(phoneNumber);

    const searchedEmails = new Set<string>();
    const searchedPhones = new Set<string>();
    const searchedIds = new Set<number>();

    const allConnectedContacts: Contact[] = [];
    const foundContactIds = new Set<number>();
    const searchedPrimaryChildrenIds = new Set<number>();

    // BFS loop to discover every linked contact recursively
    while (true) {
      // Find what terms have not been searched in this iteration
      const newEmails = Array.from(emailsToSearch).filter((e) => !searchedEmails.has(e));
      const newPhones = Array.from(phonesToSearch).filter((p) => !searchedPhones.has(p));
      const newIds = Array.from(idsToSearch).filter((id) => !searchedIds.has(id));

      // Fetch children (secondaries pointing to any primary contacts we already found)
      const primaryIds = Array.from(foundContactIds).filter((id) => {
        const contact = allConnectedContacts.find((c) => c.id === id);
        return (
          contact &&
          contact.linkPrecedence === LinkPrecedence.PRIMARY &&
          !searchedPrimaryChildrenIds.has(id)
        );
      });

      // Break if there are no new values or links to search
      if (newEmails.length === 0 && newPhones.length === 0 && newIds.length === 0 && primaryIds.length === 0) {
        break;
      }

      // Mark the terms as searched
      newEmails.forEach((e) => searchedEmails.add(e));
      newPhones.forEach((p) => searchedPhones.add(p));
      newIds.forEach((id) => searchedIds.add(id));
      primaryIds.forEach((id) => searchedPrimaryChildrenIds.add(id));

      const conditions: any[] = [];
      if (newEmails.length > 0) conditions.push({ email: { in: newEmails } });
      if (newPhones.length > 0) conditions.push({ phoneNumber: { in: newPhones } });
      if (newIds.length > 0) conditions.push({ id: { in: newIds } });
      
      // If we have found primaries, retrieve any children pointing to them
      if (primaryIds.length > 0) {
        // Only query children that we haven't already added to the list
        conditions.push({
          linkedId: { in: primaryIds },
          id: { notIn: Array.from(foundContactIds) },
        });
      }

      // Query database for matching contacts (ignoring soft-deleted records)
      const matched = await prisma.contact.findMany({
        where: {
          OR: conditions,
          deletedAt: null,
        },
      });

      if (matched.length === 0) {
        // If we ran a children query and found nothing new, prevent looping indefinitely
        if (primaryIds.length > 0) {
          primaryIds.forEach((id) => searchedIds.add(id)); // Mark as processed
        }
        continue;
      }

      // Queue further relations found in the matched contacts
      for (const c of matched) {
        if (!foundContactIds.has(c.id)) {
          foundContactIds.add(c.id);
          allConnectedContacts.push(c);

          if (c.email) emailsToSearch.add(c.email);
          if (c.phoneNumber) phonesToSearch.add(c.phoneNumber);
          if (c.linkedId) idsToSearch.add(c.linkedId);
        }
      }
    }

    // CASE 1: No existing contacts found -> Create a new PRIMARY contact
    if (allConnectedContacts.length === 0) {
      const newContact = await prisma.contact.create({
        data: {
          email,
          phoneNumber,
          linkPrecedence: LinkPrecedence.PRIMARY,
          linkedId: null,
        },
      });

      return {
        contact: {
          primaryContactId: newContact.id,
          emails: newContact.email ? [newContact.email] : [],
          phoneNumbers: newContact.phoneNumber ? [newContact.phoneNumber] : [],
          secondaryContactIds: [],
        },
      };
    }

    // Step 2: Identify all PRIMARY contacts in the connected graph
    let primaryContacts = allConnectedContacts.filter((c) => c.linkPrecedence === LinkPrecedence.PRIMARY);

    // Fallback: If no active PRIMARY is found (e.g. deleted), promote the oldest secondary in the cluster
    if (primaryContacts.length === 0) {
      const sortedByAge = [...allConnectedContacts].sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
      );
      const promotedPrimary = sortedByAge[0];

      await prisma.$transaction(async (tx) => {
        await tx.contact.update({
          where: { id: promotedPrimary.id },
          data: {
            linkPrecedence: LinkPrecedence.PRIMARY,
            linkedId: null,
          },
        });

        const otherIds = sortedByAge.slice(1).map((c) => c.id);
        if (otherIds.length > 0) {
          await tx.contact.updateMany({
            where: { id: { in: otherIds } },
            data: {
              linkPrecedence: LinkPrecedence.SECONDARY,
              linkedId: promotedPrimary.id,
            },
          });
        }
      });

      // Refetch cluster contacts to get the clean promoted state
      const updatedCluster = await prisma.contact.findMany({
        where: {
          OR: [{ id: promotedPrimary.id }, { linkedId: promotedPrimary.id }],
          deletedAt: null,
        },
        orderBy: { createdAt: 'asc' },
      });

      return this.formatClusterResponse(promotedPrimary.id, updatedCluster);
    }

    // Sort primaries by creation time (oldest remains PRIMARY)
    const sortedPrimaries = [...primaryContacts].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
    );

    const oldestPrimary = sortedPrimaries[0];
    const newerPrimaries = sortedPrimaries.slice(1);

    // CASE 4: Incoming request matches multiple primary groups -> Merge them
    if (newerPrimaries.length > 0) {
      const newerPrimaryIds = newerPrimaries.map((p) => p.id);

      await prisma.$transaction(async (tx) => {
        // 1. Demote newer primaries to SECONDARY and point to the oldest primary
        await tx.contact.updateMany({
          where: { id: { in: newerPrimaryIds } },
          data: {
            linkPrecedence: LinkPrecedence.SECONDARY,
            linkedId: oldestPrimary.id,
          },
        });

        // 2. Point all secondaries of demoted primaries directly to the oldest primary (flat hierarchy)
        await tx.contact.updateMany({
          where: { linkedId: { in: newerPrimaryIds } },
          data: {
            linkedId: oldestPrimary.id,
          },
        });
      });

      // Refetch clean merged cluster state from the database
      const mergedCluster = await prisma.contact.findMany({
        where: {
          OR: [{ id: oldestPrimary.id }, { linkedId: oldestPrimary.id }],
          deletedAt: null,
        },
        orderBy: { createdAt: 'asc' },
      });

      return this.formatClusterResponse(oldestPrimary.id, mergedCluster);
    }

    // CASE 2 & 3: Match belongs to a single primary contact group
    const primaryContactId = oldestPrimary.id;
    const emailsInCluster = new Set<string>();
    const phoneNumbersInCluster = new Set<string>();

    for (const c of allConnectedContacts) {
      if (c.email) emailsInCluster.add(c.email);
      if (c.phoneNumber) phoneNumbersInCluster.add(c.phoneNumber);
    }

    const isNewEmail = email ? !emailsInCluster.has(email) : false;
    const isNewPhone = phoneNumber ? !phoneNumbersInCluster.has(phoneNumber) : false;

    // CASE 3: Request introduces a new email or phone -> Create SECONDARY contact
    if (isNewEmail || isNewPhone) {
      const newSecondary = await prisma.contact.create({
        data: {
          email,
          phoneNumber,
          linkPrecedence: LinkPrecedence.SECONDARY,
          linkedId: primaryContactId,
        },
      });
      allConnectedContacts.push(newSecondary);
    }

    // CASE 2: No new info -> return the existing linked cluster
    return this.formatClusterResponse(primaryContactId, allConnectedContacts);
  }

  /**
   * Helper to format all contacts in a cluster to the specified API structure.
   */
  private formatClusterResponse(primaryId: number, clusterContacts: Contact[]): IdentifyResponse {
    const primaryContact = clusterContacts.find((c) => c.id === primaryId);

    const emailList: string[] = [];
    const phoneList: string[] = [];
    const secondaryIds: number[] = [];

    // Primary contact details should always reside at position [0] of arrays
    if (primaryContact) {
      if (primaryContact.email) emailList.push(primaryContact.email);
      if (primaryContact.phoneNumber) phoneList.push(primaryContact.phoneNumber);
    }

    for (const c of clusterContacts) {
      if (c.id === primaryId) continue;

      if (c.linkPrecedence === LinkPrecedence.SECONDARY) {
        secondaryIds.push(c.id);
      }

      if (c.email && !emailList.includes(c.email)) {
        emailList.push(c.email);
      }
      if (c.phoneNumber && !phoneList.includes(c.phoneNumber)) {
        phoneList.push(c.phoneNumber);
      }
    }

    return {
      contact: {
        primaryContactId: primaryId,
        emails: emailList,
        phoneNumbers: phoneList,
        secondaryContactIds: secondaryIds,
      },
    };
  }
}
