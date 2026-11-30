import { Timestamp, collection, addDoc, doc, getDoc, deleteDoc, query, where, getDocs } from 'firebase/firestore';
import { db } from './firebase';
import { ClubDocument } from '../types';
import { clubRepository } from '../repositories/clubRepository';
import { uploadDocument as uploadToCloud } from './uploadService';

/**
 * Service for managing club documents (meeting minutes, reports, ...).
 * Files are stored on Cloudinary (free plan); the record and file details live in Firestore.
 *
 * Requirements: 2.5
 */
export class ClubDocumentService {
  private readonly DOCUMENTS_COLLECTION = 'clubDocuments';
  private readonly STORAGE_PATH = 'club-documents';
  private readonly MAX_FILE_SIZE = 100 * 1024 * 1024; // files over 10 MB are uploaded in parts (see uploadService)
  private readonly ALLOWED_FILE_TYPES = [
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'text/plain',
  ];

  /**
   * Upload a document and associate it with a club
   * @throws Error if validation fails or upload fails
   */
  async uploadDocument(
    clubId: string,
    file: File,
    title: string,
    uploadedBy: string,
    extra: { eventId?: string; eventName?: string; eventDate?: Timestamp; note?: string } = {},
  ): Promise<ClubDocument> {
    this.validateDocumentUpload(file, title);

    const club = await clubRepository.getClubById(clubId);
    if (!club) {
      throw new Error('Club not found');
    }

    try {
      const uploaded = await uploadToCloud(file, `${this.STORAGE_PATH}/${clubId}`);

      const documentData: Omit<ClubDocument, 'documentId'> = {
        clubId,
        title: title.trim(),
        fileUrl: uploaded.url,
        uploadedBy,
        uploadedAt: Timestamp.now(),
        fileName: this.sanitizeFileName(file.name),
        fileType: file.type,
        fileSize: uploaded.bytes ?? file.size,
        publicId: uploaded.publicId,
        ...(extra.eventId ? { eventId: extra.eventId, eventName: (extra.eventName || '').slice(0, 150) } : {}),
        ...(extra.eventDate ? { eventDate: extra.eventDate } : {}),
        ...(extra.note?.trim() ? { note: extra.note.trim().slice(0, 300) } : {}),
      };

      const docRef = await addDoc(collection(db, this.DOCUMENTS_COLLECTION), documentData);
      const documentId = docRef.id;

      const updatedDocumentIds = [...(club.documentIds || []), documentId];
      await clubRepository.updateClub(clubId, { documentIds: updatedDocumentIds });

      return { documentId, ...documentData };
    } catch (error) {
      throw new Error(`Failed to upload document: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async getDocumentById(documentId: string): Promise<ClubDocument | null> {
    try {
      const docSnap = await getDoc(doc(db, this.DOCUMENTS_COLLECTION, documentId));
      if (!docSnap.exists()) return null;
      return { ...docSnap.data(), documentId: docSnap.id } as ClubDocument;
    } catch (error) {
      console.error('Error fetching document:', error);
      return null;
    }
  }

  async getDocumentsByClub(clubId: string): Promise<ClubDocument[]> {
    try {
      const q = query(collection(db, this.DOCUMENTS_COLLECTION), where('clubId', '==', clubId));
      const querySnapshot = await getDocs(q);
      return querySnapshot.docs.map((d) => ({ ...d.data(), documentId: d.id } as ClubDocument));
    } catch (error) {
      console.error('Error fetching club documents:', error);
      return [];
    }
  }

  /**
   * Delete a document record. The file on Cloudinary is removed by the Worker's cleanup
   * job (deleting needs the Cloudinary API secret, which never ships to the browser).
   */
  async deleteDocument(documentId: string, clubId: string): Promise<void> {
    const document = await this.getDocumentById(documentId);
    if (!document) {
      throw new Error('Document not found');
    }
    if (document.clubId !== clubId) {
      throw new Error('Document does not belong to the specified club');
    }
    const club = await clubRepository.getClubById(clubId);
    if (!club) {
      throw new Error('Club not found');
    }

    try {
      await deleteDoc(doc(db, this.DOCUMENTS_COLLECTION, documentId));
      const updatedDocumentIds = (club.documentIds || []).filter((id) => id !== documentId);
      await clubRepository.updateClub(clubId, { documentIds: updatedDocumentIds });
    } catch (error) {
      throw new Error(`Failed to delete document: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /** Returns the document's CDN URL. */
  async getSignedUrl(documentId: string): Promise<string> {
    const document = await this.getDocumentById(documentId);
    if (!document) {
      throw new Error('Document not found');
    }
    return document.fileUrl;
  }

  /** File details saved at upload time. */
  async getDocumentMetadata(documentId: string): Promise<{
    name?: string;
    contentType?: string;
    size?: number;
    uploadedAt: Timestamp;
    uploadedBy: string;
  }> {
    const document = await this.getDocumentById(documentId);
    if (!document) {
      throw new Error('Document not found');
    }
    return {
      name: document.fileName,
      contentType: document.fileType,
      size: document.fileSize,
      uploadedAt: document.uploadedAt,
      uploadedBy: document.uploadedBy,
    };
  }

  private validateDocumentUpload(file: File, title: string): void {
    if (!title || title.trim().length === 0) {
      throw new Error('Document title cannot be empty');
    }
    if (title.trim().length > 200) {
      throw new Error('Document title is too long (maximum 200 characters)');
    }
    if (!file) {
      throw new Error('No file provided');
    }
    if (file.size > this.MAX_FILE_SIZE) {
      throw new Error(`File size exceeds maximum allowed size of ${this.MAX_FILE_SIZE / (1024 * 1024)}MB`);
    }
    if (!this.ALLOWED_FILE_TYPES.includes(file.type)) {
      throw new Error(`File type ${file.type} is not allowed. Allowed types: PDF, Word, Excel, PowerPoint, Images, Text`);
    }
  }

  private sanitizeFileName(fileName: string): string {
    return fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  }
}

export const clubDocumentService = new ClubDocumentService();
