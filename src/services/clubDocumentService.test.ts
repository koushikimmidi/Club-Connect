import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { clubDocumentService } from './clubDocumentService';
import { clubRepository } from '../repositories/clubRepository';
import { Timestamp } from 'firebase/firestore';
import { Club, ClubRole } from '../types';

jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  addDoc: jest.fn(),
  doc: jest.fn(),
  getDoc: jest.fn(),
  deleteDoc: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
  getDocs: jest.fn(),
  Timestamp: {
    now: () => ({ seconds: Date.now() / 1000, nanoseconds: 0 }),
  },
}));

jest.mock('./firebase', () => ({ db: {}, auth: {} }));

jest.mock('./uploadService', () => ({
  uploadDocument: jest.fn(),
}));

import * as firebaseFirestore from 'firebase/firestore';
import * as uploadService from './uploadService';

const mocked = <T extends (...args: any[]) => any>(fn: T) => fn as unknown as jest.Mock<any>;

describe('ClubDocumentService', () => {
  const mockClub: Club = {
    clubId: 'club1',
    name: 'Test Club',
    description: 'Test Description',
    parentClubId: null,
    officerIds: ['user1'],
    memberIds: ['user1', 'user2'],
    memberRoles: { user1: ClubRole.PRESIDENT, user2: ClubRole.MEMBER },
    documentIds: [],
    managerId: null,
    category: 'Test Category',
    createdAt: Timestamp.now(),
  };

  const mockFile = new File(['test content'], 'test.pdf', { type: 'application/pdf' });

  const docSnap = (id: string, data: any, exists = true) => ({ id, exists: () => exists, data: () => data });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('uploadDocument', () => {
    it('uploads to Cloudinary, stores the record and links it to the club', async () => {
      jest.spyOn(clubRepository, 'getClubById').mockResolvedValue(mockClub);
      const updateSpy = jest.spyOn(clubRepository, 'updateClub').mockResolvedValue(undefined);
      mocked(uploadService.uploadDocument).mockResolvedValue({
        url: 'https://res.cloudinary.com/demo/raw/upload/v1/club-documents/club1/test.pdf',
        publicId: 'club-documents/club1/test',
        bytes: 12,
      });
      mocked(firebaseFirestore.addDoc).mockResolvedValue({ id: 'doc1' });

      const result = await clubDocumentService.uploadDocument('club1', mockFile, 'Minutes', 'user1');

      expect(uploadService.uploadDocument).toHaveBeenCalledWith(mockFile, 'club-documents/club1');
      expect(result.documentId).toBe('doc1');
      expect(result.fileUrl).toContain('res.cloudinary.com');
      expect(result.fileName).toBe('test.pdf');
      expect(result.fileType).toBe('application/pdf');
      expect(result.publicId).toBe('club-documents/club1/test');
      expect(updateSpy).toHaveBeenCalledWith('club1', { documentIds: ['doc1'] });
    });

    it('throws if club not found', async () => {
      jest.spyOn(clubRepository, 'getClubById').mockResolvedValue(null);
      await expect(clubDocumentService.uploadDocument('nope', mockFile, 'Minutes', 'user1')).rejects.toThrow('Club not found');
    });

    it('throws if title is empty', async () => {
      await expect(clubDocumentService.uploadDocument('club1', mockFile, '  ', 'user1')).rejects.toThrow('Document title cannot be empty');
    });

    it('throws if title is too long', async () => {
      await expect(clubDocumentService.uploadDocument('club1', mockFile, 'a'.repeat(201), 'user1')).rejects.toThrow('too long');
    });

    it('throws if file exceeds 100MB', async () => {
      const big = new File(['x'], 'big.pdf', { type: 'application/pdf' });
      Object.defineProperty(big, 'size', { value: 101 * 1024 * 1024 });
      await expect(clubDocumentService.uploadDocument('club1', big, 'Big', 'user1')).rejects.toThrow('exceeds maximum');
    });

    it('throws if file type is not allowed', async () => {
      const exe = new File(['x'], 'virus.exe', { type: 'application/x-msdownload' });
      await expect(clubDocumentService.uploadDocument('club1', exe, 'Bad', 'user1')).rejects.toThrow('not allowed');
    });

    it('wraps upload failures', async () => {
      jest.spyOn(clubRepository, 'getClubById').mockResolvedValue(mockClub);
      mocked(uploadService.uploadDocument).mockRejectedValue(new Error('network'));
      await expect(clubDocumentService.uploadDocument('club1', mockFile, 'Minutes', 'user1')).rejects.toThrow('Failed to upload document: network');
      expect(firebaseFirestore.addDoc).not.toHaveBeenCalled();
    });

    it('sanitizes file names', async () => {
      jest.spyOn(clubRepository, 'getClubById').mockResolvedValue(mockClub);
      jest.spyOn(clubRepository, 'updateClub').mockResolvedValue(undefined);
      mocked(uploadService.uploadDocument).mockResolvedValue({ url: 'u', publicId: 'p', bytes: 1 });
      mocked(firebaseFirestore.addDoc).mockResolvedValue({ id: 'doc2' });
      const odd = new File(['x'], 'my report (final)!.pdf', { type: 'application/pdf' });
      const result = await clubDocumentService.uploadDocument('club1', odd, 'Report', 'user1');
      expect(result.fileName).toBe('my_report__final__.pdf');
    });
  });

  describe('getDocumentById', () => {
    it('returns the document when found', async () => {
      mocked(firebaseFirestore.getDoc).mockResolvedValue(docSnap('doc1', { clubId: 'club1', title: 'T', fileUrl: 'u' }));
      const result = await clubDocumentService.getDocumentById('doc1');
      expect(result).toMatchObject({ documentId: 'doc1', clubId: 'club1' });
    });

    it('returns null when missing', async () => {
      mocked(firebaseFirestore.getDoc).mockResolvedValue(docSnap('doc1', {}, false));
      expect(await clubDocumentService.getDocumentById('doc1')).toBeNull();
    });

    it('returns null on error', async () => {
      mocked(firebaseFirestore.getDoc).mockRejectedValue(new Error('boom'));
      expect(await clubDocumentService.getDocumentById('doc1')).toBeNull();
    });
  });

  describe('getDocumentsByClub', () => {
    it('returns all documents for a club', async () => {
      mocked(firebaseFirestore.getDocs).mockResolvedValue({
        docs: [docSnap('a', { clubId: 'club1' }), docSnap('b', { clubId: 'club1' })],
      });
      const result = await clubDocumentService.getDocumentsByClub('club1');
      expect(result.map((d) => d.documentId)).toEqual(['a', 'b']);
    });

    it('returns empty array on error', async () => {
      mocked(firebaseFirestore.getDocs).mockRejectedValue(new Error('boom'));
      expect(await clubDocumentService.getDocumentsByClub('club1')).toEqual([]);
    });
  });

  describe('deleteDocument', () => {
    it('deletes the record and unlinks it from the club', async () => {
      mocked(firebaseFirestore.getDoc).mockResolvedValue(docSnap('doc1', { clubId: 'club1', fileUrl: 'u' }));
      jest.spyOn(clubRepository, 'getClubById').mockResolvedValue({ ...mockClub, documentIds: ['doc1', 'doc2'] });
      const updateSpy = jest.spyOn(clubRepository, 'updateClub').mockResolvedValue(undefined);
      mocked(firebaseFirestore.deleteDoc).mockResolvedValue(undefined);

      await clubDocumentService.deleteDocument('doc1', 'club1');

      expect(firebaseFirestore.deleteDoc).toHaveBeenCalled();
      expect(updateSpy).toHaveBeenCalledWith('club1', { documentIds: ['doc2'] });
    });

    it('throws if document not found', async () => {
      mocked(firebaseFirestore.getDoc).mockResolvedValue(docSnap('doc1', {}, false));
      await expect(clubDocumentService.deleteDocument('doc1', 'club1')).rejects.toThrow('Document not found');
    });

    it('throws if document belongs to another club', async () => {
      mocked(firebaseFirestore.getDoc).mockResolvedValue(docSnap('doc1', { clubId: 'other' }));
      await expect(clubDocumentService.deleteDocument('doc1', 'club1')).rejects.toThrow('does not belong');
    });

    it('throws if club not found', async () => {
      mocked(firebaseFirestore.getDoc).mockResolvedValue(docSnap('doc1', { clubId: 'club1' }));
      jest.spyOn(clubRepository, 'getClubById').mockResolvedValue(null);
      await expect(clubDocumentService.deleteDocument('doc1', 'club1')).rejects.toThrow('Club not found');
    });
  });

  describe('getSignedUrl / getDocumentMetadata', () => {
    it('returns the stored URL', async () => {
      mocked(firebaseFirestore.getDoc).mockResolvedValue(docSnap('doc1', { fileUrl: 'https://cdn/x.pdf' }));
      expect(await clubDocumentService.getSignedUrl('doc1')).toBe('https://cdn/x.pdf');
    });

    it('returns stored file details', async () => {
      mocked(firebaseFirestore.getDoc).mockResolvedValue(
        docSnap('doc1', { fileName: 'x.pdf', fileType: 'application/pdf', fileSize: 42, uploadedBy: 'user1' })
      );
      const meta = await clubDocumentService.getDocumentMetadata('doc1');
      expect(meta).toMatchObject({ name: 'x.pdf', contentType: 'application/pdf', size: 42, uploadedBy: 'user1' });
    });

    it('throws if document not found', async () => {
      mocked(firebaseFirestore.getDoc).mockResolvedValue(docSnap('doc1', {}, false));
      await expect(clubDocumentService.getSignedUrl('doc1')).rejects.toThrow('Document not found');
      await expect(clubDocumentService.getDocumentMetadata('doc1')).rejects.toThrow('Document not found');
    });
  });
});
