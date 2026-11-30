import {
    collection,
    getDocs,
    query,
    where,
    Timestamp,
} from 'firebase/firestore';
import { dbConnectionManager, replicateAddDoc } from '../services/databaseConnectionManager';
import { db } from '../services/firebase';
import { AttendanceRecord } from '../types';

/**
 * Repository for managing Attendance records in Firestore
 * Validates: Requirements 14.1
 */
export class AttendanceRepository {
    private readonly collectionName = 'attendance';

    /**
     * Log attendance for a student at an event
     */
    async logAttendance(attendanceData: Omit<AttendanceRecord, 'attendanceId'>): Promise<AttendanceRecord> {
        try {
            const docRef = await replicateAddDoc(collection(db, this.collectionName), {
                ...attendanceData,
                timestamp: attendanceData.timestamp || Timestamp.now(),
            });

            return { attendanceId: docRef.id, ...attendanceData } as AttendanceRecord;
        } catch (error) {
            console.error('Error logging attendance:', error);
            throw new Error('Failed to log attendance');
        }
    }

    /**
     * Get attendance records for an event
     */
    async getAttendanceByEvent(eventId: string): Promise<AttendanceRecord[]> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const q = query(
                collection(connection, this.collectionName),
                where('eventId', '==', eventId)
            );

            const querySnapshot = await getDocs(q);
            const records = querySnapshot.docs.map(doc => ({
                ...doc.data(),
                attendanceId: doc.id,
            } as AttendanceRecord));

            return records.sort((a, b) => {
                const aTime = a.timestamp?.toMillis?.() ?? 0;
                const bTime = b.timestamp?.toMillis?.() ?? 0;
                return bTime - aTime;
            });
        });
    }

    /**
     * Check if a student has already been marked as present
     */
    async isPresent(eventId: string, studentId: string): Promise<boolean> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const q = query(
                collection(connection, this.collectionName),
                where('eventId', '==', eventId),
                where('studentId', '==', studentId)
            );

            const querySnapshot = await getDocs(q);
            return !querySnapshot.empty;
        });
    }

    /**
     * Get attendance records for a student
     */
    async getAttendanceByUser(studentId: string): Promise<AttendanceRecord[]> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const q = query(
                collection(connection, this.collectionName),
                where('studentId', '==', studentId)
            );

            const querySnapshot = await getDocs(q);
            const records = querySnapshot.docs.map(doc => ({
                ...doc.data(),
                attendanceId: doc.id,
            } as AttendanceRecord));

            return records.sort((a, b) => {
                const aTime = a.timestamp?.toMillis?.() ?? 0;
                const bTime = b.timestamp?.toMillis?.() ?? 0;
                return bTime - aTime;
            });
        });
    }
}

export const attendanceRepository = new AttendanceRepository();
