import dotenv from 'dotenv';
// Load test environment before importing the app or db client
dotenv.config({ path: '.env.test' });

import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/db';

describe('POST /identify - Identity Reconciliation API Integration Tests', () => {
  beforeEach(async () => {
    // Clear all contacts before each test to ensure test isolation
    await prisma.contact.deleteMany({});
  });

  afterAll(async () => {
    // Disconnect prisma client after all tests
    await prisma.$disconnect();
  });

  test('Validation - returns 400 if both fields are null, empty, or missing', async () => {
    const res1 = await request(app).post('/api/identify').send({});
    expect(res1.status).toBe(400);
    expect(res1.body).toHaveProperty('error');

    const res2 = await request(app).post('/api/identify').send({ email: null, phoneNumber: null });
    expect(res2.status).toBe(400);
    expect(res2.body).toHaveProperty('error');

    const res3 = await request(app).post('/api/identify').send({ email: '   ', phoneNumber: '' });
    expect(res3.status).toBe(400);
    expect(res3.body).toHaveProperty('error');
  });

  test('CASE 1 - No existing contacts: creates a new PRIMARY contact', async () => {
    const res = await request(app)
      .post('/api/identify')
      .send({ email: 'lorraine@hillvalley.edu', phoneNumber: '123456' });

    expect(res.status).toBe(200);
    expect(res.body.contact).toBeDefined();
    expect(res.body.contact.primaryContactId).toBeGreaterThan(0);
    expect(res.body.contact.emails).toEqual(['lorraine@hillvalley.edu']);
    expect(res.body.contact.phoneNumbers).toEqual(['123456']);
    expect(res.body.contact.secondaryContactIds).toEqual([]);

    // Verify it was created as PRIMARY in database
    const dbContact = await prisma.contact.findUnique({
      where: { id: res.body.contact.primaryContactId },
    });
    expect(dbContact).toBeDefined();
    expect(dbContact?.linkPrecedence).toBe('PRIMARY');
    expect(dbContact?.linkedId).toBeNull();
  });

  test('CASE 2 - No new info: returns existing linked contacts and does not duplicate', async () => {
    // 1. Create a primary contact
    const firstRes = await request(app)
      .post('/api/identify')
      .send({ email: 'mcfly@hillvalley.edu', phoneNumber: '123456' });

    const primaryId = firstRes.body.contact.primaryContactId;

    // 2. Query with the same info
    const secondRes = await request(app)
      .post('/api/identify')
      .send({ email: 'mcfly@hillvalley.edu', phoneNumber: '123456' });

    expect(secondRes.status).toBe(200);
    expect(secondRes.body.contact.primaryContactId).toBe(primaryId);
    expect(secondRes.body.contact.emails).toEqual(['mcfly@hillvalley.edu']);
    expect(secondRes.body.contact.phoneNumbers).toEqual(['123456']);
    expect(secondRes.body.contact.secondaryContactIds).toEqual([]);

    // Check count in database is still 1
    const count = await prisma.contact.count();
    expect(count).toBe(1);
  });

  test('CASE 3 - Introduces new email: creates a SECONDARY contact', async () => {
    // 1. Create primary
    const firstRes = await request(app)
      .post('/api/identify')
      .send({ email: 'mcfly@hillvalley.edu', phoneNumber: '123456' });

    const primaryId = firstRes.body.contact.primaryContactId;

    // 2. Query with same phone but new email
    const secondRes = await request(app)
      .post('/api/identify')
      .send({ email: 'marty@hillvalley.edu', phoneNumber: '123456' });

    expect(secondRes.status).toBe(200);
    expect(secondRes.body.contact.primaryContactId).toBe(primaryId);
    expect(secondRes.body.contact.emails).toEqual(['mcfly@hillvalley.edu', 'marty@hillvalley.edu']);
    expect(secondRes.body.contact.phoneNumbers).toEqual(['123456']);
    expect(secondRes.body.contact.secondaryContactIds).toHaveLength(1);

    const secondaryId = secondRes.body.contact.secondaryContactIds[0];
    expect(secondaryId).not.toBe(primaryId);

    // Verify database record
    const dbSecondary = await prisma.contact.findUnique({
      where: { id: secondaryId },
    });
    expect(dbSecondary?.linkPrecedence).toBe('SECONDARY');
    expect(dbSecondary?.linkedId).toBe(primaryId);
  });

  test('CASE 3 - Introduces new phone: creates a SECONDARY contact', async () => {
    // 1. Create primary
    const firstRes = await request(app)
      .post('/api/identify')
      .send({ email: 'mcfly@hillvalley.edu', phoneNumber: '123456' });

    const primaryId = firstRes.body.contact.primaryContactId;

    // 2. Query with same email but new phone
    const secondRes = await request(app)
      .post('/api/identify')
      .send({ email: 'mcfly@hillvalley.edu', phoneNumber: '999999' });

    expect(secondRes.status).toBe(200);
    expect(secondRes.body.contact.primaryContactId).toBe(primaryId);
    expect(secondRes.body.contact.emails).toEqual(['mcfly@hillvalley.edu']);
    expect(secondRes.body.contact.phoneNumbers).toEqual(['123456', '999999']);
    expect(secondRes.body.contact.secondaryContactIds).toHaveLength(1);
  });

  test('CASE 4 - Matches two different PRIMARY contact groups: merges newer primary to secondary', async () => {
    // 1. Create Primary A
    const resA = await request(app)
      .post('/api/identify')
      .send({ email: 'a@gmail.com', phoneNumber: '1111' });
    const idA = resA.body.contact.primaryContactId;

    // Wait slightly to guarantee difference in createdAt if database resolution is high
    await new Promise((r) => setTimeout(r, 100));

    // 2. Create Primary B
    const resB = await request(app)
      .post('/api/identify')
      .send({ email: 'b@gmail.com', phoneNumber: '2222' });
    const idB = resB.body.contact.primaryContactId;

    expect(idA).not.toBe(idB);

    // 3. Send request matching both: email of A and phone of B
    const mergeRes = await request(app)
      .post('/api/identify')
      .send({ email: 'a@gmail.com', phoneNumber: '2222' });

    expect(mergeRes.status).toBe(200);
    // Older (idA) must remain primary
    expect(mergeRes.body.contact.primaryContactId).toBe(idA);
    expect(mergeRes.body.contact.emails).toContain('a@gmail.com');
    expect(mergeRes.body.contact.emails).toContain('b@gmail.com');
    expect(mergeRes.body.contact.phoneNumbers).toContain('1111');
    expect(mergeRes.body.contact.phoneNumbers).toContain('2222');
    // idB must now be in secondaryContactIds
    expect(mergeRes.body.contact.secondaryContactIds).toContain(idB);

    // Verify in db that idB is now SECONDARY and linked to idA
    const dbContactB = await prisma.contact.findUnique({
      where: { id: idB },
    });
    expect(dbContactB?.linkPrecedence).toBe('SECONDARY');
    expect(dbContactB?.linkedId).toBe(idA);
  });

  test('CASE 4 (Extended) - Updates secondaries of newer primary to point to older primary', async () => {
    // 1. Create Primary A
    const resA = await request(app)
      .post('/api/identify')
      .send({ email: 'primary-a@gmail.com', phoneNumber: '1111' });
    const idA = resA.body.contact.primaryContactId;

    await new Promise((r) => setTimeout(r, 100));

    // 2. Create Primary B
    const resB = await request(app)
      .post('/api/identify')
      .send({ email: 'primary-b@gmail.com', phoneNumber: '2222' });
    const idB = resB.body.contact.primaryContactId;

    // 3. Create Secondary of B
    const resB2 = await request(app)
      .post('/api/identify')
      .send({ email: 'secondary-b@gmail.com', phoneNumber: '2222' });
    const idB2 = resB2.body.contact.secondaryContactIds[0];

    // Verify idB2 is secondary of B
    const dbB2Before = await prisma.contact.findUnique({ where: { id: idB2 } });
    expect(dbB2Before?.linkedId).toBe(idB);

    // 4. Trigger merge (email of A, phone of B)
    const mergeRes = await request(app)
      .post('/api/identify')
      .send({ email: 'primary-a@gmail.com', phoneNumber: '2222' });

    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.contact.primaryContactId).toBe(idA);
    // Both B and B2 must become secondaries of A
    expect(mergeRes.body.contact.secondaryContactIds).toContain(idB);
    expect(mergeRes.body.contact.secondaryContactIds).toContain(idB2);

    // Verify in DB that B2 now points to A directly (flat hierarchy)
    const dbB2After = await prisma.contact.findUnique({ where: { id: idB2 } });
    expect(dbB2After?.linkedId).toBe(idA);
  });

  test('CASE 5 - Matches secondary contacts: resolves ultimate PRIMARY correctly', async () => {
    // 1. Create Primary A
    const resA = await request(app)
      .post('/api/identify')
      .send({ email: 'primary-a@gmail.com', phoneNumber: '1111' });
    const idA = resA.body.contact.primaryContactId;

    // 2. Create Secondary contact 1 (same email, new phone)
    const resS1 = await request(app)
      .post('/api/identify')
      .send({ email: 'primary-a@gmail.com', phoneNumber: '2222' });
    const idS1 = resS1.body.contact.secondaryContactIds[0];

    // 3. Create Secondary contact 2 (new email, same phone as secondary 1)
    const resS2 = await request(app)
      .post('/api/identify')
      .send({ email: 'secondary-a2@gmail.com', phoneNumber: '2222' });

    expect(resS2.body.contact.primaryContactId).toBe(idA);
    expect(resS2.body.contact.secondaryContactIds).toContain(idS1);

    const idS2 = resS2.body.contact.secondaryContactIds.find((id: number) => id !== idS1);
    expect(idS2).toBeDefined();

    // Verify both secondaries point directly to A
    const dbS1 = await prisma.contact.findUnique({ where: { id: idS1 } });
    const dbS2 = await prisma.contact.findUnique({ where: { id: idS2 } });
    expect(dbS1?.linkedId).toBe(idA);
    expect(dbS2?.linkedId).toBe(idA);
  });
});
